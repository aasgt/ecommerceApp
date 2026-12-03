"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const mailer_1 = require("../lib/mailer");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const taxCountry = zod_1.z.object({ code: zod_1.z.string().trim().min(2).max(3).transform((value) => value.toUpperCase()), name: zod_1.z.string().trim().min(2).max(120), rate: zod_1.z.coerce.number().nonnegative().max(100) });
const chatAiFaq = zod_1.z.object({ question: zod_1.z.string().trim().min(3).max(300), response: zod_1.z.string().trim().min(3).max(2000), enabled: zod_1.z.boolean().default(true) });
const paymentGateway = zod_1.z.object({ id: zod_1.z.literal('paystack'), name: zod_1.z.literal('Paystack').optional(), enabled: zod_1.z.boolean().optional(), serviceFee: zod_1.z.coerce.number().nonnegative().max(100).default(0.2), publicKey: zod_1.z.string().trim().max(500).optional(), secretKey: zod_1.z.string().trim().max(500).optional() });
const settingsInput = zod_1.z.object({
    storeStatus: zod_1.z.boolean().optional(),
    lowStockAlerts: zod_1.z.boolean().optional(),
    lowStockThreshold: zod_1.z.coerce.number().int().nonnegative().max(100000).optional(),
    storeName: zod_1.z.string().trim().min(1).max(120).optional(),
    storeLogo: zod_1.z.string().trim().max(500).optional(),
    brandPrimaryColor: zod_1.z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    brandAccentColor: zod_1.z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    supportEmail: zod_1.z.union([zod_1.z.string().email(), zod_1.z.literal('')]).optional(),
    supportWhatsApp: zod_1.z.string().trim().max(40).optional(),
    smtpHost: zod_1.z.string().trim().max(255).optional(),
    smtpPort: zod_1.z.coerce.number().int().min(1).max(65535).optional(),
    smtpSecure: zod_1.z.boolean().optional(),
    smtpUser: zod_1.z.string().trim().max(320).optional(),
    smtpPassword: zod_1.z.string().max(500).optional(),
    smtpFrom: zod_1.z.string().trim().max(320).optional(),
    defaultCurrency: zod_1.z.string().length(3).toUpperCase().optional(),
    paymentProvider: zod_1.z.literal('paystack').optional(),
    paystackPublicKey: zod_1.z.string().trim().max(300).optional(),
    paystackSecretKey: zod_1.z.string().trim().max(300).optional(),
    paymentGateways: zod_1.z.array(paymentGateway).max(1).optional(),
    freeShippingThreshold: zod_1.z.coerce.number().nonnegative().optional(),
    defaultShippingRate: zod_1.z.coerce.number().nonnegative().optional(),
    taxEnabled: zod_1.z.boolean().optional(),
    taxRateGH: zod_1.z.coerce.number().nonnegative().max(100).optional(),
    taxRateUS: zod_1.z.coerce.number().nonnegative().max(100).optional(),
    taxRateGB: zod_1.z.coerce.number().nonnegative().max(100).optional(),
    taxCountries: zod_1.z.array(taxCountry).max(250).optional(),
    chatAiFaqs: zod_1.z.array(chatAiFaq).max(100).optional(),
});
const defaults = { storeStatus: true, lowStockAlerts: true, lowStockThreshold: 10, storeName: 'Ground', storeLogo: '', brandPrimaryColor: '#20211d', brandAccentColor: '#c7e86a', supportEmail: '', supportWhatsApp: '', smtpHost: '', smtpPort: 587, smtpSecure: false, smtpUser: '', smtpFrom: '', defaultCurrency: 'USD', paymentProvider: 'paystack', paystackPublicKey: '', paystackSecretKey: '', paymentGateways: [{ id: 'paystack', name: 'Paystack', enabled: true, serviceFee: 0.2, publicKey: '', secretKey: '' }], freeShippingThreshold: 0, defaultShippingRate: 12, taxEnabled: false, taxRateGH: 15, taxRateUS: 0, taxRateGB: 20, taxCountries: [{ code: 'GH', name: 'Ghana', rate: 15 }, { code: 'US', name: 'United States', rate: 0 }, { code: 'GB', name: 'United Kingdom', rate: 20 }], chatAiFaqs: [] };
router.get('/', auth_1.requireAuth, (0, permissions_1.requirePermission)('settings.update'), async (_request, response, next) => { try {
    const rows = await prisma_1.prisma.appSetting.findMany();
    const data = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const { smtpPassword, ...settings } = data;
    const storedGateways = Array.isArray(settings.paymentGateways) ? settings.paymentGateways : [];
    const paystack = storedGateways.find((gateway) => gateway && typeof gateway === 'object' && gateway.id === 'paystack');
    return response.json({ data: { ...defaults, ...settings, paymentProvider: 'paystack', paymentGateways: [{ ...defaults.paymentGateways[0], ...(paystack || {}), id: 'paystack', name: 'Paystack', enabled: true }], smtpPasswordConfigured: typeof smtpPassword === 'string' && smtpPassword.length > 0 } });
}
catch (error) {
    return next(error);
} });
router.get('/public', async (_request, response, next) => { try {
    const rows = await prisma_1.prisma.appSetting.findMany({ where: { key: { in: ['storeStatus', 'storeName', 'storeLogo', 'brandPrimaryColor', 'brandAccentColor', 'supportEmail', 'supportWhatsApp', 'defaultCurrency', 'paystackPublicKey', 'defaultShippingRate', 'freeShippingThreshold', 'taxEnabled', 'taxRateGH', 'taxRateUS', 'taxRateGB', 'taxCountries', 'paymentGateways'] } } });
    const data = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const storedGateways = Array.isArray(data.paymentGateways) ? data.paymentGateways : [];
    const paystack = storedGateways.find((gateway) => gateway && typeof gateway === 'object' && gateway.id === 'paystack');
    const gateways = [{ id: 'paystack', name: 'Paystack', serviceFee: Number(paystack?.serviceFee ?? 0.2) }];
    const appName = String(process.env.APP_NAME || data.storeName || defaults.storeName).trim() || defaults.storeName;
    return response.json({ data: { appName, storeStatus: data.storeStatus ?? defaults.storeStatus, storeName: data.storeName ?? defaults.storeName, storeLogo: data.storeLogo ?? defaults.storeLogo, brandPrimaryColor: data.brandPrimaryColor ?? defaults.brandPrimaryColor, brandAccentColor: data.brandAccentColor ?? defaults.brandAccentColor, supportEmail: data.supportEmail ?? defaults.supportEmail, supportWhatsApp: data.supportWhatsApp ?? defaults.supportWhatsApp, defaultCurrency: data.defaultCurrency ?? defaults.defaultCurrency, paymentProvider: 'paystack', paymentGateways: gateways, paystackPublicKey: data.paystackPublicKey ?? defaults.paystackPublicKey, defaultShippingRate: data.defaultShippingRate ?? defaults.defaultShippingRate, freeShippingThreshold: data.freeShippingThreshold ?? defaults.freeShippingThreshold, taxEnabled: data.taxEnabled ?? defaults.taxEnabled, taxRateGH: data.taxRateGH ?? defaults.taxRateGH, taxRateUS: data.taxRateUS ?? defaults.taxRateUS, taxRateGB: data.taxRateGB ?? defaults.taxRateGB, taxCountries: data.taxCountries ?? defaults.taxCountries } });
}
catch (error) {
    return next(error);
} });
router.post('/test-smtp', auth_1.requireAuth, (0, permissions_1.requirePermission)('settings.update'), async (request, response, next) => {
    try {
        const { recipient } = zod_1.z.object({ recipient: zod_1.z.string().email().max(320) }).parse(request.body);
        const sent = await (0, mailer_1.sendTestEmail)(recipient);
        if (!sent) {
            return response.status(400).json({ error: 'Configure and save the SMTP host, username, password, and sender address in Admin Settings before testing.' });
        }
        return response.json({ data: { accepted: true, recipient } });
    }
    catch (error) {
        if (error instanceof mailer_1.MailDeliveryError) {
            console.error('SMTP test email delivery failed', { code: error.code || undefined, responseCode: error.responseCode });
            return response.status(502).json({ error: (0, mailer_1.mailDeliveryErrorMessage)(error) });
        }
        return next(error);
    }
});
router.patch('/', auth_1.requireAuth, (0, permissions_1.requirePermission)('settings.update'), async (request, response, next) => { try {
    const input = settingsInput.parse(request.body);
    const storedGateways = input.paymentGateways?.filter((gateway) => gateway.id === 'paystack') || [];
    const paystack = storedGateways[0];
    const normalized = { ...input, paymentProvider: 'paystack', ...(input.paymentGateways ? { paymentGateways: [{ ...defaults.paymentGateways[0], ...(paystack || {}), id: 'paystack', name: 'Paystack', enabled: true }] } : {}) };
    await prisma_1.prisma.$transaction(Object.entries(normalized).map(([key, value]) => prisma_1.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } })));
    const { smtpPassword, ...safeInput } = normalized;
    return response.json({ data: { ...safeInput, ...(smtpPassword !== undefined ? { smtpPasswordConfigured: smtpPassword.length > 0 } : {}) } });
}
catch (error) {
    return next(error);
} });
exports.default = router;
