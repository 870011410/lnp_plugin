/** Exchange a main-application SSO code and refresh the local session. */
export declare function useSsoLogin(): {
    error: string | null;
    isPending: boolean;
    start: (next?: string) => Promise<boolean>;
    submit: (code: string) => Promise<boolean>;
    complete: () => Promise<boolean>;
};
//# sourceMappingURL=use-sso-login.d.ts.map