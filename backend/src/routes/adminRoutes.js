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
router.get('/requests', adminController.getAdminRequests);
router.get('/requests/:requestId', adminController.getAdminRequestDetails);
router.patch('/requests/:requestId/customer-info', adminController.updateCustomerInfoFromRequest);
router.post('/requests/:requestId/decision', adminController.makeDecision);
router.post('/system/reset-data', adminController.resetAllTestData);

module.exports = router;

