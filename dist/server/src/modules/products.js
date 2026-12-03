"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const productInput = zod_1.z.object({ name: zod_1.z.string().min(1).max(160), slug: zod_1.z.string().regex(/^[a-z0-9-]+$/), sku: zod_1.z.string().min(2).max(80), description: zod_1.z.string().max(10000).optional(), shortDescription: zod_1.z.string().max(500).optional(), usage: zod_1.z.string().max(10000).optional(), features: zod_1.z.string().max(10000).optional(), price: zod_1.z.coerce.number().nonnegative(), compareAtPrice: zod_1.z.coerce.number().nonnegative().optional(), categoryId: zod_1.z.string().cuid().optional(), brandId: zod_1.z.string().cuid().optional(), status: zod_1.z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED', 'OUT_OF_STOCK']).default('DRAFT'), featured: zod_1.z.boolean().default(false), images: zod_1.z.array(zod_1.z.object({ url: zod_1.z.string().url(), altText: zod_1.z.string().max(160).optional() })).max(12).default([]), stock: zod_1.z.coerce.number().int().nonnegative().default(0) });
const variantInput = zod_1.z.object({ sku: zod_1.z.string().min(2).max(80), name: zod_1.z.string().min(1).max(120), price: zod_1.z.coerce.number().nonnegative().optional(), inventory: zod_1.z.coerce.number().int().nonnegative().default(0), active: zod_1.z.boolean().default(true) });
router.get('/', async (request, response, next) => {
    try {
        const query = zod_1.z.object({ search: zod_1.z.string().optional(), categoryId: zod_1.z.string().cuid().optional(), status: zod_1.z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED', 'OUT_OF_STOCK', 'ALL']).optional(), take: zod_1.z.coerce.number().int().min(1).max(100).default(24), skip: zod_1.z.coerce.number().int().min(0).default(0) }).parse(request.query);
        const products = await prisma_1.prisma.product.findMany({ where: { deletedAt: null, ...(query.status !== 'ALL' ? { status: query.status || 'ACTIVE' } : {}), ...(query.categoryId ? { categoryId: query.categoryId } : {}), ...(query.search ? { OR: [{ name: { contains: query.search } }, { sku: { contains: query.search } }] } : {}) }, include: { images: { orderBy: { sortOrder: 'asc' } }, inventory: true, category: true }, orderBy: { createdAt: 'desc' }, take: query.take, skip: query.skip });
        return response.json({ data: products });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/:productId/view', async (request, response, next) => {
    try {
        const productId = request.params.productId;
        if (typeof productId !== 'string')
            return response.status(400).json({ error: 'Invalid product ID' });
        const product = await prisma_1.prisma.product.updateMany({ where: { id: productId, status: 'ACTIVE', visibility: true, deletedAt: null }, data: { viewCount: { increment: 1 } } });
        if (!product.count)
            return response.status(404).json({ error: 'Product not found' });
        return response.status(204).send();
    }
    catch (error) {
        return next(error);
    }
});
router.post('/', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.create'), async (request, response, next) => {
    try {
        const input = productInput.parse(request.body);
        const product = await prisma_1.prisma.product.create({ data: { name: input.name, slug: input.slug, sku: input.sku, description: input.description, shortDescription: input.shortDescription, usage: input.usage, features: input.features, price: input.price, compareAtPrice: input.compareAtPrice, status: input.status, featured: input.featured, categoryId: input.categoryId, brandId: input.brandId, images: { create: input.images.map((image, sortOrder) => ({ ...image, sortOrder })) }, inventory: { create: { available: input.stock, movements: { create: { type: 'RESTOCK', quantity: input.stock, reason: 'Initial stock' } } } } }, include: { images: true, inventory: true } });
        await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'PRODUCT_CREATED', entity: 'Product', entityId: product.id, metadata: { name: product.name, sku: product.sku } } });
        return response.status(201).json({ data: product });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/:productId', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.update'), async (request, response, next) => {
    try {
        const productId = request.params.productId;
        if (typeof productId !== 'string')
            return response.status(400).json({ error: 'Invalid product ID' });
        const hasExplicitStatus = Object.prototype.hasOwnProperty.call(request.body || {}, 'status');
        const input = productInput.partial().parse(request.body);
        const existing = await prisma_1.prisma.product.findUnique({ where: { id: productId }, select: { status: true } });
        if (!existing)
            return response.status(404).json({ error: 'Product not found' });
        const { images, stock, ...productData } = input;
        if (!hasExplicitStatus)
            productData.status = existing.status;
        const product = await prisma_1.prisma.$transaction(async (transaction) => {
            if (images?.length) {
                await transaction.productImage.deleteMany({ where: { productId } });
                await transaction.productImage.createMany({ data: images.map((image, sortOrder) => ({ ...image, productId, sortOrder })) });
            }
            if (stock !== undefined) {
                const inventory = await transaction.inventory.findUnique({ where: { productId } });
                if (inventory) {
                    const difference = stock - inventory.available;
                    await transaction.inventory.update({ where: { productId }, data: { available: stock } });
                    if (difference !== 0)
                        await transaction.inventoryMovement.create({ data: { inventoryId: inventory.id, type: 'ADJUSTMENT', quantity: difference, reason: 'Product update' } });
                }
            }
            return transaction.product.update({ where: { id: productId }, data: productData, include: { images: { orderBy: { sortOrder: 'asc' } }, inventory: true, variants: true } });
        });
        await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'PRODUCT_UPDATED', entity: 'Product', entityId: product.id, metadata: { name: product.name, sku: product.sku } } });
        return response.json({ data: product });
    }
    catch (error) {
        return next(error);
    }
});
router.delete('/:productId', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.delete'), async (request, response, next) => {
    try {
        const productId = request.params.productId;
        if (typeof productId !== 'string')
            return response.status(400).json({ error: 'Invalid product ID' });
        const product = await prisma_1.prisma.product.update({ where: { id: productId }, data: { status: 'ARCHIVED', visibility: false, deletedAt: new Date() } });
        await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'PRODUCT_ARCHIVED', entity: 'Product', entityId: product.id, metadata: { name: product.name, sku: product.sku } } });
        return response.status(204).send();
    }
    catch (error) {
        return next(error);
    }
});
router.post('/:productId/variants', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.update'), async (request, response, next) => {
    try {
        const productId = request.params.productId;
        if (typeof productId !== 'string')
            return response.status(400).json({ error: 'Invalid product ID' });
        const input = variantInput.parse(request.body);
        const variant = await prisma_1.prisma.productVariant.create({ data: { ...input, productId } });
        return response.status(201).json({ data: variant });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/:productId/variants/:variantId', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.update'), async (request, response, next) => {
    try {
        const { productId, variantId } = request.params;
        if (typeof productId !== 'string' || typeof variantId !== 'string')
            return response.status(400).json({ error: 'Invalid variant reference' });
        const existing = await prisma_1.prisma.productVariant.findFirst({ where: { id: variantId, productId } });
        if (!existing)
            return response.status(404).json({ error: 'Variant not found' });
        const variant = await prisma_1.prisma.productVariant.update({ where: { id: variantId }, data: variantInput.partial().parse(request.body) });
        return response.json({ data: variant });
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
