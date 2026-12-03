"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeBody = safeBody;
exports.recordActivity = recordActivity;
const prisma_1 = require("../lib/prisma");
const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const sensitiveKeys = new Set(['password', 'passwordHash', 'secretKey', 'clientSecret', 'webhookSecret', 'token', 'authorization', 'couponCode']);
function safeBody(body, redactCode = false) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
        return undefined;
    return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, sensitiveKeys.has(key) || (redactCode && key === 'code') ? '[REDACTED]' : Array.isArray(value) ? `[${value.length} items]` : typeof value === 'object' && value !== null ? '[object]' : value]));
}
function recordActivity(request, response, next) {
    if (!request.path.startsWith('/api/v1/') || !mutatingMethods.has(request.method))
        return next();
    response.on('finish', () => {
        const actor = request.user;
        if (!actor)
            return;
        const path = request.path.replace(/\/[a-z0-9]{20,}/gi, '/:id').replace(/\/[A-Z0-9_-]{8,}/g, '/:reference');
        const metadata = JSON.parse(JSON.stringify({ path, method: request.method, statusCode: response.statusCode, body: safeBody(request.body, request.path.startsWith('/api/v1/coupons')) }));
        void prisma_1.prisma.auditLog.create({ data: { userId: actor.id, action: `API_${request.method}`, entity: path.split('/')[3] || 'API', entityId: null, metadata } }).catch((error) => console.error('Activity audit write failed:', error));
    });
    next();
}
