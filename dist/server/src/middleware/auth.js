"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = requireAuth;
exports.optionalAuth = optionalAuth;
exports.requireRole = requireRole;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const prisma_1 = require("../lib/prisma");
const secret = process.env.JWT_SECRET || 'development-only-secret';
async function requireAuth(request, response, next) {
    const token = request.headers.authorization?.replace('Bearer ', '');
    if (!token)
        return response.status(401).json({ error: 'Authentication required' });
    try {
        const claims = jsonwebtoken_1.default.verify(token, secret);
        const user = await prisma_1.prisma.user.findUnique({ where: { id: claims.sub }, select: { role: true, status: true } });
        if (!user || user.status !== 'ACTIVE')
            return response.status(401).json({ error: 'Account access has been revoked or suspended' });
        request.user = { id: claims.sub, role: user.role };
        next();
    }
    catch {
        return response.status(401).json({ error: 'Invalid or expired token' });
    }
}
async function optionalAuth(request, response, next) {
    if (!request.headers.authorization)
        return next();
    return requireAuth(request, response, next);
}
function requireRole(...roles) {
    return (request, response, next) => {
        const staffRoles = ['STAFF', 'FINANCE_MANAGER', 'OPERATIONS_MANAGER', 'SUPPORT_AGENT', 'WAREHOUSE_STAFF'];
        const matches = roles.includes(request.user?.role)
            || (roles.includes('ADMIN') && request.user?.role === 'SUPER_ADMIN')
            || (roles.includes('STAFF') && staffRoles.includes(request.user?.role));
        if (!request.user || !matches)
            return response.status(403).json({ error: 'Insufficient permissions' });
        next();
    };
}
