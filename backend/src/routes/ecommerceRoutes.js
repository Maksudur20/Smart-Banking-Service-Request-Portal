const express = require('express');
const router = express.Router();
const ecommerceController = require('../controllers/ecommerceController');

// Public Demo E-Commerce Store endpoints (authentic checkout using Smart Banking Debit Card + PIN or Email OTP)
router.get('/products', ecommerceController.getProducts);
router.post('/payment/request-otp', ecommerceController.requestPaymentOTP);
router.post('/checkout', ecommerceController.checkoutWithCard);
router.post('/card-pin/request-otp', ecommerceController.requestEcommerceCardPinOTP);
router.post('/card-pin/confirm', ecommerceController.confirmEcommerceCardPinOTP);

module.exports = router;
