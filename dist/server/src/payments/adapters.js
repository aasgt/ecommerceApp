"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.providers = exports.PaystackProvider = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
class ConfiguredProvider {
    async initialize(request) {
        return { providerReference: `${this.name.toUpperCase()}-${request.reference}`, status: 'PENDING', metadata: { mode: 'adapter-ready' } };
    }
    async verify(reference) {
        return { providerReference: reference, status: 'PENDING', metadata: { mode: 'adapter-ready' } };
    }
    async refund(reference, _amount) {
        return { providerReference: reference, status: 'REFUNDED', metadata: { mode: 'adapter-ready' } };
    }
    verifyWebhookSignature(rawBody, signature) {
        if (!this.signingSecret || !signature)
            return false;
        const expected = node_crypto_1.default.createHmac('sha512', this.signingSecret).update(rawBody).digest('hex');
        const expectedBuffer = Buffer.from(expected);
        const signatureBuffer = Buffer.from(signature);
        return expectedBuffer.length === signatureBuffer.length && node_crypto_1.default.timingSafeEqual(expectedBuffer, signatureBuffer);
    }
}
class PaystackProvider extends ConfiguredProvider {
    name = 'paystack';
    signingSecret = process.env.PAYSTACK_SECRET_KEY;
    publicKey = process.env.PAYSTACK_PUBLIC_KEY;
    configure(settings) { const clean = (value) => { let cleaned = String(value || '').replace(/[^\x20-\x7E]/g, '').trim().replace(/^['"]+|['"]+$/g, '').trim(); const key = cleaned.match(/(?:sk|pk)_(?:test|live)_[A-Za-z0-9_-]+/i)?.[0]; return key || cleaned; }; this.signingSecret = clean(settings.secretKey || process.env.PAYSTACK_SECRET_KEY) || undefined; this.publicKey = clean(settings.publicKey || process.env.PAYSTACK_PUBLIC_KEY) || undefined; }
    async request(path, init) {
        if (!this.signingSecret)
            return null;
        let response;
        try {
            response = await fetch(`https://api.paystack.co${path}`, { ...init, signal: init.signal || AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${this.signingSecret}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
        }
        catch (error) {
            throw new Error(`Unable to reach Paystack: ${error instanceof Error ? error.message : String(error)}`);
        }
        const body = await response.text();
        let payload = {};
        try {
            payload = JSON.parse(body);
        }
        catch {
            throw new Error(`Paystack returned an invalid response (HTTP ${response.status}).`);
        }
        if (!response.ok || !payload.status)
            throw new Error(`Paystack request failed (HTTP ${response.status}): ${payload.message || 'Unknown provider error'}`);
        return payload.data || {};
    }
    async initialize(request) {
        if (!this.signingSecret)
            return super.initialize(request);
        const callbackUrl = `${process.env.APP_URL || 'http://localhost:4000'}/api/v1/payments/paystack/callback`;
        const data = (await this.request('/transaction/initialize', { method: 'POST', body: JSON.stringify({ email: request.email, amount: Math.round(request.amount * 100), currency: request.currency, reference: request.reference, callback_url: callbackUrl, metadata: request.metadata ? JSON.stringify(request.metadata) : undefined }) })) || {};
        const metadata = { provider: 'paystack' };
        if (data.access_code)
            metadata.accessCode = data.access_code;
        if (this.publicKey)
            metadata.publicKey = this.publicKey;
        return { providerReference: String(data.reference || request.reference), redirectUrl: String(data.authorization_url || ''), status: 'PENDING', metadata };
    }
    async verify(reference) {
        if (!this.signingSecret)
            return super.verify(reference);
        const data = (await this.request(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' })) || {};
        const status = data.status === 'success' ? 'SUCCESS' : data.status === 'failed' ? 'FAILED' : 'PROCESSING';
        return { providerReference: String(data.reference || reference), status, metadata: { transactionId: data.id, channel: data.channel, gatewayResponse: data.gateway_response } };
    }
    async refund(reference, amount) {
        if (!this.signingSecret)
            return super.refund(reference, amount);
        const data = (await this.request(`/refund`, { method: 'POST', body: JSON.stringify({ transaction: reference, ...(amount === undefined ? {} : { amount: Math.round(amount * 100) }) }) })) || {};
        return { providerReference: String(data.transaction || reference), status: 'REFUNDED', metadata: { refundId: data.id, status: data.status } };
    }
}
exports.PaystackProvider = PaystackProvider;
exports.providers = { paystack: new PaystackProvider() };
