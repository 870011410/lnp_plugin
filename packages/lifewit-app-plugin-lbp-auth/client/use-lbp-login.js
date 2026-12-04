import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useClientApplication } from '@nocobase/app-client';
import { useState } from 'react';
/**
 * Password sign-in against the lbp gateway (`POST /api/auth/sign-in/lbp`).
 * `submit` resolves once the session is refreshed on success.
 */
export function useLbpLogin() {
    const { client, refresh } = useAuthentication();
    const { config } = useClientApplication();
    const [isPending, setIsPending] = useState(false);
    const [error, setError] = useState(null);
    const available = config.public.has('lbp.available') &&
        config.public.get('lbp.available') === true;
    async function submit({ userId, password, }) {
        if (!available || isPending)
            return false;
        setIsPending(true);
        setError(null);
        try {
            const result = await client.$fetch('/sign-in/lbp', { method: 'POST', body: { userId, password } });
            if (result.error) {
                setError(result.error.message ?? 'Sign-in failed.');
                return false;
            }
            const bpmToken = result.bpmToken ?? result.data?.bpmToken;
            if (bpmToken)
                localStorage.setItem('bpmToken', bpmToken);
            await refresh();
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Sign-in failed.');
            return false;
        }
        finally {
            setIsPending(false);
        }
    }
    return { available, isPending, error, submit };
}
//# sourceMappingURL=use-lbp-login.js.map