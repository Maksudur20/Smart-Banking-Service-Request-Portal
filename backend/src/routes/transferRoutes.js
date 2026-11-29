const express = require('express');
const router = express.Router();
const transferController = require('../controllers/transferController');
const { authenticateToken } = require('../middleware/authMiddleware');

router.use(authenticateToken);

router.post('/', transferController.executeTransfer);
router.get('/my', transferController.getMyTransactions);
router.get('/lookup-partner', transferController.lookupPartnerAccount);
router.post('/interbank', transferController.executeInterbankTransfer);

module.exports = router;

