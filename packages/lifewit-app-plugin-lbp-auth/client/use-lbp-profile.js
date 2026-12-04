import { useState, useEffect } from 'react';
import { resolveAppUrl } from '@nocobase/app-client';
/**
 * Fetches the current user's LBP profile from the gateway.
 * Returns null when the user is not signed in via LBP or bpmToken is not available.
 */
export function useLbpProfile() {
    const [profile, setProfile] = useState(null);
    const [isPending, setIsPending] = useState(true);
    const [error, setError] = useState(null);
    useEffect(() => {
        const storage = typeof window === 'undefined' ? undefined : window.localStorage;
        const bpmToken = storage?.getItem('bpmToken');
        if (!bpmToken) {
            setProfile(null);
            setIsPending(false);
            return;
        }
        void fetch(resolveAppUrl('/api/auth/lbp-profile'), {
            method: 'GET',
            headers: {
                'X-Bpm-Token': bpmToken,
            },
        })
            .then(async (res) => {
            if (!res.ok) {
                setError(new Error(String(res.status)));
                setProfile(null);
            }
            else {
                const body = (await res.json());
                setProfile(body ?? null);
            }
        })
            .catch((err) => {
            setError(err);
            setProfile(null);
        })
            .finally(() => {
            setIsPending(false);
        });
    }, []);
    return { profile, isPending, error };
}
//# sourceMappingURL=use-lbp-profile.js.map