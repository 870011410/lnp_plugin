import { Fragment as _Fragment, jsx as _jsx } from "react/jsx-runtime";
import { resolveAppUrl, useService, useToaster } from '@nocobase/app-client';
import { authenticationClientToken } from '@nocobase/app-plugin-authentication/client';
import { useTranslation } from '@nocobase/i18n/client';
import { useEffect } from 'react';
/**
 * LbpAuthProvider wraps the application to handle global LBP authentication errors.
 *
 * - Monitors authentication errors (401) from LBP-related API calls
 * - Automatically clears expired bpmToken from localStorage
 * - Redirects to login page on authentication failure
 *
 * Usage:
 * ```tsx
 * import { LbpAuthProvider } from '@lifewit/app-plugin-lbp-auth/client';
 *
 * <LbpAuthProvider>
 *   <App />
 * </LbpAuthProvider>
 * ```
 */
export function LbpAuthProvider({ children, enforceBpmSession = false, }) {
    const toaster = useToaster();
    const { t, i18n } = useTranslation();
    const chinese = i18n?.language?.toLowerCase().startsWith('zh');
    const client = useService(authenticationClientToken);
    useEffect(() => {
        const originalFetch = window.fetch;
        if (enforceBpmSession) {
            const apiPath = resolveAppUrl('/api/');
            const prefix = new URL(apiPath, window.location.href).pathname.replace(/\/$/, '') + '/';
            let generation = 0;
            let redirected = false;
            window.fetch = async (input, init) => {
                const url = new URL(input instanceof Request ? input.url : input, window.location.href);
                if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) {
                    return originalFetch(input, init);
                }
                const token = localStorage.getItem('bpmToken');
                const requestGeneration = generation;
                const response = await originalFetch(input, init);
                const path = url.pathname.slice(prefix.length);
                if (response.ok && (path.startsWith('auth/sign-in/') || path === 'auth/sign-out')) {
                    generation++;
                    redirected = false;
                    if (path === 'auth/sign-out' || path === 'auth/sign-in/email' || path === 'auth/sign-in/username') {
                        localStorage.removeItem('bpmToken');
                    }
                }
                else if (response.status === 401 && !redirected) {
                    const body = await response.clone().json().catch(() => undefined);
                    if ((body?.error?.reason ?? body?.reason ?? body?.code) === 'LBP_BPM_SESSION_INVALID' &&
                        requestGeneration === generation && token === localStorage.getItem('bpmToken') && !redirected) {
                        redirected = true;
                        localStorage.removeItem('bpmToken');
                        toaster.show({
                            type: 'error',
                            title: t('lbp.tokenExpired', {
                                defaultValue: chinese ? '会话已失效，请重新登录。' : 'Session expired. Please sign in again.',
                            }),
                        });
                        window.location.replace(resolveAppUrl('/login'));
                    }
                }
                return response;
            };
            return () => { window.fetch = originalFetch; };
        }
        let logout;
        const handleAuthError = () => (logout ??= (async () => {
            localStorage.removeItem('bpmToken');
            await originalFetch(resolveAppUrl('/api/auth/clear-bpm-token'), {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
            }).catch(() => undefined);
            const result = await client.signOut();
            if (result.error)
                throw new Error(result.error.message);
            toaster.show({
                type: 'error',
                title: t('lbp.tokenExpired', {
                    defaultValue: 'Session expired. Please sign in again.',
                }),
            });
            // Reload also drops the authentication context cached below this root provider.
            window.location.replace(resolveAppUrl('/login'));
        })());
        const refreshToken = async () => {
            try {
                const response = await originalFetch(resolveAppUrl('/api/auth/lbp-token'), {
                    credentials: 'include',
                });
                if (!response.ok)
                    return undefined;
                const body = (await response.json());
                if (typeof body.bpmToken !== 'string' || !body.bpmToken)
                    return undefined;
                localStorage.setItem('bpmToken', body.bpmToken);
                return body.bpmToken;
            }
            catch {
                return undefined;
            }
        };
        window.fetch = async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : input, window.location.href);
            const isLbpRequest = url.origin === window.location.origin && (url.pathname.endsWith('/lbp-profile') ||
                url.pathname.includes('/lbp/') ||
                url.pathname.includes('/lbpOrg/'));
            if (!isLbpRequest)
                return originalFetch(input, init);
            const request = new Request(input instanceof Request ? input : url, init);
            // Preserve the body before fetch consumes it so a POST can be retried once.
            const retry = request.clone();
            let response = await originalFetch(request);
            if (response.status === 401) {
                const refreshedToken = await refreshToken();
                if (refreshedToken) {
                    retry.headers.set('X-Bpm-Token', refreshedToken);
                    response = await originalFetch(retry);
                }
            }
            if (response.status === 401)
                await handleAuthError();
            return response;
        };
        return () => {
            window.fetch = originalFetch;
        };
    }, [client, toaster, t, chinese, enforceBpmSession]);
    return _jsx(_Fragment, { children: children });
}
//# sourceMappingURL=lbp-auth-provider.js.map