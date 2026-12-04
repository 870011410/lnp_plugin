declare module '@nocobase/app-client' {
    interface PublicAppConfig {
        lbp: {
            available?: boolean;
        };
    }
}
/**
 * Password sign-in against the lbp gateway (`POST /api/auth/sign-in/lbp`).
 * `submit` resolves once the session is refreshed on success.
 */
export declare function useLbpLogin(): {
    available: boolean;
    isPending: boolean;
    error: string | null;
    submit: ({ userId, password, }: {
        userId: string;
        password: string;
    }) => Promise<boolean>;
};
//# sourceMappingURL=use-lbp-login.d.ts.map