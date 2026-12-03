"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const router = (0, express_1.Router)();
const defaultRates = { GH: 15, GHANA: 15, US: 0, GB: 20 };
router.post('/quote', async (request, response, next) => { try {
    const input = zod_1.z.object({ country: zod_1.z.string().min(2), subtotal: zod_1.z.coerce.number().nonnegative() }).parse(request.body);
    const country = input.country.toUpperCase();
    const settings = await prisma_1.prisma.appSetting.findMany({ where: { key: { in: ['taxCountries', `taxRate${country === 'GHANA' ? 'GH' : country}`] } } });
    const data = Object.fromEntries(settings.map((setting) => [setting.key, setting.value]));
    const countries = (Array.isArray(data.taxCountries) ? data.taxCountries : []);
    const configuredCountry = countries.find((entry) => String(entry.code || '').toUpperCase() === country);
    const configuredRate = Number(configuredCountry?.rate ?? data[`taxRate${country === 'GHANA' ? 'GH' : country}`]);
    const rate = Number.isFinite(configuredRate) ? configuredRate : (defaultRates[country] ?? 0);
    return response.json({ data: { country, rate: rate / 100, amount: Number((input.subtotal * rate / 100).toFixed(2)) } });
}
catch (error) {
    return next(error);
} });
exports.default = router;
