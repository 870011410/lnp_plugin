import type { BetterAuthPlugin } from 'better-auth';
export interface ServicePageEntry {
    id: string;
    titleKey: string;
    groupKey?: string;
    groupTitleKey?: string;
}
export interface ServiceResourceEntry {
    type: 'composite' | 'settings';
    id: string;
    title: string;
    sectionKey: string;
    actions: {
        name: string;
        title: string;
    }[];
}
export interface RegisterWithMainPlatformOptions {
    /** Base URL of the main platform, e.g. `http://platform.internal:13000/main`. */
    mainPlatformUrl: string;
    /** API key issued by the main platform for this sub-app. */
    apiKey: string;
    /** Stable identifier for this sub-app, kebab-case, e.g. `contract-mgmt`. */
    serviceId: string;
    /** Human-readable name shown in the permission editor, e.g. `合同管理`. */
    serviceTitle: string;
    /** Pages this sub-app exposes to permission management. */
    pages: ServicePageEntry[];
    /** Optional business resources this sub-app exposes. */
    resources?: ServiceResourceEntry[];
}
/**
 * Register this sub-app's pages and resources with the main platform's service registry.
 *
 * Call this from your provider's `boot()`. Registration failure is logged but does not
 * crash the sub-app — the platform may be unavailable during development or cold start.
 */
export declare function registerWithMainPlatform(options: RegisterWithMainPlatformOptions): Promise<void>;
export interface LbpAuthOptions {
    /** Gateway base URL, e.g. `http://10.1.0.151:8888`. The plugin appends `/lbp/v1/api/auth/...`. */
    apiBaseUrl: string;
    /** Bind and validate LBP sessions on protected requests. Off by default. */
    enforceBpmSession?: boolean;
    redis?: {
        host?: string;
        port?: number;
        password?: string;
        db?: number;
    };
}
/**
 * LBP SSO authentication as a Better Auth plugin.
 *
 * Adds LBP authentication endpoints:
 * - `POST /api/auth/sign-in/lbp` — password login (`{ userId, password }`)
 * - `POST /api/auth/sign-in/lbp-ding` — DingTalk code login (`{ code, loginMethod }`)
 * - `GET /api/auth/lbp-profile` — returns the current user's LBP userDetail (requires bpmToken header)
 * - `GET /api/auth/lbp-token` — returns the current user's latest Redis bpmToken
 *
 * Both login endpoints exchange credentials with the LBP gateway and return bpmToken to the client.
 * The client stores bpmToken in localStorage and passes it via `X-Bpm-Token` header for LBP API calls.
 */
export declare function lbpAuth({ apiBaseUrl, redis: redisConfig, enforceBpmSession }: LbpAuthOptions): BetterAuthPlugin;
//# sourceMappingURL=lbp.d.ts.map