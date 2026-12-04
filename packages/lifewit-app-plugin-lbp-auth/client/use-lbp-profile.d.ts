export interface LbpProfileData {
    userId?: string;
    userName?: string;
    email?: string;
    dingId?: string;
    imageUrl?: string;
    [key: string]: unknown;
}
export interface LbpProfile {
    data?: LbpProfileData | null;
}
/**
 * Fetches the current user's LBP profile from the gateway.
 * Returns null when the user is not signed in via LBP or bpmToken is not available.
 */
export declare function useLbpProfile(): {
    profile: LbpProfile | null;
    isPending: boolean;
    error: Error | null;
};
//# sourceMappingURL=use-lbp-profile.d.ts.map