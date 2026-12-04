import { useAuthentication } from '@nocobase/app-plugin-authentication/client';
import { useClientApplication } from '@nocobase/app-client';
import { useState } from 'react';
/**
 * DingTalk sign-in against the lbp gateway (`POST /api/auth/sign-in/lbp-ding`).
 * The caller obtains the authorization code from DingTalk's SDK and passes it to `submit`.
 */
export function useLbpDingLogin() {
    const { client, refresh } = useAuthentication();
    const { config } = useClientApplication();
    const [isPending, setIsPending] = useState(false);
    const [error, setError] = useState(null);
    const available = config.public.has('lbp.available') &&
        config.public.get('lbp.available') === true;
    async function submit({ code, loginMethod = 'sns' }) {
        if (!available || isPending)
            return;
        setIsPending(true);
        setError(null);
        try {
            const result = await client.$fetch('/sign-in/lbp-ding', { method: 'POST', body: { code, loginMethod } });
            if (result.error) {
                setError(result.error.message ?? 'DingTalk sign-in failed.');
                return;
            }
            await refresh();
            return result;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'DingTalk sign-in failed.');
        }
        finally {
            setIsPending(false);
        }
    }
    return { available, isPending, error, submit };
}
//# sourceMappingURL=use-lbp-ding-login.js.map