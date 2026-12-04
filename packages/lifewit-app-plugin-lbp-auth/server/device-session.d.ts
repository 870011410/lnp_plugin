import type { GenericEndpointContext } from 'better-auth';
import type { BpmValidation } from './bpm-session.js';
export declare function deviceSessionHooks(validate: BpmValidation): ({
    matcher: (context: {
        path?: string;
    }) => boolean;
    handler: import("better-auth").Middleware<import("better-auth").MiddlewareOptions, (inputContext: import("better-auth").MiddlewareInputContext<import("better-auth").MiddlewareOptions>) => Promise<{
        success: boolean;
    }>>;
} | {
    matcher: (context: {
        path?: string;
    }) => boolean;
    handler: import("better-auth").Middleware<import("better-auth").MiddlewareOptions, (inputContext: import("better-auth").MiddlewareInputContext<import("better-auth").MiddlewareOptions>) => Promise<{
        context: {
            context: {
                lbpDeviceBinding: {
                    userId: string;
                    binding: string;
                };
            };
        };
    } | undefined>>;
})[];
export declare function inheritDeviceBinding(context: GenericEndpointContext, userId: string): string;
//# sourceMappingURL=device-session.d.ts.map