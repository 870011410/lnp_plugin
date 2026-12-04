import { useApiClient, } from '@nocobase/app-client';
import { useMemo } from 'react';
function withBpmToken(options) {
    const headers = new Headers(options.headers);
    const bpmToken = localStorage.getItem('bpmToken');
    if (bpmToken)
        headers.set('X-Bpm-Token', bpmToken);
    return { ...options, headers };
}
/** API client for LBP-backed routes. Every request carries the current bpmToken. */
export function useLbpApiClient() {
    const api = useApiClient();
    return useMemo(() => ({
        request: (options) => api.request(withBpmToken(options)),
        stream: (options) => api.stream(withBpmToken(options)),
        repository: api.repository.bind(api),
    }), [api]);
}
//# sourceMappingURL=use-lbp-api-client.js.map