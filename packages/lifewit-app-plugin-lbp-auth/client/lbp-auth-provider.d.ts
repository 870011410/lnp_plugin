import { type PropsWithChildren, type ReactElement } from 'react';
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
export declare function LbpAuthProvider({ children, enforceBpmSession, }: PropsWithChildren<{
    enforceBpmSession?: boolean;
}>): ReactElement;
//# sourceMappingURL=lbp-auth-provider.d.ts.map