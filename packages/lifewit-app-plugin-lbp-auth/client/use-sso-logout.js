import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useClientApplication } from '@nocobase/app-client';
import { useState } from 'react';
export function useSsoLogout() {
    const { client, refresh } = useAuthentication();
    const { config } = useClientApplication();
    const [isPending, setIsPending] = useState(false);
    const available = config.public.get('sso.enabled') !== false;
    async function submit() {
        if (!available || isPending)
            return false;
        setIsPending(true);
        try {
            const result = await client.$fetch('/sign-out/sso', { method: 'POST', body: {} });
            if (result.error)
                return false;
            localStorage.removeItem('bpmToken');
            await refresh();
            return true;
        }
        finally {
            setIsPending(false);
        }
    }
    return { available, isPending, submit };
}
//# sourceMappingURL=use-sso-logout.js.map