"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
router.get('/', async (request, response, next) => {
    try {
        const items = await prisma_1.prisma.wishlistItem.findMany({ where: { userId: request.user.id }, include: { product: { include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 }, inventory: true } } }, orderBy: { id: 'desc' } });
        return response.json({ data: items });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/:productId', async (request, response, next) => {
    try {
        const productId = zod_1.z.string().cuid().parse(request.params.productId);
        const product = await prisma_1.prisma.product.findFirst({ where: { id: productId, deletedAt: null } });
        if (!product)
            return response.status(404).json({ error: 'Product not found' });
        const item = await prisma_1.prisma.wishlistItem.upsert({ where: { userId_productId: { userId: request.user.id, productId } }, create: { userId: request.user.id, productId }, update: {} });
        return response.status(201).json({ data: item });
    }
    catch (error) {
        return next(error);
    }
});
router.delete('/:productId', async (request, response, next) => {
    try {
        const productId = zod_1.z.string().cuid().parse(request.params.productId);
        await prisma_1.prisma.wishlistItem.deleteMany({ where: { userId: request.user.id, productId } });
        return response.status(204).send();
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
