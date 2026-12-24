const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');

const razorpayTransactionSchema = new mongoose.Schema({
  id: {
    type: String,
    unique: true,
    sparse: true,
    index: true
  },
  razorpay_order_id: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  razorpay_payment_id: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    index: true
  },
  razorpay_signature: {
    type: String,
    default: ''
  },
  signature_verified: {
    type: Boolean,
    default: false
  },
  amount: {
    type: Number,
    required: true,
    default: 0
  },
  amount_paise: {
    type: Number,
    default: 0
  },
  currency: {
    type: String,
    default: 'INR',
    trim: true
  },
  receipt: {
    type: String,
    default: '',
    trim: true
  },
  status: {
    type: String,
    default: 'created',
    trim: true,
    index: true
  },
  method: {
    type: String,
    default: '',
    trim: true
  },
  payer_name: {
    type: String,
    default: '',
    trim: true
  },
  payer_email: {
    type: String,
    default: '',
    trim: true
  },
  payer_contact: {
    type: String,
    default: '',
    trim: true
  },
  purpose: {
    type: String,
    default: 'General Payment',
    trim: true
  },
  description: {
    type: String,
    default: '',
    trim: true
  },
  reference_type: {
    type: String,
    default: 'general',
    trim: true
  },
  reference_id: {
    type: String,
    default: '',
    trim: true
  },
  donation_id: {
    type: String,
    default: '',
    trim: true
  },
  vpa: {
    type: String,
    default: '',
    trim: true
  },
  bank: {
    type: String,
    default: '',
    trim: true
  },
  wallet: {
    type: String,
    default: '',
    trim: true
  },
  card_last4: {
    type: String,
    default: '',
    trim: true
  },
  card_network: {
    type: String,
    default: '',
    trim: true
  },
  fee: {
    type: Number,
    default: 0
  },
  tax: {
    type: Number,
    default: 0
  },
  error_code: {
    type: String,
    default: '',
    trim: true
  },
  error_description: {
    type: String,
    default: '',
    trim: true
  },
  notes: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  raw_payment: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  paid_at: {
    type: Date,
    default: Date.now,
    index: true
  },
  user_id: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  member_id: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  created_by: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  source: {
    type: String,
    default: 'app',
    trim: true
  }
}, {
  timestamps: true,
  strict: false,
  id: false
});

module.exports = createTenantProxy('RazorpayTransaction', razorpayTransactionSchema);
