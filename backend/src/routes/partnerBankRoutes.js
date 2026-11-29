const express = require('express');
const router = express.Router();
const partnerBankController = require('../controllers/partnerBankController');

// Demo Partner Bank Portal endpoints (no auth wall so users/reviewers can test inter-bank flows directly)
router.get('/', partnerBankController.getPartnerBanksAndAccounts);
router.get('/smart-account-lookup', partnerBankController.lookupSmartBankAccount);
router.get('/accounts/:accountId/transactions', partnerBankController.getExternalAccountTransactions);
router.post('/accounts', partnerBankController.createExternalAccount);
router.post('/accounts/:accountId/quick-action', partnerBankController.externalAccountQuickAction);
router.post('/transfer', partnerBankController.executeExternalBankTransfer);

module.exports = router;
