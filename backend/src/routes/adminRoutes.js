const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { authenticateToken } = require('../middleware/authMiddleware');
const { requireAdmin } = require('../middleware/roleMiddleware');

// All admin routes require authentication and ADMIN role
router.use(authenticateToken);
router.use(requireAdmin);

router.get('/dashboard', adminController.getDashboard);
router.get('/customers', adminController.getCustomers);
router.get('/cards-cheques', adminController.getCardsAndChequesDesk);
router.post('/customers/:customerId/card-ready-email', adminController.sendCardReadyNotification);
router.post('/customers/:customerId/card-deliver', adminController.deliverCard);
router.post('/customers/:customerId/cheque-ready-email', adminController.sendChequeReadyNotification);
router.post('/customers/:customerId/cheque-deliver', adminController.deliverChequeBook);
router.post('/customers/:customerId/issue-card', adminController.issueNewCardNumber);
router.post('/customers/:customerId/renew-card', adminController.renewCustomerCard);
router.post('/customers/:customerId/charge-annual-fee', adminController.chargeCardAnnualFee);
router.post('/customers/:customerId/card-status', adminController.setCardStatus);
router.get('/requests', adminController.getAdminRequests);
router.get('/requests/:requestId', adminController.getAdminRequestDetails);
router.patch('/requests/:requestId/customer-info', adminController.updateCustomerInfoFromRequest);
router.post('/requests/:requestId/send-ready-email', adminController.sendReadyEmailForRequest);
router.post('/requests/:requestId/decision', adminController.makeDecision);
router.post('/system/reset-data', adminController.resetAllTestData);

module.exports = router;

