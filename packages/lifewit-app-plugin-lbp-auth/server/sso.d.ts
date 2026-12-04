import type { BetterAuthPlugin } from 'better-auth';
declare const CODE_TTL_MS = 60000;
export interface SsoIssuerOptions {
    role: 'issuer';
    /** Requires lbpAuth({ enforceBpmSession: true }) in the same auth instance. */
    enforceBpmSession?: boolean;
}
export interface SsoConsumerOptions {
    role: 'consumer';
    authorityUrl: string;
    appUrl: string;
    /** Preserve the identity namespace of an existing consumer during upgrade. */
    serviceId?: string;
}
export type SsoAuthOptions = SsoIssuerOptions | SsoConsumerOptions;
declare function codeIdentifier(serviceId: string, code: string): string;
declare function handleIdentifier(serviceId: string, handle: string): string;
declare function syntheticEmail(serviceId: string, subject: string): string;
export declare function ssoAuth(options: SsoAuthOptions): BetterAuthPlugin;
export { CODE_TTL_MS, codeIdentifier, handleIdentifier, syntheticEmail };
//# sourceMappingURL=sso.d.ts.map