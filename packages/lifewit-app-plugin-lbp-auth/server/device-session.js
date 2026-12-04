import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
const approvalKey = (id) => `lbp-device-approval:${id}`;
function invalidGrant() {
    return new APIError('BAD_REQUEST', {
        error: 'invalid_grant',
        error_description: 'Device approval is no longer valid. Start a new device sign-in.',
    });
}
export function deviceSessionHooks(validate) {
    return [
        {
            matcher: (context) => context.path === '/device/approve',
            handler: createAuthMiddleware(async (context) => {
                const code = context.body?.userCode;
                if (typeof code !== 'string' || !code || code.length > 256)
                    throw invalidGrant();
                const session = await getSessionFromCtx(context, { disableCookieCache: true });
                if (!session)
                    throw new APIError('UNAUTHORIZED', { error: 'unauthorized' });
                const { adapter } = context.context;
                const find = (value) => adapter.findOne({
                    model: 'deviceCode', where: [{ field: 'userCode', value }],
                });
                const normalized = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
                const device = await find(code) ?? (/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/.test(normalized) && normalized !== code
                    ? await find(normalized) : null);
                if (!device || device.status !== 'pending' || new Date(device.expiresAt) <= new Date())
                    throw invalidGrant();
                if (device.userId !== session.user.id)
                    throw new APIError('FORBIDDEN', { error: 'access_denied' });
                await validate(context, session.session);
                // The pending-to-approved transition and its session association must commit together.
                await adapter.transaction(async (transaction) => {
                    const approved = await transaction.incrementOne({
                        model: 'deviceCode',
                        where: [
                            { field: 'id', value: device.id },
                            { field: 'status', value: 'pending' },
                            { field: 'userId', value: session.user.id },
                        ],
                        increment: {},
                        set: { status: 'approved' },
                    });
                    if (!approved)
                        throw invalidGrant();
                    await transaction.create({
                        model: 'verification',
                        data: {
                            identifier: approvalKey(device.id), value: session.session.id,
                            expiresAt: device.expiresAt, createdAt: new Date(), updatedAt: new Date(),
                        },
                    });
                });
                return context.json({ success: true });
            }),
        },
        {
            matcher: (context) => context.path === '/device/token',
            handler: createAuthMiddleware(async (context) => {
                const { device_code: code, client_id: client } = context.body ?? {};
                if (typeof code !== 'string' || typeof client !== 'string')
                    return;
                const { adapter, internalAdapter } = context.context;
                const device = await adapter.findOne({
                    model: 'deviceCode',
                    where: [{ field: 'deviceCode', value: code }, { field: 'clientId', value: client }],
                });
                // Let Better Auth handle pending, denied, expired and mismatched client codes.
                if (device?.status !== 'approved' || new Date(device.expiresAt) <= new Date())
                    return;
                const approval = await adapter.findOne({
                    model: 'verification', where: [{ field: 'identifier', value: approvalKey(device.id) }],
                });
                if (!approval || new Date(approval.expiresAt) <= new Date())
                    throw invalidGrant();
                const row = await adapter.findOne({
                    model: 'session', where: [{ field: 'id', value: approval.value }],
                });
                if (!row?.lbpSessionBinding || row.userId !== device.userId)
                    throw invalidGrant();
                const parent = await internalAdapter.findSession(row.token);
                if (!parent || parent.session.expiresAt <= new Date())
                    throw invalidGrant();
                await validate(context, parent.session);
                return { context: { context: { lbpDeviceBinding: { userId: row.userId, binding: row.lbpSessionBinding } } } };
            }),
        },
    ];
}
export function inheritDeviceBinding(context, userId) {
    const pending = Reflect.get(context.context, 'lbpDeviceBinding');
    if (pending?.userId !== userId)
        throw invalidGrant();
    return pending.binding;
}
//# sourceMappingURL=device-session.js.map