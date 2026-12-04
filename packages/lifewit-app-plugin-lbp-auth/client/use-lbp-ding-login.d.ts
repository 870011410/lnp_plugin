declare module '@nocobase/app-client' {
    interface PublicAppConfig {
        lbp: {
            available?: boolean;
        };
    }
}
/**
 * DingTalk sign-in against the lbp gateway (`POST /api/auth/sign-in/lbp-ding`).
 * The caller obtains the authorization code from DingTalk's SDK and passes it to `submit`.
 */
export declare function useLbpDingLogin(): {
    available: boolean;
    isPending: boolean;
    error: string | null;
    submit: ({ code, loginMethod }: {
        code: string;
        loginMethod?: string;
    }) => Promise<{
        bpmToken?: string;
    } | undefined>;
};
//# sourceMappingURL=use-lbp-ding-login.d.ts.map