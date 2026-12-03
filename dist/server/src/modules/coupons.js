"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redactSingleUseCoupon = redactSingleUseCoupon;
exports.isPublicCoupon = isPublicCoupon;
exports.publicCouponWhere = publicCouponWhere;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const createInput = zod_1.z.object({ code: zod_1.z.string().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/), type: zod_1.z.enum(['PERCENTAGE', 'FIXED_AMOUNT', 'FREE_SHIPPING']), value: zod_1.z.coerce.number().nonnegative(), minimumOrder: zod_1.z.coerce.number().nonnegative().optional(), maximumDiscount: zod_1.z.coerce.number().nonnegative().optional(), usageLimit: zod_1.z.coerce.number().int().positive().optional(), startsAt: zod_1.z.coerce.date().optional(), expiresAt: zod_1.z.coerce.date().optional(), active: zod_1.z.boolean().default(true), published: zod_1.z.boolean().default(false) });
const validateInput = zod_1.z.object({ code: zod_1.z.string().min(3), subtotal: zod_1.z.coerce.number().nonnegative(), shipping: zod_1.z.coerce.number().nonnegative().default(0) });
const endOfExpiryDay = (value) => { if (!value)
    return value; const expiry = new Date(value); expiry.setHours(23, 59, 59, 999); return expiry; };
function redactSingleUseCoupon(coupon) {
    return coupon.usageLimit === 1 ? { ...coupon, code: null } : coupon;
}
function isPublicCoupon(coupon) {
    return coupon.usageLimit !== 1 && (coupon.usageLimit === null || coupon.usedCount < coupon.usageLimit);
}
function publicCouponWhere(now, userId) {
    return {
        active: true,
        published: true,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] }],
        ...(userId ? { redemptions: { none: { userId } } } : {})
    };
}
router.post('/', auth_1.requireAuth, (0, auth_1.requireRole)('ADMIN'), (0, permissions_1.requirePermission)('coupons.manage'), async (request, response, next) => {
    try {
        const input = createInput.parse(request.body);
        if (input.type === 'PERCENTAGE' && input.value > 100)
            return response.status(400).json({ error: 'Percentage coupons cannot exceed 100' });
        const coupon = await prisma_1.prisma.coupon.create({ data: { ...input, published: input.usageLimit === 1 ? false : input.published, expiresAt: endOfExpiryDay(input.expiresAt), code: input.code.toUpperCase() } });
        return response.status(201).json({ data: coupon });
    }
    catch (error) {
        return next(error);
    }
});
router.get('/', auth_1.requireAuth, (0, permissions_1.requirePermission)('coupons.read'), async (_request, response, next) => { try {
    const coupons = await prisma_1.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
    return response.json({ data: coupons.map(redactSingleUseCoupon) });
}
catch (error) {
    return next(error);
} });
router.get('/public', auth_1.optionalAuth, async (request, response, next) => {
    try {
        const now = new Date();
        const coupons = await prisma_1.prisma.coupon.findMany({
            where: publicCouponWhere(now, request.user?.id),
            orderBy: [{ expiresAt: 'asc' }, { createdAt: 'desc' }],
            select: { code: true, type: true, value: true, minimumOrder: true, maximumDiscount: true, expiresAt: true, usageLimit: true, usedCount: true }
        });
        return response.json({ data: coupons.filter(isPublicCoupon).map(({ usageLimit: _usageLimit, usedCount: _usedCount, ...coupon }) => coupon) });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/:couponId', auth_1.requireAuth, (0, auth_1.requireRole)('ADMIN'), (0, permissions_1.requirePermission)('coupons.manage'), async (request, response, next) => {
    try {
        const couponId = request.params.couponId;
        if (typeof couponId !== 'string')
            return response.status(400).json({ error: 'Invalid coupon ID' });
        const input = createInput.partial().parse(request.body);
        if (input.type === 'PERCENTAGE' && input.value !== undefined && input.value > 100)
            return response.status(400).json({ error: 'Percentage coupons cannot exceed 100' });
        const existing = await prisma_1.prisma.coupon.findUnique({ where: { id: couponId } });
        if (!existing)
            return response.status(404).json({ error: 'Coupon not found' });
        if (input.usageLimit === 1 && existing.usageLimit !== 1)
            return response.status(409).json({ error: 'Create a new one-time coupon to reveal its code once.' });
        if (existing.usageLimit === 1 && (input.code !== undefined || (input.usageLimit !== undefined && input.usageLimit !== 1) || input.published === true)) {
            return response.status(409).json({ error: 'One-time coupon codes cannot be changed or published after creation.' });
        }
        const coupon = await prisma_1.prisma.coupon.update({ where: { id: couponId }, data: { ...input, ...(input.expiresAt ? { expiresAt: endOfExpiryDay(input.expiresAt) } : {}), ...(input.code ? { code: input.code.toUpperCase() } : {}) } });
        return response.json({ data: redactSingleUseCoupon(coupon) });
    }
    catch (error) {
        return next(error);
    }
});
router.delete('/:couponId', auth_1.requireAuth, (0, auth_1.requireRole)('ADMIN'), (0, permissions_1.requirePermission)('coupons.manage'), async (request, response, next) => { try {
    const couponId = request.params.couponId;
    if (typeof couponId !== 'string')
        return response.status(400).json({ error: 'Invalid coupon ID' });
    await prisma_1.prisma.coupon.update({ where: { id: couponId }, data: { active: false } });
    return response.status(204).send();
}
catch (error) {
    return next(error);
} });
router.post('/validate', auth_1.requireAuth, async (request, response, next) => {
    try {
        const input = validateInput.parse(request.body);
        const coupon = await prisma_1.prisma.coupon.findUnique({ where: { code: input.code.toUpperCase() } });
        const now = new Date();
        if (!coupon || !coupon.active || (coupon.startsAt && coupon.startsAt > now) || (coupon.expiresAt && coupon.expiresAt < now))
            return response.status(400).json({ error: 'Coupon is invalid or expired' });
        if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)
            return response.status(400).json({ error: 'Coupon usage limit reached' });
        if (coupon.minimumOrder !== null && input.subtotal < Number(coupon.minimumOrder))
            return response.status(400).json({ error: `Minimum order is ${coupon.minimumOrder}` });
        const usedByUser = await prisma_1.prisma.couponRedemption.findUnique({ where: { couponId_userId: { couponId: coupon.id, userId: request.user.id } } });
        if (usedByUser)
            return response.status(400).json({ error: 'Coupon already used by this customer' });
        let discount = 0;
        if (coupon.type === 'PERCENTAGE')
            discount = input.subtotal * Number(coupon.value) / 100;
        if (coupon.type === 'FIXED_AMOUNT')
            discount = Number(coupon.value);
        if (coupon.type === 'FREE_SHIPPING')
            discount = input.shipping;
        if (coupon.maximumDiscount !== null)
            discount = Math.min(discount, Number(coupon.maximumDiscount));
        discount = Math.min(discount, input.subtotal + (coupon.type === 'FREE_SHIPPING' ? input.shipping : 0));
        return response.json({ data: { code: coupon.code, type: coupon.type, discount: Number(discount.toFixed(2)), shipping: coupon.type === 'FREE_SHIPPING' ? 0 : input.shipping } });
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
