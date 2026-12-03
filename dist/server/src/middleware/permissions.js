"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rolePermissions = exports.allPermissions = void 0;
exports.roleHasPermission = roleHasPermission;
exports.requirePermission = requirePermission;
const prisma_1 = require("../lib/prisma");
exports.allPermissions = [
    'products.read', 'products.create', 'products.update', 'products.delete',
    'orders.read', 'orders.update', 'orders.cancel', 'orders.refund',
    'inventory.read', 'inventory.update', 'coupons.read', 'coupons.manage', 'reports.read',
    'settings.update', 'users.read', 'users.manage', 'reviews.moderate',
    'finance.ledger', 'finance.payouts', 'finance.tax_reports', 'payments.credentials',
    'security.manage', 'database.manage', 'staff.roles', 'customer.pii',
    'customer.pii_export', 'shipping.update', 'shipping.packing_slips'
];
exports.rolePermissions = {
    CUSTOMER: new Set(['products.read', 'orders.read', 'orders.cancel']),
    ADMIN: new Set(exports.allPermissions),
    SUPER_ADMIN: new Set(exports.allPermissions),
    STAFF: new Set(['products.read', 'orders.read', 'orders.update', 'orders.cancel', 'inventory.read', 'coupons.read', 'reports.read', 'reviews.moderate', 'users.read']),
    FINANCE_MANAGER: new Set(['orders.read', 'orders.refund', 'finance.ledger', 'finance.payouts', 'finance.tax_reports', 'coupons.read', 'reports.read']),
    OPERATIONS_MANAGER: new Set(['products.read', 'products.create', 'products.update', 'products.delete', 'inventory.read', 'inventory.update', 'orders.read', 'orders.update', 'shipping.update', 'coupons.read', 'reports.read']),
    SUPPORT_AGENT: new Set(['orders.read', 'orders.cancel', 'orders.refund', 'shipping.update', 'coupons.read', 'users.read']),
    WAREHOUSE_STAFF: new Set(['orders.read', 'shipping.update', 'shipping.packing_slips', 'inventory.read', 'coupons.read'])
};
function roleHasPermission(role, permission) {
    return exports.rolePermissions[role]?.has(permission) || false;
}
function requirePermission(permission) {
    return async (request, response, next) => {
        if (!request.user)
            return response.status(403).json({ error: `Missing permission: ${permission}` });
        const staffForbiddenPermissions = ['products.create', 'products.update', 'products.delete', 'inventory.update'];
        if (request.user.role === 'STAFF' && staffForbiddenPermissions.includes(permission))
            return response.status(403).json({ error: 'Staff accounts cannot modify products or inventory', code: 'STAFF_CATALOG_WRITE_FORBIDDEN' });
        const staffReadPermissions = ['products.read', 'orders.read', 'inventory.read', 'coupons.read', 'users.read', 'reports.read'];
        if (request.user.role === 'STAFF' && !staffReadPermissions.includes(permission)) {
            const kyc = await prisma_1.prisma.kycApplication.findUnique({ where: { userId: request.user.id }, select: { status: true } });
            if (kyc?.status !== 'APPROVED')
                return response.status(403).json({ error: 'KYC approval is required before staff can perform this activity', code: 'STAFF_KYC_REQUIRED', kycStatus: kyc?.status || 'NOT_SUBMITTED' });
        }
        const override = await prisma_1.prisma.userPermission.findUnique({ where: { userId_permission: { userId: request.user.id, permission } } });
        const allowed = override ? override.granted : roleHasPermission(request.user.role, permission);
        if (!allowed)
            return response.status(403).json({ error: `Missing permission: ${permission}` });
        next();
    };
}
