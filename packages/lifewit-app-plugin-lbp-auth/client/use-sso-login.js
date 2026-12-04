import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { resolveAppUrl } from '@nocobase/app-client';
import { useRef, useState } from 'react';
function attemptKey() {
    return `sso.attempt:${resolveAppUrl('/auth/sso')}`;
}
function safeNext(next) {
    const base = new URL(resolveAppUrl('/'), window.location.origin);
    const target = new URL(next, base);
    const prefix = `${base.pathname.replace(/\/+$/, '')}/`;
    if (target.origin !== base.origin ||
        !(target.pathname === prefix.slice(0, -1) || target.pathname.startsWith(prefix)) ||
        [resolveAppUrl('/login'), resolveAppUrl('/auth/sso')].includes(target.pathname.replace(/\/+$/, ''))) {
        return base.href;
    }
    return target.href;
}
function readAttempt() {
    const attempt = JSON.parse(sessionStorage.getItem(attemptKey()) ?? 'null');
    if (!attempt?.state || !attempt.codeVerifier || typeof attempt.next !== 'string') {
        throw new Error('登录状态已失效，请重新发起 SSO 登录。');
    }
    return attempt;
}
/** Exchange a main-application SSO code and refresh the local session. */
export function useSsoLogin() {
    const { client, refresh } = useAuthentication();
    const [isPending, setIsPending] = useState(false);
    const [error, setError] = useState(null);
    const inFlight = useRef(false);
    const auth = client;
    async function start(next = resolveAppUrl('/')) {
        if (inFlight.current)
            return false;
        inFlight.current = true;
        setIsPending(true);
        setError(null);
        try {
            const result = await auth.$fetch('/sso/prepare', { method: 'POST', body: {} });
            if (result.error)
                throw new Error(result.error.message ?? 'SSO 未配置。');
            const data = result.data ?? result;
            if (!data.authorizationUrl || !data.state || !data.codeVerifier)
                throw new Error('SSO 授权参数无效。');
            sessionStorage.setItem(attemptKey(), JSON.stringify({
                state: data.state, codeVerifier: data.codeVerifier, next: safeNext(next),
            }));
            window.location.assign(data.authorizationUrl);
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'SSO 登录失败。');
            return false;
        }
        finally {
            inFlight.current = false;
            setIsPending(false);
        }
    }
    async function submit(code) {
        if (inFlight.current)
            return false;
        inFlight.current = true;
        setIsPending(true);
        setError(null);
        try {
            const attempt = readAttempt();
            const callback = new URL(window.location.href);
            const state = callback.searchParams.get('state');
            callback.searchParams.delete('code');
            callback.searchParams.delete('state');
            window.history.replaceState(null, '', `${callback.pathname}${callback.search}${callback.hash}`);
            sessionStorage.removeItem(attemptKey());
            if (state !== attempt.state)
                throw new Error('登录状态校验失败，请重新发起 SSO 登录。');
            const result = await auth.$fetch('/sign-in/sso', {
                method: 'POST', body: { code, codeVerifier: attempt.codeVerifier },
            });
            if (result.error) {
                setError(result.error.message ?? 'SSO sign-in failed.');
                return false;
            }
            const bpmToken = result.bpmToken ?? result.data?.bpmToken;
            if (bpmToken)
                localStorage.setItem('bpmToken', bpmToken);
            else
                localStorage.removeItem('bpmToken');
            await refresh();
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'SSO sign-in failed.');
            return false;
        }
        finally {
            inFlight.current = false;
            setIsPending(false);
        }
    }
    async function complete() {
        try {
            const attempt = readAttempt();
            const code = new URL(window.location.href).searchParams.get('code');
            if (!code)
                throw new Error('缺少 SSO code，请重新发起登录。');
            if (!(await submit(code)))
                return false;
            window.location.replace(safeNext(attempt.next));
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'SSO 登录失败。');
            return false;
        }
    }
    return { error, isPending, start, submit, complete };
}
//# sourceMappingURL=use-sso-login.js.map