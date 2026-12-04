import { createHash } from 'node:crypto';
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, sessionMiddleware, } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { createSessionStore } from '@nocobase/session';
import { z } from 'zod';
import { bpmUnavailable, createBpmValidation, encryptBinding, requestUserDetail, revokeBpmSession } from './bpm-session.js';
import { deviceSessionHooks, inheritDeviceBinding } from './device-session.js';
/**
 * Register this sub-app's pages and resources with the main platform's service registry.
 *
 * Call this from your provider's `boot()`. Registration failure is logged but does not
 * crash the sub-app — the platform may be unavailable during development or cold start.
 */
export async function registerWithMainPlatform(options) {
    const url = `${options.mainPlatformUrl.replace(/\/$/, '')}/api/service-registry/register`;
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': options.apiKey,
            },
            body: JSON.stringify({
                serviceId: options.serviceId,
                serviceTitle: options.serviceTitle,
                pages: options.pages,
                resources: options.resources ?? [],
            }),
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
            const body = await response.text().catch(() => '');
            console.warn(`[lbp-auth] Service registry registration failed (${response.status}): ${body}`);
        }
    }
    catch (error) {
        console.warn(`[lbp-auth] Service registry registration error — platform may be unavailable:`, error);
    }
}
// ─── LBP auth plugin ──────────────────────────────────────────────────────────
const loginBodySchema = z.object({
    userId: z.string().min(1).max(64),
    password: z.string().min(1).max(128),
});
const dingBodySchema = z.object({
    code: z.string().min(1).max(512),
    loginMethod: z.enum(['sns', 'oauth2.0', 'oauth']).default('sns'),
});
const tokenSchema = z.object({ bpmToken: z.string().min(1) });
const userDetailSchema = z
    .object({
    id: z.union([z.string(), z.number()]).transform(String).optional(),
    userId: z.union([z.string(), z.number()]).transform(String).optional(),
    userName: z.string().optional(),
    email: z.string().email().optional(),
    dingId: z.string().optional(),
    imageUrl: z.string().optional(),
})
    .passthrough();
