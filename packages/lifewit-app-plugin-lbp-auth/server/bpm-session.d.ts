import type { GenericEndpointContext } from 'better-auth';
import { APIError } from 'better-auth/api';
import { z } from 'zod';
export declare const BPM_SESSION_INVALID = "LBP_BPM_SESSION_INVALID";
declare const localBinding: z.ZodLiteral<"local">;
declare const lbpBinding: z.ZodObject<{
    userId: z.ZodString;
    token: z.ZodString;
}, z.core.$strip>;
export type BpmSessionBinding = z.infer<typeof localBinding> | z.infer<typeof lbpBinding>;
type Context = GenericEndpointContext['context'];
type Session = {
    id: string;
    token: string;
    expiresAt: Date;
};
export type BpmValidation = (context: GenericEndpointContext, session: Session) => Promise<{
    source: 'local';
} | {
    source: 'lbp';
    token: string;
    detail?: unknown;
}>;
export type ReadRedisToken = (userId: string) => Promise<string | null>;
export declare function bpmUnavailable(): APIError;
export declare function requestUserDetail(apiBaseUrl: string, token: string): Promise<Response>;
export declare function checkBpmToken(apiBaseUrl: string, readRedis: ReadRedisToken, userId: string, token: string): Promise<{
    status: 'valid';
    detail?: unknown;
} | {
    status: 'invalid' | 'unavailable';
}>;
export declare function encryptBinding(context: Context, binding: Exclude<BpmSessionBinding, 'local'>): Promise<string>;
export declare function revokeBpmSession(context: GenericEndpointContext, session: Session): Promise<never>;
export declare function createBpmValidation(apiBaseUrl: string, readRedis: ReadRedisToken): BpmValidation;
export declare function issuerBpmValidation(context: GenericEndpointContext): BpmValidation;
export {};
//# sourceMappingURL=bpm-session.d.ts.map