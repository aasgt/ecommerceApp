"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateShippingPrice = calculateShippingPrice;
exports.calculateCheckoutShippingPrice = calculateCheckoutShippingPrice;
function calculateShippingPrice(rateType, flatRate, perKgRate, weightKg) {
    const price = rateType === 'FLAT' ? flatRate : flatRate + perKgRate * weightKg;
    return Math.round((price + Number.EPSILON) * 100) / 100;
}
function calculateCheckoutShippingPrice(rateType, flatRate, perKgRate, weightKg, courierQuoteRequired) {
    return courierQuoteRequired ? 0 : calculateShippingPrice(rateType, flatRate, perKgRate, weightKg);
}