/** Used only to find existing users created before LBP email became user.email. */
function stableEmail(userId) {
    const digest = createHash('sha256').update(`lbp-sso:${userId}`).digest('hex');
    return `lbp.${digest}@identity.invalid`;
}
async function getRedisToken(redis, userId) {
    try {
        const value = await redis.get(`auth:userId:${userId}`);
        return typeof value === 'string' && value ? value : undefined;
    }
    catch {
        return undefined;
    }
}
async function getSessionLbpUser(context, adapter) {
    try {
        const session = await getSessionFromCtx(context);
        if (!session?.user?.id)
            return undefined;
        return adapter.findUserById(session.user.id);
    }
    catch {
        return undefined;
    }
}
async function syncLbpUser(adapter, context, userId, lbpUserId, bpmToken, userDetail, cachedUser, errorCode, saveLegacyToken = true) {
    const email = userDetail?.email ?? cachedUser?.email;
    if (!email) {
        throw new APIError('UNAUTHORIZED', {
            code: errorCode,
            message: 'Authentication failed: could not resolve user email.',
        });
    }
    const displayName = userDetail?.userName ?? cachedUser?.name ?? lbpUserId;
    const existingUserByEmail = cachedUser
        ? { user: cachedUser }
        : (await adapter.findUserByEmail(email)) ??
            (await adapter.findUserByEmail(stableEmail(lbpUserId)));
    if (existingUserByEmail &&
        existingUserByEmail.user.lbpUserId !== lbpUserId &&
        existingUserByEmail.user.lbpUserId !== userDetail?.userId) {
        throw new APIError('UNAUTHORIZED', {
            code: errorCode,
            message: 'Authentication failed: email is already in use.',
        });
    }
    const existingUserById = await adapter.findUserById(userId);
    if (existingUserById && existingUserByEmail?.user.id !== existingUserById.id) {
        throw new APIError('UNAUTHORIZED', {
            code: errorCode,
            message: 'Authentication failed: LBP user ID is already in use.',
        });
    }
    const existingUser = existingUserByEmail ?? (existingUserById ? { user: existingUserById } : undefined);
    if (existingUser && existingUser.user.id !== userId) {
        throw new APIError('UNAUTHORIZED', {
            code: errorCode,
            message: 'Authentication failed: existing LBP user requires ID migration.',
        });
    }
    const lbpFields = {
        name: displayName,
        email,
        ...(userDetail?.dingId ? { dingId: userDetail.dingId } : {}),
        ...(userDetail?.imageUrl ? { image: userDetail.imageUrl } : {}),
        lbpUserId,
        ...(saveLegacyToken ? { lbpBpmToken: bpmToken } : {}),
    };
    if (existingUser) {
        await adapter.updateUser(existingUser.user.id, lbpFields);
        return existingUser.user.id;
    }
    const newUser = await adapter.createUser({
        id: userId,
        emailVerified: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...lbpFields,
    }, context.request);
    return newUser.id;
}
/** Call lbp and get the bpmToken, or throw an APIError. */
async function lbpLogin(apiBaseUrl, body) {
    let response;
    try {
        response = await fetch(`${apiBaseUrl}/lbp/v1/api/auth/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        });
    }
    catch {
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_AUTH_FAILED',
            message: 'Authentication service unavailable.',
        });
    }
    const raw = await response.text();
    if (!response.ok) {
        const msg = (() => {
            try {
                return JSON.parse(raw).msg;
            }
            catch {
                return undefined;
            }
        })();
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_AUTH_FAILED',
            message: msg ?? 'Invalid user ID or password.',
        });
    }
    let parsed;
    try {
        parsed = tokenSchema.safeParse(JSON.parse(raw));
    }
    catch {
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_AUTH_FAILED',
            message: 'Invalid user ID or password.',
        });
    }
    if (!parsed.success) {
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_AUTH_FAILED',
            message: 'Invalid user ID or password.',
        });
    }
    return parsed.data.bpmToken;
}
/** Call lbp ding login and get the bpmToken, or throw an APIError. */
async function lbpDingLogin(apiBaseUrl, body) {
    let response;
    try {
        response = await fetch(`${apiBaseUrl}/lbp/v1/api/auth/ding/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        });
    }
    catch {
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_DING_FAILED',
            message: 'DingTalk authentication service unavailable.',
        });
    }
    if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_DING_FAILED',
            message: `DingTalk sign-in failed (${response.status}): ${errBody}`,
        });
    }
    const rawBody = await response.text();
    const parsed = tokenSchema.safeParse(JSON.parse(rawBody));
    if (!parsed.success) {
        throw new APIError('UNAUTHORIZED', {
            code: 'LBP_DING_FAILED',
            message: 'DingTalk sign-in failed.',
        });
    }
    return parsed.data.bpmToken;
}
/** Fetch user detail from lbp using the bpmToken as Authorization header. */
async function fetchUserDetail(apiBaseUrl, bpmToken) {
    try {
        const response = await requestUserDetail(apiBaseUrl, bpmToken);
        if (response.status === 401) {
            throw new APIError('UNAUTHORIZED', {
                code: 'LBP_TOKEN_EXPIRED',
                message: 'LBP session expired. Please sign in again.',
            });
        }
        if (!response.ok)
            return null;
        const parsed = userDetailSchema.safeParse(await response.json());
        return parsed.success ? parsed.data : null;
    }
    catch (error) {
        if (error instanceof APIError)
            throw error;
        return null;
    }
}
/**
 * LBP SSO authentication as a Better Auth plugin.
 *
 * Adds LBP authentication endpoints:
 * - `POST /api/auth/sign-in/lbp` — password login (`{ userId, password }`)
 * - `POST /api/auth/sign-in/lbp-ding` — DingTalk code login (`{ code, loginMethod }`)
 * - `GET /api/auth/lbp-profile` — returns the current user's LBP userDetail (requires bpmToken header)
 * - `GET /api/auth/lbp-token` — returns the current user's latest Redis bpmToken
 *
 * Both login endpoints exchange credentials with the LBP gateway and return bpmToken to the client.
 * The client stores bpmToken in localStorage and passes it via `X-Bpm-Token` header for LBP API calls.
 */
