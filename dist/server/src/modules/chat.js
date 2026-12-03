"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const chat_ai_1 = require("../lib/chat-ai");
const router = (0, express_1.Router)();
const messageInput = zod_1.z.object({ body: zod_1.z.string().trim().min(1).max(2000), userId: zod_1.z.string().cuid().optional() });
router.use(auth_1.requireAuth);
router.get('/presence', async (_request, response, next) => {
    try {
        const onlineSince = new Date(Date.now() - 15 * 60 * 1000);
        const staff = await prisma_1.prisma.user.findMany({ where: { role: { in: ['STAFF', 'ADMIN', 'SUPER_ADMIN'] }, status: 'ACTIVE', lastLoginAt: { gte: onlineSince }, deletedAt: null }, select: { id: true, firstName: true, lastName: true, role: true, avatarUrl: true, lastLoginAt: true }, orderBy: { lastLoginAt: 'desc' } });
        return response.json({ data: staff });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/assistant', async (request, response, next) => {
    try {
        if (request.user.role !== 'CUSTOMER')
            return response.status(403).json({ error: 'The AI assistant is available to customers only' });
        const input = messageInput.pick({ body: true }).parse(request.body);
        const reply = await (0, chat_ai_1.generateChatAiReply)({ userId: request.user.id, message: input.body });
        const messages = await prisma_1.prisma.$transaction([
            prisma_1.prisma.supportMessage.create({ data: { userId: request.user.id, senderRole: 'CUSTOMER', body: input.body } }),
            prisma_1.prisma.supportMessage.create({ data: { userId: request.user.id, senderRole: 'STAFF', body: reply.body, readAt: new Date() } })
        ]);
        return response.status(201).json({ data: { messages, handoff: reply.handoff } });
    }
    catch (error) {
        return next(error);
    }
});
router.get('/', async (request, response, next) => {
    try {
        const isStaff = request.user.role !== 'CUSTOMER';
        const messages = await prisma_1.prisma.supportMessage.findMany({ where: isStaff ? {} : { userId: request.user.id }, include: { user: { select: { id: true, firstName: true, lastName: true, email: true } }, sender: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } }, orderBy: { createdAt: 'asc' }, take: 200 });
        return response.json({ data: messages });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/', async (request, response, next) => {
    try {
        const input = messageInput.parse(request.body);
        if (request.user.role !== 'CUSTOMER' && !input.userId)
            return response.status(400).json({ error: 'A customer is required for staff replies' });
        const userId = request.user.role === 'CUSTOMER' ? request.user.id : input.userId;
        const message = await prisma_1.prisma.supportMessage.create({ data: { userId, senderId: request.user.role === 'CUSTOMER' ? null : request.user.id, senderRole: request.user.role, body: input.body }, include: { user: { select: { id: true, firstName: true, lastName: true, email: true } }, sender: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } } });
        return response.status(201).json({ data: message });
    }
    catch (error) {
        return next(error);
    }
});
router.patch('/read', (0, permissions_1.requirePermission)('users.manage'), async (request, response, next) => {
    try {
        const userId = zod_1.z.string().cuid().optional().parse(request.body?.userId);
        await prisma_1.prisma.supportMessage.updateMany({ where: { senderRole: 'CUSTOMER', readAt: null, ...(userId ? { userId } : {}) }, data: { readAt: new Date() } });
        return response.status(204).send();
    }
    catch (error) {
        return next(error);
    }
});
exports.default = router;
