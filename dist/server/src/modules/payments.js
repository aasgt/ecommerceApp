"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentReturnPath = paymentReturnPath;
exports.paymentInitializationErrorMessage = paymentInitializationErrorMessage;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const adapters_1 = require("../payments/adapters");
const router = (0, express_1.Router)();
const providerInput = zod_1.z.object({ provider: zod_1.z.literal('paystack'), paymentId: zod_1.z.string().cuid(), email: zod_1.z.string().email().optional() });
const webhookInput = zod_1.z.object({ eventId: zod_1.z.string().min(1), reference: zod_1.z.string().min(1), status: zod_1.z.enum(['SUCCESS', 'FAILED', 'PROCESSING', 'CANCELLED', 'EXPIRED']) });
function paymentReturnPath(orderNumber, paymentStatus) {
    const search = paymentStatus ? `?paymentStatus=${encodeURIComponent(paymentStatus)}` : '';
    const tracking = orderNumber ? `#tracking/${encodeURIComponent(orderNumber)}` : '#tracking';
    return `/index.html${search}${tracking}`;
}
function paymentInitializationErrorMessage(error, provider, currency) {
    const message = error instanceof Error ? error.message : 'The payment provider could not start this transaction.';
    if (provider === 'paystack' && /Paystack request failed \(HTTP 403\): Currency not supported by merchant/i.test(message)) {
        return `Paystack does not support ${currency.toUpperCase()} for this merchant account. Enable ${currency.toUpperCase()} in the Paystack account, or change the store currency in Admin Settings to a currency the account supports. Prices are not converted automatically.`;
    }
    return message;
}
router.get('/paystack/callback', async (request, response, next) => {
    let orderNumber;
    try {
        const reference = typeof request.query.reference === 'string'
            ? request.query.reference
            : typeof request.query.trxref === 'string'
                ? request.query.trxref
                : '';
        if (!reference)
            return response.redirect(303, paymentReturnPath(undefined, 'reference_missing'));
        const payment = await prisma_1.prisma.payment.findUnique({ where: { reference }, include: { order: true } });
        if (!payment)
            return response.redirect(303, paymentReturnPath(undefined, 'not_found'));
        orderNumber = payment.order.orderNumber;
        const provider = adapters_1.providers.paystack;
        if (provider.configure) {
            const rows = await prisma_1.prisma.appSetting.findMany({ where: { key: { in: ['paystackSecretKey', 'paystackPublicKey', 'paymentGateways'] } } });
            const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
            const gateway = Array.isArray(settings.paymentGateways) ? settings.paymentGateways.find((entry) => entry && typeof entry === 'object' && entry.id === 'paystack') : undefined;
            provider.configure({ secretKey: gateway?.secretKey || String(settings.paystackSecretKey || ''), publicKey: gateway?.publicKey || String(settings.paystackPublicKey || '') });
        }
        let result;
        try {
            result = await provider.verify(reference);
        }
        catch (error) {
            console.error('Paystack callback verification failed:', error);
            return response.redirect(303, paymentReturnPath(orderNumber, 'verification_pending'));
        }
        const previousMetadata = typeof payment.metadata === 'object' && payment.metadata ? payment.metadata : {};
        await prisma_1.prisma.$transaction([
            prisma_1.prisma.payment.update({ where: { id: payment.id }, data: { status: result.status, providerTransactionId: result.providerReference, paidAt: result.status === 'SUCCESS' ? new Date() : payment.paidAt, metadata: { ...previousMetadata, ...(result.metadata || {}), verifiedAt: new Date().toISOString() } } }),
            prisma_1.prisma.order.update({ where: { id: payment.orderId }, data: { paymentStatus: result.status, status: result.status === 'SUCCESS' ? 'CONFIRMED' : ['FAILED', 'CANCELLED', 'EXPIRED'].includes(result.status) ? 'CANCELLED' : payment.order.status } })
        ]);
        return response.redirect(303, paymentReturnPath(orderNumber, result.status === 'SUCCESS' ? undefined : result.status.toLowerCase()));
    }
    catch (error) {
        console.error('Paystack callback processing failed:', error);
        if (response.headersSent)
            return next(error);
        return response.redirect(303, paymentReturnPath(orderNumber, 'verification_pending'));
    }
});
router.post('/initialize', auth_1.requireAuth, async (request, response, next) => {
    const parsedInput = providerInput.safeParse(request.body);
    if (!parsedInput.success)
        return response.status(400).json({ error: 'Invalid payment initialization request', message: parsedInput.error.issues.map((issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ') });
    let paymentCurrency = '';
    try {
        const input = parsedInput.data;
        let payment = await prisma_1.prisma.payment.findUnique({ where: { id: input.paymentId }, include: { order: { include: { user: { select: { email: true } } } } } });
        if (!payment || (request.user.role === 'CUSTOMER' && payment.order.userId !== request.user.id))
            return response.status(404).json({ error: 'Payment not found' });
        paymentCurrency = payment.currency;
        const reference = payment.status === 'SUCCESS' ? payment.reference : `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const provider = adapters_1.providers[input.provider];
        if (provider.configure) {
            const rows = await prisma_1.prisma.appSetting.findMany({ where: { key: { in: ['paystackSecretKey', 'paystackPublicKey', 'paymentGateways'] } } });
            const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
            const gateway = Array.isArray(settings.paymentGateways) ? settings.paymentGateways.find((entry) => entry && typeof entry === 'object' && entry.id === input.provider) : undefined;
            provider.configure({ secretKey: gateway?.secretKey || String(settings.paystackSecretKey || ''), publicKey: gateway?.publicKey || String(settings.paystackPublicKey || ''), clientId: gateway?.clientId, clientSecret: gateway?.clientSecret, merchantAccount: gateway?.merchantAccount, apiUrl: gateway?.apiUrl, callbackUrl: gateway?.callbackUrl, webhookSecret: gateway?.webhookSecret });
        }
        const metadata = payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata) ? payment.metadata : {};
        const email = String(input.email || payment.order.user.email || metadata.email || '').replace(/[^\x20-\x7E]/g, '').trim().toLowerCase();
        if (!zod_1.z.string().email().safeParse(email).success)
            return response.status(400).json({ error: 'A valid customer email is required to initialize this payment' });
        const result = await provider.initialize({ reference, amount: Number(payment.amount), currency: payment.currency, email, metadata });
        const providerMetadata = JSON.parse(JSON.stringify(result.metadata || {}));
        const updated = await prisma_1.prisma.$transaction(async (transaction) => {
            const savedPayment = await transaction.payment.update({ where: { id: payment.id }, data: { reference, provider: provider.name, providerTransactionId: result.providerReference, status: result.status, paidAt: null, metadata: providerMetadata } });
            await transaction.order.update({ where: { id: payment.orderId }, data: { status: 'PENDING', paymentStatus: result.status } });
            return savedPayment;
        });
        return response.json({ data: updated, provider: result });
    }
    catch (error) {
        console.error('Payment initialization failed:', error);
        return response.status(502).json({ error: 'Payment provider initialization failed', message: paymentInitializationErrorMessage(error, parsedInput.data.provider, paymentCurrency) });
    }
});
router.post('/:paymentId/verify', auth_1.requireAuth, async (request, response, next) => {
    try {
        const paymentId = request.params.paymentId;
        if (typeof paymentId !== 'string')
            return response.status(400).json({ error: 'Invalid payment ID' });
        const payment = await prisma_1.prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
        if (!payment || (request.user.role === 'CUSTOMER' && payment.order.userId !== request.user.id) || !adapters_1.providers[payment.provider])
            return response.status(404).json({ error: 'Payment not found' });
        const provider = adapters_1.providers[payment.provider];
        if (provider.configure) {
            const rows = await prisma_1.prisma.appSetting.findMany({ where: { key: { in: ['paystackSecretKey', 'paystackPublicKey', 'paymentGateways'] } } });
            const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
            const gateway = Array.isArray(settings.paymentGateways) ? settings.paymentGateways.find((entry) => entry && typeof entry === 'object' && entry.id === payment.provider) : undefined;
            provider.configure({ secretKey: gateway?.secretKey || String(settings.paystackSecretKey || ''), publicKey: gateway?.publicKey || String(settings.paystackPublicKey || ''), clientId: gateway?.clientId, clientSecret: gateway?.clientSecret, merchantAccount: gateway?.merchantAccount, apiUrl: gateway?.apiUrl, callbackUrl: gateway?.callbackUrl, webhookSecret: gateway?.webhookSecret });
        }
        const result = await provider.verify(payment.reference);
        const previousMetadata = typeof payment.metadata === 'object' && payment.metadata ? payment.metadata : {};
        const updated = await prisma_1.prisma.$transaction([prisma_1.prisma.payment.update({ where: { id: payment.id }, data: { status: result.status, providerTransactionId: result.providerReference, paidAt: result.status === 'SUCCESS' ? new Date() : payment.paidAt, metadata: { ...previousMetadata, ...(result.metadata || {}), verifiedAt: new Date().toISOString() } } }), prisma_1.prisma.order.update({ where: { id: payment.orderId }, data: { paymentStatus: result.status, status: result.status === 'SUCCESS' ? 'CONFIRMED' : ['FAILED', 'CANCELLED', 'EXPIRED'].includes(result.status) ? 'CANCELLED' : payment.order.status } })]);
        return response.json({ data: updated[0], provider: result });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/:provider/webhook', async (request, response, next) => {
    try {
        const providerName = request.params.provider;
        if (typeof providerName !== 'string' || !adapters_1.providers[providerName])
            return response.status(404).json({ error: 'Payment provider not supported' });
        const rawBody = request.rawBody?.toString('utf8') || JSON.stringify(request.body);
        const signature = request.header('x-paystack-signature') || request.header('x-webhook-signature') || request.header('x-signature');
        if (!adapters_1.providers[providerName].verifyWebhookSignature(rawBody, signature))
            return response.status(401).json({ error: 'Invalid webhook signature' });
        const input = webhookInput.parse(request.body);
        const existing = await prisma_1.prisma.paymentWebhook.findUnique({ where: { provider_eventId: { provider: providerName, eventId: input.eventId } } });
        if (existing)
            return response.json({ received: true, duplicate: true });
        const payment = await prisma_1.prisma.payment.findUnique({ where: { reference: input.reference } });
        if (!payment)
            return response.status(404).json({ error: 'Payment not found' });
        await prisma_1.prisma.$transaction([prisma_1.prisma.paymentWebhook.create({ data: { provider: providerName, eventId: input.eventId, payload: input } }), prisma_1.prisma.payment.update({ where: { id: payment.id }, data: { status: input.status, paidAt: input.status === 'SUCCESS' ? new Date() : undefined } }), prisma_1.prisma.order.update({ where: { id: payment.orderId }, data: { paymentStatus: input.status, ...(input.status === 'SUCCESS' ? { status: 'CONFIRMED' } : ['FAILED', 'CANCELLED', 'EXPIRED'].includes(input.status) ? { status: 'CANCELLED' } : {}) } })]);
        return response.json({ received: true });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/:paymentId/refund', auth_1.requireAuth, (0, permissions_1.requirePermission)('orders.refund'), async (request, response, next) => {
    try {
        const paymentId = request.params.paymentId;
        if (typeof paymentId !== 'string')
            return response.status(400).json({ error: 'Invalid payment ID' });
        const payment = await prisma_1.prisma.payment.findUnique({ where: { id: paymentId } });
        if (!payment || !adapters_1.providers[payment.provider])
            return response.status(404).json({ error: 'Refundable payment not found' });
        const result = await adapters_1.providers[payment.provider].refund(payment.reference, request.body.amount);
        const updated = await prisma_1.prisma.payment.update({ where: { id: payment.id }, data: { status: result.status, metadata: result.metadata } });
        return response.json({ data: updated });
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
