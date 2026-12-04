declare module '@nocobase/app-client' {
    interface PublicAppConfig {
        sso: {
            enabled?: boolean;
        };
    }
}
export declare function useSsoLogout(): {
    available: boolean;
    isPending: boolean;
    submit: () => Promise<boolean>;
};
//# sourceMappingURL=use-sso-logout.d.ts.map