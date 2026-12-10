const express = require('express');
const {
  getConfig,
  createOrder,
  verifyPayment,
  recordFailedPayment,
  syncTransactions,
  getTransactions,
  getTransactionById
} = require('../controllers/razorpayController');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

const viewPermission = requirePermission(['razorpay.list', 'donations.list', 'expenses.list']);
const addPermission = requirePermission(['razorpay.add', 'donations.add', 'expenses.add']);

router.get('/config', protect, getConfig);
router.get('/transactions', protect, viewPermission, getTransactions);
router.get('/transactions/:id', protect, viewPermission, getTransactionById);
router.post('/create-order', protect, addPermission, createOrder);
router.post('/verify-payment', protect, addPermission, verifyPayment);
router.post('/payment-failed', protect, addPermission, recordFailedPayment);
router.post('/sync', protect, viewPermission, syncTransactions);

module.exports = router;
