const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { authLimiter } = require('../middleware/rateLimiter');
const upload = require('../middleware/uploadMiddleware');

const kycUploadFields = upload.fields([
  { name: 'applicant_photo', maxCount: 1 },
  { name: 'nid_front', maxCount: 1 },
  { name: 'nid_back', maxCount: 1 },
  { name: 'signature', maxCount: 1 },
  { name: 'nominee_photo', maxCount: 1 },
  { name: 'nominee_nid', maxCount: 1 },
  { name: 'utility_bill', maxCount: 1 },
  { name: 'income_proof', maxCount: 1 }
]);

router.post('/register', authLimiter, kycUploadFields, authController.register);
router.post('/login', authLimiter, authController.login);
router.post('/verify-otp', authLimiter, authController.verifyAdminOTP);
router.post('/forgot-password', authLimiter, authController.forgotPassword);
router.post('/reset-password', authLimiter, authController.resetPassword);
router.post('/change-password', authenticateToken, authController.changePassword);
router.post('/logout', authenticateToken, authController.logout);
router.get('/me', authenticateToken, authController.getMe);
router.patch('/me', authenticateToken, authController.updateProfile);
router.post('/me/card-activate', authenticateToken, authController.activateMyCard);
router.post('/me/card-pin/request-otp', authenticateToken, authController.requestMyCardPinOTP);
router.post('/me/card-pin/confirm', authenticateToken, authController.confirmMyCardPinWithOTP);
router.post('/me/card-pin', authenticateToken, authController.confirmMyCardPinWithOTP);
router.post('/me/card-block', authenticateToken, authController.blockMyCard);
router.post('/me/card-annual-fee', authenticateToken, authController.payMyCardAnnualFee);
router.post('/me/card-purchase', authenticateToken, authController.purchaseWithMyCard);

module.exports = router;

