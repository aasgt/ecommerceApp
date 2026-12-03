"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const http_error_1 = require("../lib/http-error");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const requestInput = zod_1.z.object({
    country: zod_1.z.string().trim().min(2).max(80),
    requestedMethod: zod_1.z.string().trim().min(2).max(100),
    weightKg: zod_1.z.coerce.number().nonnegative().max(5000),
    note: zod_1.z.string().trim().max(500).optional()
});
const decisionInput = zod_1.z.object({
    status: zod_1.z.enum(['APPROVED', 'DECLINED']),
    shippingMethodId: zod_1.z.string().min(1).optional(),
    responseNote: zod_1.z.string().trim().max(1000).optional()
}).superRefine((input, context) => {
    if (input.status === 'APPROVED' && !input.shippingMethodId) {
        context.addIssue({ code: 'custom', path: ['shippingMethodId'], message: 'Choose the final delivery method.' });
    }
    if (input.status === 'DECLINED' && !input.responseNote) {
        context.addIssue({ code: 'custom', path: ['responseNote'], message: 'Provide a reason for declining this request.' });
    }
});
router.post('/', auth_1.requireAuth, async (request, response, next) => {
    try {
        if (request.user.role !== 'CUSTOMER')
            return response.status(403).json({ error: 'Only customers can request a delivery method.' });
        const input = requestInput.parse(request.body);
        const pending = await prisma_1.prisma.deliveryNegotiation.findFirst({ where: { userId: request.user.id, status: 'PENDING' } });
        if (pending)
            return response.status(409).json({ error: 'You already have a delivery method request awaiting review.' });
        const negotiation = await prisma_1.prisma.deliveryNegotiation.create({
            data: { userId: request.user.id, country: input.country.toUpperCase(), requestedMethod: input.requestedMethod, weightKg: input.weightKg, note: input.note || null }
        });
        return response.status(201).json({ data: negotiation });
    }
    catch (error) {
        return next(error);
    }
});
router.get('/mine', auth_1.requireAuth, async (request, response, next) => {
    try {
        const data = await prisma_1.prisma.deliveryNegotiation.findMany({
            where: { userId: request.user.id },
            include: { approvedShippingMethod: { select: { id: true, name: true } } },
            orderBy: { createdAt: 'desc' },
            take: 20
        });
        return response.json({ data });
    }
    catch (error) {
        return next(error);
    }
});
router.get('/admin', auth_1.requireAuth, (0, permissions_1.requirePermission)('shipping.update'), async (_request, response, next) => {
    try {
        const [requests, methods] = await Promise.all([
            prisma_1.prisma.deliveryNegotiation.findMany({
                include: {
                    user: { select: { firstName: true, lastName: true, email: true } },
                    approvedShippingMethod: { select: { id: true, name: true } },
                    order: { select: { orderNumber: true } }
                },
                orderBy: { createdAt: 'desc' },
                take: 100
            }),
            prisma_1.prisma.shippingMethod.findMany({ where: { active: true, zone: { active: true } }, include: { zone: true } })
        ]);
        const data = requests.map((negotiation) => ({
            ...negotiation,
            availableMethods: methods
                .filter((method) => Array.isArray(method.zone.countries) && method.zone.countries.some((country) => String(country).toUpperCase() === negotiation.country))
                .map((method) => ({
                id: method.id,
                name: method.name,
                estimatedDays: { min: method.minDays, max: method.maxDays }
            }))
        }));
        return response.json({ data });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/:id', auth_1.requireAuth, (0, permissions_1.requirePermission)('shipping.update'), async (request, response, next) => {
    try {
        const id = request.params.id;
        if (typeof id !== 'string')
            return response.status(400).json({ error: 'Invalid delivery method request ID' });
        const input = decisionInput.parse(request.body);
        const updated = await prisma_1.prisma.$transaction(async (transaction) => {
            const negotiation = await transaction.deliveryNegotiation.findUnique({ where: { id } });
            if (!negotiation)
                throw new http_error_1.HttpError(404, 'Delivery method request not found');
            if (negotiation.status !== 'PENDING')
                throw new http_error_1.HttpError(409, 'This delivery method request has already been reviewed');
            let approvedShippingMethodId = null;
            let methodName = '';
            if (input.status === 'APPROVED') {
                const method = await transaction.shippingMethod.findFirst({
                    where: { id: input.shippingMethodId, active: true, zone: { active: true } },
                    include: { zone: true }
                });
                const countryMatches = Array.isArray(method?.zone.countries) && method.zone.countries.some((country) => String(country).toUpperCase() === negotiation.country);
                if (!method || !countryMatches)
                    throw new http_error_1.HttpError(400, 'Choose an active delivery method that serves this destination');
                approvedShippingMethodId = method.id;
                methodName = method.name;
            }
            const result = await transaction.deliveryNegotiation.update({
                where: { id },
                data: { status: input.status, approvedShippingMethodId, responseNote: input.responseNote || null },
                include: { approvedShippingMethod: { select: { id: true, name: true } } }
            });
            await transaction.notification.create({
                data: {
                    userId: negotiation.userId,
                    type: 'DELIVERY_NEGOTIATION',
                    title: input.status === 'APPROVED' ? 'Delivery method approved' : 'Delivery method request declined',
                    body: input.status === 'APPROVED'
                        ? `Your request was approved. ${methodName} is available at checkout. The courier team will agree and collect the delivery fee separately; it is not included in your checkout payment.`
                        : input.responseNote,
                    metadata: { deliveryNegotiationId: id }
                }
            });
            return result;
        });
        return response.json({ data: updated });
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
