import { createHash, randomBytes } from 'node:crypto';
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, sessionMiddleware, } from 'better-auth/api';
import { deleteSessionCookie, setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import { BPM_SESSION_INVALID, issuerBpmValidation } from './bpm-session.js';
const CODE_TTL_MS = 60_000;
const callbackSchema = z.string().url().max(2048).refine((value) => {
    const url = URL.parse(value);
    if (!url)
        return false;
    return ['http:', 'https:'].includes(url.protocol) &&
        !url.username && !url.password && !url.hash && !url.search;
}, 'Expected an HTTP(S) callback without credentials, query or fragment.');
const authorizeQuery = z.object({
    redirectUri: callbackSchema,
    state: z.string().min(1).max(512),
    codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const consumeBody = z.object({
    redirectUri: callbackSchema,
    code: z.string().min(32).max(256),
    codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});
const identitySchema = z.object({
    id: z.string().min(1).max(256),
    subject: z.string().min(1).max(256),
    name: z.string().min(1).max(255),
    email: z.string().email().optional(),
    image: z.string().max(2048).optional(),
});
const exchangeSchema = identitySchema.extend({
    handle: z.string().min(32).max(256),
    bpmToken: z.string().min(1).optional(),
});
const signInBody = z.object({
    code: z.string().min(32).max(256),
    codeVerifier: consumeBody.shape.codeVerifier,
});
const syncUserSchema = z.object({
    id: z.string().min(1).max(256),
    name: z.string().min(1).max(255),
    lbpUserId: z.string().min(1).max(256).nullable().optional(),
    dingId: z.string().max(128).nullable().optional(),
    email: z.string().email().optional(),
    image: z.string().max(2048).nullable().optional(),
}).passthrough();
const syncUsersBody = z.object({
    users: z.array(syncUserSchema).max(1000),
});
const syncExcludedFields = new Set([
    'id',
    'ssoSessionHandle',
]);
const introspectBody = z.object({
    redirectUri: callbackSchema,
    handle: z.string().min(32).max(256),
});
function codeIdentifier(serviceId, code) {
    const digest = createHash('sha256').update(code).digest('hex');
    return `app-sso:${serviceId}:${digest}`;
}
function handleIdentifier(serviceId, handle) {
    return `app-sso-session:${serviceId}:${handle}`;
}
function localSessionIdentifier(token) {
    return `app-sso-local:${createHash('sha256').update(token).digest('hex')}`;
}
function syncUserFields(user) {
    const fields = Object.fromEntries(Object.entries(user).filter(([key]) => {
        const normalized = key.toLowerCase();
        return !syncExcludedFields.has(key) &&
            !normalized.includes('password') &&
            !normalized.includes('token') &&
            !normalized.startsWith('session');
    }));
    for (const key of ['createdAt', 'updatedAt']) {
        const value = fields[key];
        if (typeof value === 'string' || typeof value === 'number')
            fields[key] = new Date(value);
    }
    return fields;
}
async function findSsoUser(adapter, id, subject, email, namespace, allowLegacyId = false) {
    const synthetic = syntheticEmail(namespace, subject ?? id);
    const [byId, byLbp, bySynthetic, byEmail] = await Promise.all([
        adapter.findUserById(id),
        subject
            ? adapter.listUsers(2, 0, undefined, [{ field: 'lbpUserId', value: subject }])
            : [],
        adapter.findUserByEmail(synthetic),
        email === synthetic ? null : adapter.findUserByEmail(email),
    ]);
    const matches = [...new Map([
            [byId?.id, byId],
            ...(byLbp ?? []).map((user) => [user.id, user]),
            [bySynthetic?.user?.id, bySynthetic?.user],
            [byEmail?.user?.id, byEmail?.user],
        ].filter(([userId, user]) => userId && user).map(([userId, user]) => [userId, user])).values()];
    if (matches.length > 1)
        return { conflict: true };
    const user = matches[0];
    const legacyMatch = byLbp?.some((candidate) => candidate.id === user?.id) || bySynthetic?.user?.id === user?.id;
    if (user && (subject && user.lbpUserId && user.lbpUserId !== subject || user.id !== id && (!allowLegacyId || !legacyMatch))) {
        return { conflict: true };
    }
    return { conflict: false, user };
}
function createCode() {
    return randomBytes(32).toString('base64url');
}
function syntheticEmail(serviceId, subject) {
    const digest = createHash('sha256')
        .update(`app-sso:${serviceId}:${subject}`)
        .digest('hex');
    return `sso.${digest}@identity.invalid`;
}
function callbackId(redirectUri) {
    return createHash('sha256').update(redirectUri).digest('hex');
}
function loginRedirect(request) {
    const url = new URL(request.url);
    const authorizePath = url.pathname;
    const loginPath = authorizePath.replace(/\/api\/auth\/sso\/authorize$/, '/login');
    const login = new URL(loginPath, url.origin);
    login.searchParams.set('redirect', `${url.pathname}${url.search}`);
    return new Response(null, { status: 302, headers: { location: login.toString() } });
}
function appendCode(redirectUri, code, state) {
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state)
        target.searchParams.set('state', state);
    return target.toString();
}
async function postToAuthority(authorityUrl, path, body, schema) {
    try {
        const response = await fetch(`${authorityUrl.replace(/\/$/, '')}/api/auth/sso/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        });
        if (path === 'consume' && response.status === 401) {
            throw new APIError('UNAUTHORIZED', {
                code: 'SSO_CODE_INVALID', message: 'The SSO code is invalid or expired.',
            });
        }
        if (!response.ok)
            throw new Error('SSO authority rejected the request.');
        return schema.parse(await response.json());
    }
    catch (error) {
        if (error instanceof APIError)
            throw error;
        throw new APIError('SERVICE_UNAVAILABLE', {
            code: 'SSO_AUTHORITY_UNAVAILABLE', message: 'The main application is unavailable.',
        });
    }
}
export function ssoAuth(options) {
    if (options.role === 'issuer') {
        return {
            id: 'nocobase-app-sso',
            endpoints: {
                ssoAuthorize: createAuthEndpoint('/sso/authorize', {
                    method: 'GET',
                    query: authorizeQuery,
                    requireHeaders: true,
                    metadata: { noStore: true },
                }, async (context) => {
                    const query = context.query;
                    const clientId = callbackId(query.redirectUri);
                    const session = await getSessionFromCtx(context, { disableCookieCache: options.enforceBpmSession });
                    if (!session?.session)
                        return loginRedirect(context.request);
                    if (options.enforceBpmSession) {
                        try {
                            const result = await issuerBpmValidation(context)(context, session.session);
                            if (result.source === 'local') {
                                throw new APIError('FORBIDDEN', {
                                    code: 'LBP_SSO_LOGIN_REQUIRED',
                                    message: context.request?.headers.get('accept-language')?.toLowerCase().startsWith('zh')
                                        ? '请使用 LBP 登录后访问子应用。' : 'Sign in with LBP to access the sub-application.',
                                });
                            }
                        }
                        catch (error) {
                            if (error instanceof APIError && error.body?.code === BPM_SESSION_INVALID) {
                                return loginRedirect(context.request);
                            }
                            throw error;
                        }
                    }
                    const code = createCode();
                    const handle = createCode();
                    const sessionToken = session.session.token;
                    if (!sessionToken) {
                        throw new APIError('INTERNAL_SERVER_ERROR', {
                            code: 'SSO_SESSION_UNAVAILABLE',
                            message: 'The central session could not be resolved.',
                        });
                    }
                    const storedUser = options.enforceBpmSession ? undefined :
                        await context.context.internalAdapter.findUserById(session.user.id);
                    const bpmToken = storedUser
                        ? Reflect.get(storedUser, 'lbpBpmToken')
                        : undefined;
                    await context.context.internalAdapter.createVerificationValue({
                        identifier: handleIdentifier(clientId, handle),
                        value: sessionToken,
                        expiresAt: session.session.expiresAt,
                    });
                    await context.context.internalAdapter.createVerificationValue({
                        identifier: codeIdentifier(clientId, code),
                        value: JSON.stringify({
                            ...exchangeSchema.parse({
                                id: session.user.id,
                                subject: session.user.lbpUserId ??
                                    session.user.id,
                                name: session.user.name || session.user.id,
                                email: session.user.email || undefined,
                                image: session.user.image || undefined,
                                handle,
                                bpmToken: typeof bpmToken === 'string' ? bpmToken : undefined,
                            }),
                            codeChallenge: query.codeChallenge,
                            sessionToken,
                        }),
                        expiresAt: new Date(Date.now() + CODE_TTL_MS),
                    });
                    return new Response(null, {
                        status: 302,
                        headers: { location: appendCode(query.redirectUri, code, query.state) },
                    });
                }),
                ssoConsume: createAuthEndpoint('/sso/consume', {
                    method: 'POST',
                    body: consumeBody,
                    requireHeaders: true,
                    metadata: { noStore: true },
                }, async (context) => {
                    const body = context.body;
                    const adapter = context.context.internalAdapter;
                    const identifier = codeIdentifier(callbackId(body.redirectUri), body.code);
                    const verification = await adapter.findVerificationValue(identifier);
                    const stored = verification ? JSON.parse(verification.value) : undefined;
                    const challenge = createHash('sha256').update(body.codeVerifier).digest('base64url');
                    const session = stored ? await adapter.findSession(stored.sessionToken) : null;
                    if (!verification || verification.expiresAt <= new Date() ||
                        stored.codeChallenge !== challenge ||
                        !session || session.session.expiresAt <= new Date()) {
                        throw new APIError('UNAUTHORIZED', {
                            code: 'SSO_CODE_INVALID',
                            message: 'The SSO code is invalid or expired.',
                        });
                    }
                    const binding = options.enforceBpmSession
                        ? await issuerBpmValidation(context)(context, session.session)
                        : undefined;
                    if (binding?.source === 'local') {
                        throw new APIError('UNAUTHORIZED', { code: 'LBP_SSO_LOGIN_REQUIRED' });
                    }
                    if (verification.expiresAt <= new Date()) {
                        throw new APIError('UNAUTHORIZED', { code: 'SSO_CODE_INVALID' });
                    }
                    const consumed = await adapter.consumeVerificationValue(identifier);
                    if (!consumed) {
                        throw new APIError('UNAUTHORIZED', {
                            code: 'SSO_CODE_INVALID',
                            message: 'The SSO code is invalid or expired.',
                        });
                    }
                    return context.json({
                        data: exchangeSchema.parse({
                            ...JSON.parse(consumed.value),
                            ...(binding?.source === 'lbp' && { bpmToken: binding.token }),
                        }),
                    });
                }),
                ssoIntrospect: createAuthEndpoint('/sso/introspect', {
                    method: 'POST',
                    body: introspectBody,
                    requireHeaders: true,
                    metadata: { noStore: true },
                }, async (context) => {
                    const body = context.body;
                    const handle = await context.context.internalAdapter.findVerificationValue(handleIdentifier(callbackId(body.redirectUri), body.handle));
                    if (!handle || handle.expiresAt <= new Date())
                        return context.json({ data: { active: false } });
                    const session = await context.context.internalAdapter.findSession(handle.value);
                    let active = Boolean(session && session.session.expiresAt > new Date());
                    if (options.enforceBpmSession && session && active) {
                        try {
                            active = (await issuerBpmValidation(context)(context, session.session)).source === 'lbp';
                        }
                        catch (error) {
                            if (!(error instanceof APIError) || error.body?.code !== BPM_SESSION_INVALID)
                                throw error;
                            active = false;
                        }
                    }
                    return context.json({
                        data: { active },
                    });
                }),
                ssoLogout: createAuthEndpoint('/sso/logout', {
                    method: 'POST',
                    body: introspectBody,
                    requireHeaders: true,
                    metadata: { noStore: true },
                }, async (context) => {
                    const body = context.body;
                    const identifier = handleIdentifier(callbackId(body.redirectUri), body.handle);
                    const handle = await context.context.internalAdapter.consumeVerificationValue(identifier);
                    if (handle) {
                        const session = await context.context.internalAdapter.findSession(handle.value);
                        if (session && !options.enforceBpmSession) {
                            await context.context.internalAdapter.updateUser(session.user.id, { lbpBpmToken: null });
                        }
                        await context.context.internalAdapter.deleteSession(handle.value);
                    }
                    return context.json({ data: { active: false } });
                }),
            },
            schema: undefined,
        };
    }
    const authorityUrl = callbackSchema.parse(options.authorityUrl).replace(/\/+$/, '');
    const appUrl = new URL(callbackSchema.parse(options.appUrl)).toString().replace(/\/+$/, '');
    const redirectUri = `${appUrl}/auth/sso`;
    const sessionStatusSchema = z.object({ data: z.object({ active: z.boolean() }) });
    return {
        id: 'nocobase-app-sso',
        hooks: {
            before: [{
                    matcher: (context) => context.path === '/get-session',
                    handler: createAuthMiddleware(async (context) => ({
                        context: { query: { ...context.query, disableCookieCache: true } },
                    })),
                }],
            after: [{
                    matcher: (context) => context.path === '/get-session',
                    handler: createAuthMiddleware(async (context) => {
                        // Bearer headers are applied after before hooks; check the resolved session.
                        const session = context.context.session;
                        if (!session || !Reflect.get(session.user, 'ssoSessionHandle'))
                            return;
                        const adapter = context.context.internalAdapter;
                        const identifier = localSessionIdentifier(session.session.token);
                        const binding = await adapter.findVerificationValue(identifier);
                        const result = binding && binding.expiresAt > new Date()
                            ? await postToAuthority(authorityUrl, 'introspect', {
                                redirectUri, handle: binding.value,
                            }, sessionStatusSchema)
                            : null;
                        if (!result?.data.active) {
                            await adapter.deleteSession(session.session.token);
                            await adapter.consumeVerificationValue(identifier);
                            deleteSessionCookie(context);
                            throw new APIError('UNAUTHORIZED', {
                                code: 'SSO_SESSION_INACTIVE', message: 'The central session has ended.',
                            });
                        }
                    }),
                }],
        },
        endpoints: {
            prepareSso: createAuthEndpoint('/sso/prepare', { method: 'POST', body: z.object({}), requireRequest: true, metadata: { noStore: true } }, async (context) => {
                const state = createCode();
                const codeVerifier = createCode();
                const authorize = new URL(`${authorityUrl}/api/auth/sso/authorize`);
                authorize.searchParams.set('redirectUri', redirectUri);
                authorize.searchParams.set('state', state);
                authorize.searchParams.set('codeChallenge', createHash('sha256').update(codeVerifier).digest('base64url'));
                return context.json({ authorizationUrl: authorize.toString(), state, codeVerifier });
            }),
            syncSsoUsers: createAuthEndpoint('/sso/sync-users', {
                method: 'POST',
                body: syncUsersBody,
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                // Only accept the session resolved by the API Keys plugin, never a login cookie.
                const key = context.headers?.get('x-api-key');
                const session = context.context.session;
                if (!key || !session || session.session.token !== key) {
                    throw new APIError('UNAUTHORIZED', {
                        code: 'SSO_SYNC_API_KEY_REQUIRED', message: 'A valid NocoBase API key is required.',
                    });
                }
                const apiKey = await context.context.adapter.findOne({
                    model: 'apikey',
                    where: [{ field: 'id', value: session.session.id }],
                });
                if (!apiKey || apiKey.referenceId !== session.user.id) {
                    throw new APIError('UNAUTHORIZED', {
                        code: 'SSO_SYNC_API_KEY_REQUIRED', message: 'A valid NocoBase API key is required.',
                    });
                }
                const adapter = context.context.internalAdapter;
                const result = {
                    total: context.body.users.length,
                    created: 0,
                    updated: 0,
                    conflicts: [],
                    failed: [],
                };
                for (const user of context.body.users) {
                    try {
                        const email = user.email ?? syntheticEmail(options.serviceId ?? appUrl, user.lbpUserId ?? user.id);
                        const identity = await findSsoUser(adapter, user.id, user.lbpUserId ?? undefined, email, options.serviceId ?? appUrl, true);
                        if (identity.conflict) {
                            result.conflicts.push({ id: user.id, code: 'USER_ID_CONFLICT' });
                            continue;
                        }
                        const fields = syncUserFields(user);
                        if (identity.user) {
                            await adapter.updateUser(identity.user.id, { ...fields, id: user.id });
                            result.updated += 1;
                        }
                        else {
                            await adapter.createUser({
                                id: user.id,
                                email,
                                emailVerified: false,
                                createdAt: new Date(),
                                updatedAt: new Date(),
                                ...fields,
                            }, context.request);
                            result.created += 1;
                        }
                    }
                    catch {
                        result.failed.push({ id: user.id, code: 'SYNC_FAILED' });
                    }
                }
                return context.json(result);
            }),
            signInWithSso: createAuthEndpoint('/sign-in/sso', {
                method: 'POST',
                body: signInBody,
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                const body = await postToAuthority(authorityUrl, 'consume', {
                    redirectUri, code: context.body.code, codeVerifier: context.body.codeVerifier,
                }, z.object({ data: exchangeSchema }));
                const adapter = context.context.internalAdapter;
                const namespace = options.serviceId ?? appUrl;
                const email = body.data.email ?? syntheticEmail(namespace, body.data.subject);
                const identity = await findSsoUser(adapter, body.data.id, body.data.subject, syntheticEmail(namespace, body.data.subject), namespace, true);
                if (identity.conflict) {
                    throw new APIError('CONFLICT', {
                        code: 'SSO_USER_ID_CONFLICT',
                        message: 'The SSO identity is linked to conflicting local users.',
                    });
                }
                const emailOwner = body.data.email
                    ? await adapter.findUserByEmail(body.data.email)
                    : null;
                if (emailOwner && emailOwner.user.id !== identity.user?.id) {
                    throw new APIError('CONFLICT', {
                        code: 'SSO_USER_EMAIL_CONFLICT',
                        message: 'The SSO email is already linked to a local user.',
                    });
                }
                const existing = identity.user ? { user: identity.user } : undefined;
                const user = existing
                    ? await adapter.updateUser(existing.user.id, {
                        name: body.data.name,
                        lbpUserId: body.data.subject,
                        ssoSessionHandle: body.data.handle,
                        ...(body.data.email ? { email: body.data.email } : {}),
                        ...(body.data.image ? { image: body.data.image } : {}),
                    })
                    : await adapter.createUser({
                        id: body.data.id,
                        email,
                        emailVerified: false,
                        name: body.data.name,
                        lbpUserId: body.data.subject,
                        ...(body.data.image ? { image: body.data.image } : {}),
                        ssoSessionHandle: body.data.handle,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    }, context.request);
                const session = await adapter.createSession(user.id, false);
                // Bind each browser session separately; the user field is only an SSO marker.
                await adapter.createVerificationValue({
                    identifier: localSessionIdentifier(session.token),
                    value: body.data.handle,
                    expiresAt: session.expiresAt,
                });
                await setSessionCookie(context, {
                    session,
                    user: { id: user.id },
                });
                return context.json({
                    user: { id: user.id },
                    session: { id: session.id },
                    bpmToken: body.data.bpmToken,
                });
            }),
            signOutWithSso: createAuthEndpoint('/sign-out/sso', {
                method: 'POST',
                use: [sessionMiddleware],
                requireRequest: true,
                metadata: { noStore: true },
            }, async (context) => {
                const adapter = context.context.internalAdapter;
                const identifier = localSessionIdentifier(context.context.session.session.token);
                const binding = await adapter.findVerificationValue(identifier);
                if (binding) {
                    await postToAuthority(authorityUrl, 'logout', {
                        redirectUri, handle: binding.value,
                    }, sessionStatusSchema);
                }
                await adapter.consumeVerificationValue(identifier);
                await context.context.internalAdapter.updateUser(context.context.session.user.id, { lbpBpmToken: null });
                await context.context.internalAdapter.deleteSession(context.context.session.session.token);
                deleteSessionCookie(context);
                return context.json({ success: true });
            }),
        },
        schema: {
            user: {
                fields: {
                    lbpUserId: {
                        type: 'string', required: false, input: false,
                    },
                    dingId: {
                        type: 'string', required: false, input: false,
                    },
                    lbpBpmToken: {
                        type: 'string', required: false, input: false,
                    },
                    ssoSessionHandle: {
                        type: 'string',
                        required: false,
                        input: false,
                    },
                },
            },
        },
    };
}
export { CODE_TTL_MS, codeIdentifier, handleIdentifier, syntheticEmail };
//# sourceMappingURL=sso.js.map