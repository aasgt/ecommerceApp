"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const requestInput = zod_1.z.object({ orderId: zod_1.z.string().cuid(), orderItemId: zod_1.z.string().cuid().optional(), quantity: zod_1.z.coerce.number().int().positive().optional(), amount: zod_1.z.coerce.number().positive(), reason: zod_1.z.string().min(5).max(500), notes: zod_1.z.string().max(1000).optional() });
const statusInput = zod_1.z.object({ status: zod_1.z.enum(['APPROVED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REJECTED']), notes: zod_1.z.string().max(1000).optional() });
router.get('/', auth_1.requireAuth, async (request, response, next) => { try {
    const refunds = await prisma_1.prisma.refund.findMany({ where: request.user.role === 'CUSTOMER' ? { userId: request.user.id } : {}, include: { order: { select: { orderNumber: true, total: true } }, orderItem: { select: { name: true, sku: true, quantity: true, unitPrice: true } }, user: { select: { firstName: true, lastName: true, email: true } }, payment: { select: { reference: true, provider: true, status: true } } }, orderBy: { createdAt: 'desc' } });
    return response.json({ data: refunds });
}
catch (error) {
    return next(error);
} });
router.post('/', auth_1.requireAuth, async (request, response, next) => {
    try {
        const input = requestInput.parse(request.body);
        const order = await prisma_1.prisma.order.findFirst({ where: { id: input.orderId, userId: request.user.id, status: { in: ['DELIVERED', 'RETURNED'] } }, include: { items: true, payments: { where: { status: 'SUCCESS' }, orderBy: { paidAt: 'desc' }, take: 1 } } });
        if (!order || !order.payments[0])
            return response.status(400).json({ error: 'Only delivered orders with a successful payment can be refunded' });
        if (input.amount > Number(order.total))
            return response.status(400).json({ error: 'Refund cannot exceed the order total' });
        const orderItem = input.orderItemId ? order.items.find((item) => item.id === input.orderItemId) : undefined;
        if (input.orderItemId && !orderItem)
            return response.status(400).json({ error: 'Selected item does not belong to this order' });
        if (input.quantity && orderItem && input.quantity > orderItem.quantity)
            return response.status(400).json({ error: 'Return quantity cannot exceed the purchased quantity' });
        const refund = await prisma_1.prisma.refund.create({ data: { orderId: order.id, orderItemId: orderItem?.id, quantity: input.quantity || (orderItem ? orderItem.quantity : undefined), paymentId: order.payments[0].id, userId: request.user.id, amount: input.amount, reason: input.reason, notes: input.notes } });
        await prisma_1.prisma.order.update({ where: { id: order.id }, data: { status: 'RETURN_REQUESTED' } });
        return response.status(201).json({ data: refund });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/:refundId/status', auth_1.requireAuth, (0, permissions_1.requirePermission)('orders.refund'), async (request, response, next) => { try {
    const refundId = request.params.refundId;
    if (typeof refundId !== 'string')
        return response.status(400).json({ error: 'Invalid refund ID' });
    const input = statusInput.parse(request.body);
    const refund = await prisma_1.prisma.refund.update({ where: { id: refundId }, data: { status: input.status, notes: input.notes } });
    if (input.status === 'COMPLETED')
        await prisma_1.prisma.$transaction([prisma_1.prisma.payment.update({ where: { id: refund.paymentId }, data: refund.orderItemId ? { status: 'PARTIALLY_REFUNDED' } : { status: 'REFUNDED' } }), prisma_1.prisma.order.update({ where: { id: refund.orderId }, data: refund.orderItemId ? { status: 'RETURNED', paymentStatus: 'PARTIALLY_REFUNDED' } : { status: 'REFUNDED', paymentStatus: 'REFUNDED' } })]);
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'REFUND_STATUS_UPDATED', entity: 'Refund', entityId: refund.id, metadata: { status: input.status, orderItemId: refund.orderItemId } } });
    return response.json({ data: refund });
}
catch (error) {
    return next(error);
} });
exports.default = router;