export function lbpAuth({ apiBaseUrl, redis: redisConfig, enforceBpmSession = false }) {
    const redisHost = redisConfig?.host ?? process.env.LBP_REDIS_HOST;
    const configuredRedis = !enforceBpmSession || Boolean(redisHost?.trim());
    const redis = configuredRedis ? createSessionStore({
        driver: 'redis',
        host: redisConfig?.host ?? process.env.LBP_REDIS_HOST ?? '192.168.20.19',
        port: redisConfig?.port ?? Number(process.env.LBP_REDIS_PORT ?? 6379),
        password: redisConfig?.password ?? process.env.LBP_REDIS_PASSWORD ?? (enforceBpmSession ? undefined : 'dx123456'),
        db: redisConfig?.db ?? Number(process.env.LBP_REDIS_DB ?? 0),
        base: '',
    }) : undefined;
    const validate = enforceBpmSession ? createBpmValidation(apiBaseUrl, async (userId) => {
        if (!redis)
            throw bpmUnavailable();
        const value = await redis.get(`auth:userId:${userId}`);
        if (value == null)
            return null;
        if (typeof value !== 'string' || !value)
            throw bpmUnavailable();
        return value;
    }) : undefined;
    return {
        id: 'nocobase-lbp-auth',
        options: { validateBpmSession: validate },
        ...(validate && {
            init: () => ({
                options: {
                    databaseHooks: {
                        session: { create: { before: async (session, context) => {
                                    if (context?.path === '/sign-in/email' || context?.path === '/sign-in/username') {
                                        return { data: { ...session, lbpSessionBinding: 'local' } };
                                    }
                                    if (context?.path === '/device/token') {
                                        return { data: { ...session, lbpSessionBinding: inheritDeviceBinding(context, session.userId) } };
                                    }
                                } } },
                    },
                },
            }),
            hooks: {
                before: [{
                        matcher: (context) => context.path === '/get-session',
                        handler: createAuthMiddleware(async (context) => ({
                            context: { query: { ...context.query, disableCookieCache: true } },
                        })),
                    }, ...deviceSessionHooks(validate)],
                after: [{
                        matcher: (context) => context.path === '/get-session',
                        handler: createAuthMiddleware(async (context) => {
                            const session = context.context.session?.session;
                            if (session)
                                await validate(context, session);
                        }),
                    }],
            },
        }),
        endpoints: {
            signInWithLbp: createAuthEndpoint('/sign-in/lbp', {
                method: 'POST',
                requireRequest: true,
                body: loginBodySchema,
                metadata: { noStore: true },
            }, async (context) => {
                const adapter = context.context.internalAdapter;
                const cachedUser = validate ? undefined : await getSessionLbpUser(context, adapter);
                const cachedLbpUserId = cachedUser?.lbpUserId;
                const cachedToken = redis && typeof cachedLbpUserId === 'string'
                    ? await getRedisToken(redis, cachedLbpUserId)
                    : undefined;
                const bpmToken = cachedToken ??
                    (await lbpLogin(apiBaseUrl, {
                        userId: context.body.userId,
                        password: context.body.password,
                    }));
                const userDetail = cachedToken
                    ? undefined
                    : await fetchUserDetail(apiBaseUrl, bpmToken);
                if (!cachedToken && !userDetail?.email) {
                    throw new APIError('UNAUTHORIZED', {
                        code: 'LBP_AUTH_FAILED',
                        message: 'Authentication failed: could not resolve user email.',
                    });
                }
                const localUserId = cachedUser?.id ?? userDetail?.id ?? context.body.userId;
                const lbpUserId = cachedLbpUserId ?? userDetail?.userId ?? context.body.userId;
                const userId = await syncLbpUser(adapter, context, localUserId, lbpUserId, bpmToken, userDetail ?? undefined, cachedToken ? cachedUser : undefined, 'LBP_AUTH_FAILED', !validate);
                const session = await context.context.internalAdapter.createSession(userId, false, validate ? {
                    lbpSessionBinding: await encryptBinding(context.context, { userId: lbpUserId, token: bpmToken }),
                } : undefined, Boolean(validate));
                if (!session)
                    throw bpmUnavailable();
                await setSessionCookie(context, {
                    session,
                    user: { id: userId },
                });
                return context.json({
                    session: { id: session.id },
                    user: { id: userId },
                    bpmToken, // Return token to client for localStorage storage
                });
            }),
            signInWithLbpDing: createAuthEndpoint('/sign-in/lbp-ding', {
                method: 'POST',
                requireRequest: true,
                body: dingBodySchema,
                metadata: { noStore: true },
            }, async (context) => {
                const adapter = context.context.internalAdapter;
                const cachedUser = validate ? undefined : await getSessionLbpUser(context, adapter);
                const cachedLbpUserId = cachedUser?.lbpUserId;
                const cachedToken = redis && typeof cachedLbpUserId === 'string'
                    ? await getRedisToken(redis, cachedLbpUserId)
                    : undefined;
                const bpmToken = cachedToken ??
                    (await lbpDingLogin(apiBaseUrl, {
                        code: context.body.code,
                        loginMethod: context.body.loginMethod,
                    }));
                const userDetail = cachedToken
                    ? undefined
                    : await fetchUserDetail(apiBaseUrl, bpmToken);
                if (!cachedToken && !userDetail?.id && !userDetail?.userId) {
                    throw new APIError('UNAUTHORIZED', {
                        code: 'LBP_DING_FAILED',
                        message: 'DingTalk sign-in failed: could not resolve user.',
                    });
                }
                if (!cachedToken && !userDetail?.email) {
                    throw new APIError('UNAUTHORIZED', {
                        code: 'LBP_DING_FAILED',
                        message: 'DingTalk sign-in failed: could not resolve user email.',
                    });
                }
                const localUserId = cachedUser?.id ?? userDetail.id ?? userDetail.userId;
                const lbpUserId = cachedLbpUserId ?? userDetail.userId ?? userDetail.id;
                const userId = await syncLbpUser(adapter, context, localUserId, lbpUserId, bpmToken, userDetail ?? undefined, cachedToken ? cachedUser : undefined, 'LBP_DING_FAILED', !validate);
                const session = await context.context.internalAdapter.createSession(userId, false, validate ? {
                    lbpSessionBinding: await encryptBinding(context.context, { userId: lbpUserId, token: bpmToken }),
                } : undefined, Boolean(validate));
                if (!session)
                    throw bpmUnavailable();
                await setSessionCookie(context, {
                    session,
                    user: { id: userId },
                });
                return context.json({
                    session: { id: session.id },
                    user: { id: userId },
                    bpmToken, // Return token to client for localStorage storage
                });
            }),
            lbpProfile: createAuthEndpoint('/lbp-profile', {
                method: 'GET',
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                const session = validate ? (await getSessionFromCtx(context, { disableCookieCache: true }))?.session : undefined;
                if (validate && !session)
                    throw new APIError('UNAUTHORIZED');
                const binding = validate && session ? await validate(context, session) : undefined;
                const bpmToken = binding ? binding.source === 'lbp' ? binding.token : null
                    : context.request.headers.get('X-Bpm-Token');
                if (!bpmToken) {
                    return context.json({ data: null });
                }
                let detail;
                try {
                    detail = binding?.source === 'lbp' && binding.detail !== undefined
                        ? userDetailSchema.safeParse(binding.detail).data
                        : await fetchUserDetail(apiBaseUrl, bpmToken);
                }
                catch (error) {
                    if (session && error instanceof APIError && error.body?.code === 'LBP_TOKEN_EXPIRED') {
                        return revokeBpmSession(context, session);
                    }
                    throw error;
                }
                if (!detail) {
                    throw new APIError('SERVICE_UNAVAILABLE', {
                        code: 'LBP_PROFILE_UNAVAILABLE',
                        message: 'LBP profile service unavailable.',
                    });
                }
                return context.json({ data: detail });
            }),
            lbpToken: createAuthEndpoint('/lbp-token', {
                method: 'GET',
                use: validate ? [] : [sessionMiddleware],
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                if (validate) {
                    const session = (await getSessionFromCtx(context, { disableCookieCache: true }))?.session;
                    if (!session)
                        throw new APIError('UNAUTHORIZED');
                    const result = await validate(context, session);
                    return context.json({ bpmToken: result.source === 'lbp' ? result.token : null });
                }
                const adapter = context.context.internalAdapter;
                const user = await adapter.findUserById(context.context.session.user.id);
                const accountId = user?.lbpUserId;
                const bpmToken = redis && typeof accountId === 'string'
                    ? await getRedisToken(redis, accountId)
                    : undefined;
                if (!bpmToken) {
                    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                        status: 401,
                        headers: { 'Content-Type': 'application/json' },
                    });
                }
                return context.json({ bpmToken });
            }),
            clearBpmToken: createAuthEndpoint('/clear-bpm-token', {
                method: 'POST',
                use: validate ? [] : [sessionMiddleware],
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                // Strict mode retains only the session binding; sign-out deletes the session itself.
                if (validate)
                    return context.json({ success: true });
                await context.context.internalAdapter.updateUser(context.context.session.user.id, { lbpBpmToken: null });
                return context.json({ success: true });
            }),
        },
        rateLimit: [
            { pathMatcher: (path) => path === '/sign-in/lbp', window: 60, max: 5 },
            {
                pathMatcher: (path) => path === '/sign-in/lbp-ding',
                window: 60,
                max: 5,
            },
        ],
        $ERROR_CODES: {
            LBP_AUTH_FAILED: {
                code: 'LBP_AUTH_FAILED',
                message: 'Invalid user ID or password.',
            },
            LBP_DING_FAILED: {
                code: 'LBP_DING_FAILED',
                message: 'DingTalk sign-in failed.',
            },
        },
        schema: {
            ...(validate && {
                session: { fields: {
                        lbpSessionBinding: { type: 'string', required: false, input: false, returned: false },
                    } },
            }),
            user: {
                fields: {
                    ...(validate && { lbpUserId: { type: 'string', required: false, input: false } }),
                    dingId: { type: 'string', required: false, input: false },
                    lbpBpmToken: {
                        type: 'string',
                        required: false,
                        input: false,
                        ...(validate && { returned: false }),
                    },
                },
            },
        },
    };
}
//# sourceMappingURL=lbp.js.map