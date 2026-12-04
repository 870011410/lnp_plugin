import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { resolveAppUrl } from '@nocobase/app-client';
import { useEffect, useRef } from 'react';
import { useSsoLogin } from './use-sso-login.js';
/** Mount at /auth/sso; it starts authorization or completes the callback. */
export function SsoCallbackPage() {
    const { start, complete, error } = useSsoLogin();
    const attempted = useRef(false);
    useEffect(() => {
        if (attempted.current)
            return;
        attempted.current = true;
        const params = new URLSearchParams(window.location.search);
        if (params.has('code'))
            void complete();
        else
            void start(params.get('next') ?? params.get('redirect') ?? resolveAppUrl('/'));
    }, [start, complete]);
    return error ? (_jsxs("div", { role: "alert", children: [_jsx("p", { children: error }), _jsx("a", { href: resolveAppUrl('/auth/sso'), children: "\u91CD\u65B0\u767B\u5F55" })] })) : _jsx("p", { role: "status", children: "\u6B63\u5728\u767B\u5F55\u2026" });
}
export default SsoCallbackPage;
//# sourceMappingURL=sso-callback-page.js.map