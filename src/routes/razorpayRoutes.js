const express = require('express');
const {
  getConfig,
  createOrder,
  verifyPayment,
  recordFailedPayment,
  syncTransactions,
  getTransactions,
  getTransactionById,
  getMyTransactions,
  getMyTransactionById
} = require('../controllers/razorpayController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

const viewPermission = requirePermission(['razorpay.list', 'donations.list', 'expenses.list']);

router.get('/config', protect, getConfig);
router.get('/my-transactions', protect, getMyTransactions);
router.get('/my-transactions/:id', protect, getMyTransactionById);
router.get('/transactions/my', protect, getMyTransactions);
router.get('/transactions/my/:id', protect, getMyTransactionById);
router.get('/transactions', protect, viewPermission, getTransactions);
router.get('/transactions/:id', protect, viewPermission, getTransactionById);
router.post('/create-order', protect, parseForm, createOrder);
router.post('/verify-payment', protect, parseForm, verifyPayment);
router.post('/payment-failed', protect, parseForm, recordFailedPayment);
router.post('/sync', protect, viewPermission, syncTransactions);

module.exports = router;
