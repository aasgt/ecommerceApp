"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const multer_1 = __importDefault(require("multer"));
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const permissions_1 = require("../middleware/permissions");
const router = (0, express_1.Router)();
const uploadDirectory = node_path_1.default.resolve(process.cwd(), 'uploads');
node_fs_1.default.mkdirSync(uploadDirectory, { recursive: true });
const storage = multer_1.default.diskStorage({
    destination: (_request, _file, callback) => callback(null, uploadDirectory),
    filename: (_request, file, callback) => callback(null, `${node_crypto_1.default.randomUUID()}${node_path_1.default.extname(file.originalname).toLowerCase()}`)
});
const upload = (0, multer_1.default)({ storage, limits: { files: 12, fileSize: 8 * 1024 * 1024 }, fileFilter: (_request, file, callback) => callback(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) });
const avatarUpload = (0, multer_1.default)({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_request, file, callback) => callback(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) });
const kycUpload = (0, multer_1.default)({ storage, limits: { files: 12, fileSize: 8 * 1024 * 1024 }, fileFilter: (_request, file, callback) => callback(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype) || file.mimetype === 'application/pdf') });
router.post('/upload', auth_1.requireAuth, (0, permissions_1.requirePermission)('products.update'), upload.array('images', 12), (request, response) => {
    const files = request.files || [];
    if (!files.length)
        return response.status(400).json({ error: 'At least one valid image is required' });
    return response.status(201).json({ data: files.map((file) => ({ url: `/uploads/${file.filename}`, filename: file.filename, altText: file.originalname })) });
});
router.post('/avatar', auth_1.requireAuth, avatarUpload.single('image'), async (request, response, next) => {
    try {
        const file = request.file;
        if (!file)
            return response.status(400).json({ error: 'A valid profile image is required' });
        const avatarUrl = `/uploads/${file.filename}`;
        await prisma_1.prisma.user.update({ where: { id: request.user.id }, data: { avatarUrl } });
        return response.status(201).json({ data: { avatarUrl } });
    }
    catch (error) {
        return next(error);
    }
});
router.post('/kyc', auth_1.requireAuth, (0, auth_1.requireRole)('STAFF', 'ADMIN'), kycUpload.fields([{ name: 'documents', maxCount: 12 }, { name: 'proofOfAddress', maxCount: 1 }, { name: 'selfie', maxCount: 1 }]), (request, response) => {
    const fileFields = request.files || {};
    const files = fileFields.documents || [];
    if (!files.length)
        return response.status(400).json({ error: 'At least one valid KYC document image is required' });
    const urls = files.map((file) => `/uploads/${file.filename}`);
    const payload = { documentUrl: urls[0], documents: urls };
    if (fileFields.proofOfAddress?.[0])
        payload.proofOfAddressUrl = `/uploads/${fileFields.proofOfAddress[0].filename}`;
    if (fileFields.selfie?.[0])
        payload.selfieUrl = `/uploads/${fileFields.selfie[0].filename}`;
    return response.status(201).json({ data: payload });
});
exports.default = router;
