"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const shipping_price_1 = require("../lib/shipping-price");
const router = (0, express_1.Router)();
const quoteInput = zod_1.z.object({ country: zod_1.z.string().min(2).max(80), weightKg: zod_1.z.coerce.number().nonnegative().default(0) });
router.get('/methods', async (_request, response, next) => { try {
    return response.json({ data: await prisma_1.prisma.shippingMethod.findMany({ where: { active: true, zone: { active: true } }, include: { zone: true }, orderBy: { flatRate: 'asc' } }) });
}
catch (error) {
    return next(error);
} });
router.post('/quote', async (request, response, next) => {
    try {
        const input = quoteInput.parse(request.body);
        const zones = await prisma_1.prisma.shippingZone.findMany({ where: { active: true }, include: { methods: { where: { active: true }, orderBy: { flatRate: 'asc' } } } });
        const country = input.country.toUpperCase();
        const zone = zones.find((candidate) => Array.isArray(candidate.countries) && candidate.countries.some((value) => String(value).toUpperCase() === country));
        if (!zone)
            return response.status(404).json({ error: 'No shipping methods available for this destination' });
        return response.json({ data: zone.methods.map((method) => ({ id: method.id, name: method.name, description: method.description, price: (0, shipping_price_1.calculateShippingPrice)(method.rateType, Number(method.flatRate), Number(method.perKgRate), input.weightKg), estimatedDays: { min: method.minDays, max: method.maxDays } })) });
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
