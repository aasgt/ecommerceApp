"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const categoryInput = zod_1.z.object({ name: zod_1.z.string().min(2).max(100), slug: zod_1.z.string().regex(/^[a-z0-9-]+$/), description: zod_1.z.string().max(500).optional(), parentId: zod_1.z.string().cuid().nullable().optional(), active: zod_1.z.boolean().default(true) });
const brandInput = zod_1.z.object({ name: zod_1.z.string().min(2).max(100), slug: zod_1.z.string().regex(/^[a-z0-9-]+$/), description: zod_1.z.string().max(500).optional(), website: zod_1.z.string().url().optional() });
router.get('/categories', async (_request, response, next) => { try {
    return response.json({ data: await prisma_1.prisma.category.findMany({ where: { active: true }, include: { children: { where: { active: true }, orderBy: { name: 'asc' } }, _count: { select: { products: true } } }, orderBy: { name: 'asc' } }) });
}
catch (error) {
    return next(error);
} });
router.get('/brands', async (_request, response, next) => { try {
    return response.json({ data: await prisma_1.prisma.brand.findMany({ include: { _count: { select: { products: true } } }, orderBy: { name: 'asc' } }) });
}
catch (error) {
    return next(error);
} });
router.post('/categories', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.create'), async (request, response, next) => { try {
    const input = categoryInput.parse(request.body);
    if (input.parentId) {
        const parent = await prisma_1.prisma.category.findUnique({ where: { id: input.parentId } });
        if (!parent)
            return response.status(400).json({ error: 'Parent category not found' });
    }
    const category = await prisma_1.prisma.category.create({ data: input });
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'CATEGORY_CREATED', entity: 'Category', entityId: category.id } });
    return response.status(201).json({ data: category });
}
catch (error) {
    return next(error);
} });
router.patch('/categories/:categoryId', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.update'), async (request, response, next) => { try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string')
        return response.status(400).json({ error: 'Invalid category ID' });
    const input = categoryInput.partial().parse(request.body);
    if (input.parentId === categoryId)
        return response.status(400).json({ error: 'A category cannot be its own parent' });
    const category = await prisma_1.prisma.category.update({ where: { id: categoryId }, data: input });
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'CATEGORY_UPDATED', entity: 'Category', entityId: category.id } });
    return response.json({ data: category });
}
catch (error) {
    return next(error);
} });
router.delete('/categories/:categoryId', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.delete'), async (request, response, next) => { try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string')
        return response.status(400).json({ error: 'Invalid category ID' });
    const category = await prisma_1.prisma.category.update({ where: { id: categoryId }, data: { active: false } });
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'CATEGORY_ARCHIVED', entity: 'Category', entityId: category.id } });
    return response.status(204).send();
}
catch (error) {
    return next(error);
} });
router.post('/brands', auth_1.requireAuth, (0, auth_1.requireRole)('ADMIN', 'STAFF'), async (request, response, next) => { try {
    const input = brandInput.parse(request.body);
    const brand = await prisma_1.prisma.brand.create({ data: input });
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'BRAND_CREATED', entity: 'Brand', entityId: brand.id } });
    return response.status(201).json({ data: brand });
}
catch (error) {
    return next(error);
} });
router.patch('/brands/:brandId', auth_1.requireAuth, (0, auth_1.requireRole)('ADMIN', 'STAFF'), async (request, response, next) => { try {
    const brandId = request.params.brandId;
    if (typeof brandId !== 'string')
        return response.status(400).json({ error: 'Invalid brand ID' });
    const brand = await prisma_1.prisma.brand.update({ where: { id: brandId }, data: brandInput.partial().parse(request.body) });
    await prisma_1.prisma.auditLog.create({ data: { userId: request.user.id, action: 'BRAND_UPDATED', entity: 'Brand', entityId: brand.id } });
    return response.json({ data: brand });
}
catch (error) {
    return next(error);
} });
exports.default = router;
