import { APIError } from 'better-auth/api';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { z } from 'zod';
export const BPM_SESSION_INVALID = 'LBP_BPM_SESSION_INVALID';
const errorMessage = 'LBP session expired. Please sign in again.';
const localBinding = z.literal('local');
const lbpBinding = z.object({ userId: z.string().min(1), token: z.string().min(1) });
export function bpmUnavailable() {
    return new APIError('SERVICE_UNAVAILABLE', {
        code: 'LBP_BPM_VALIDATION_UNAVAILABLE',
        message: 'LBP session validation is temporarily unavailable.',
    });
}
function timeout(operation, ms) {
    let timer;
    return Promise.race([
        operation,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Redis read timed out')), ms); }),
    ]).finally(() => clearTimeout(timer));
}
export function requestUserDetail(apiBaseUrl, token) {
    return fetch(`${apiBaseUrl}/lbp/v1/api/auth/userDetail`, {
        headers: { Authorization: token },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
    });
}
export async function checkBpmToken(apiBaseUrl, readRedis, userId, token) {
    let redisFailed = false;
    try {
        const cached = await timeout(readRedis(userId), 2_000);
        if (cached !== null)
            return { status: cached === token ? 'valid' : 'invalid' };
    }
    catch {
        redisFailed = true;
    }
    try {
        const response = await requestUserDetail(apiBaseUrl, token);
        if (response.status === 401)
            return { status: 'invalid' };
        if (response.status === 200 && !redisFailed) {
            return { status: 'valid', detail: await response.json().catch(() => undefined) };
        }
    }
    catch {
        // A gateway or network failure cannot establish expiration.
    }
    return { status: 'unavailable' };
}
export function encryptBinding(context, binding) {
    return symmetricEncrypt({ key: context.secretConfig ?? context.secret, data: JSON.stringify(binding) });
}
async function readBinding(context, session, cache) {
    const { id } = session;
    const now = Date.now();
    const expiresAt = Math.min(now + 30_000, session.expiresAt.getTime());
    const cached = cache?.get(id);
    const hit = cached && cached.expiresAt > now && expiresAt > now;
    const stored = hit ? cached.stored : (await context.adapter.findOne({
        model: 'session', where: [{ field: 'token', value: session.token }],
    }))?.lbpSessionBinding;
    if (!stored)
        return undefined;
    try {
        const binding = stored === 'local' ? stored : lbpBinding.parse(JSON.parse(await symmetricDecrypt({
            key: context.secretConfig ?? context.secret, data: stored,
        })));
        const remaining = expiresAt - Date.now();
        if (cache && !hit && remaining > 0) {
            clearTimeout(cache.get(id)?.timer);
            cache.delete(id);
            const timer = setTimeout(() => cache.delete(id), remaining).unref();
            cache.set(id, { stored, expiresAt, timer });
            if (cache.size > 1_000) {
                const oldest = cache.keys().next().value;
                clearTimeout(cache.get(oldest)?.timer);
                cache.delete(oldest);
            }
        }
        return binding;
    }
    catch {
        throw bpmUnavailable();
    }
}
export async function revokeBpmSession(context, session) {
    await context.context.internalAdapter.deleteSession(session.token);
    // A stale response must not overwrite the cookie of a newer browser session.
    const headers = Reflect.get(context.context, 'responseHeaders');
    if (headers instanceof Headers)
        headers.delete('set-cookie');
    context.responseHeaders?.delete('set-cookie');
    throw new APIError('UNAUTHORIZED', { code: BPM_SESSION_INVALID, message: errorMessage });
}
export function createBpmValidation(apiBaseUrl, readRedis) {
    const bindingCaches = new WeakMap();
    return async (context, session) => {
        const { internalAdapter, secondaryStorage } = context.context;
        let cache;
        // The initial session lookup must still confirm the session in the database.
        if (!secondaryStorage) {
            cache = bindingCaches.get(internalAdapter);
            if (!cache)
                bindingCaches.set(internalAdapter, cache = new Map());
        }
        let binding;
        try {
            binding = await readBinding(context.context, session, cache);
        }
        catch {
            throw bpmUnavailable();
        }
        if (!binding)
            return revokeBpmSession(context, session);
        if (binding === 'local')
            return { source: 'local' };
        const result = await checkBpmToken(apiBaseUrl, readRedis, binding.userId, binding.token);
        if (result.status === 'invalid')
            return revokeBpmSession(context, session);
        if (result.status !== 'valid')
            throw bpmUnavailable();
        return { source: 'lbp', token: binding.token, detail: result.detail };
    };
}
export function issuerBpmValidation(context) {
    const plugin = context.context.options.plugins?.find(({ id }) => id === 'nocobase-lbp-auth');
    const validation = plugin?.options?.validateBpmSession;
    if (!validation)
        throw bpmUnavailable();
    return validation;
}
//# sourceMappingURL=bpm-session.js.map