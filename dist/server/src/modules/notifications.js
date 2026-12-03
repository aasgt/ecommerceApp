"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
router.get('/', async (request, response, next) => { try {
    const notifications = await prisma_1.prisma.notification.findMany({ where: { userId: request.user.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    return response.json({ data: notifications, unread: notifications.filter((notification) => !notification.readAt).length });
}
catch (error) {
    return next(error);
} });
router.patch('/:notificationId/read', async (request, response, next) => { try {
    const notificationId = request.params.notificationId;
    if (typeof notificationId !== 'string')
        return response.status(400).json({ error: 'Invalid notification ID' });
    const notification = await prisma_1.prisma.notification.updateMany({ where: { id: notificationId, userId: request.user.id }, data: { readAt: new Date() } });
    if (!notification.count)
        return response.status(404).json({ error: 'Notification not found' });
    return response.status(204).send();
}
catch (error) {
    return next(error);
} });
router.patch('/read-all', async (request, response, next) => { try {
    await prisma_1.prisma.notification.updateMany({ where: { userId: request.user.id, readAt: null }, data: { readAt: new Date() } });
    return response.status(204).send();
}
catch (error) {
    return next(error);
} });
router.get('/preferences', async (request, response, next) => { try {
    const preferences = await prisma_1.prisma.notificationPreference.upsert({ where: { userId: request.user.id }, create: { userId: request.user.id }, update: {} });
    return response.json({ data: preferences });
}
catch (error) {
    return next(error);
} });
router.patch('/preferences', async (request, response, next) => { try {
    const input = zod_1.z.object({ orderEmails: zod_1.z.boolean().optional(), promotions: zod_1.z.boolean().optional(), lowStock: zod_1.z.boolean().optional() }).parse(request.body);
    const preferences = await prisma_1.prisma.notificationPreference.upsert({ where: { userId: request.user.id }, create: { userId: request.user.id, ...input }, update: input });
    return response.json({ data: preferences });
}
catch (error) {
    return next(error);
} });
exports.default = router;
