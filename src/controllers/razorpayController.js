const crypto = require('crypto');
const axios = require('axios');
const mongoose = require('mongoose');
const RazorpayTransaction = require('../models/razorpayTransactionModel');
const Donation = require('../models/donationModel');
const { apiResponse } = require('../utils/apiResponse');

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

const getRazorpayKeys = () => {
  const key_id = (process.env.RAZORPAY_KEY_ID || '').trim();
  const key_secret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!key_id || !key_secret) {
    throw new Error('Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured');
  }
  return {
    key_id,
    key_secret,
    is_test_mode: key_id.startsWith('rzp_test_')
  };
};

const createRazorpayClient = () => {
  const { key_id, key_secret } = getRazorpayKeys();
  const authToken = Buffer.from(`${key_id}:${key_secret}`).toString('base64');
  return axios.create({
    baseURL: RAZORPAY_API_BASE,
    timeout: 15000,
    headers: {
      Authorization: `Basic ${authToken}`,
      'Content-Type': 'application/json'
    }
  });
};

const verifySignature = (orderId, paymentId, signature, secret) => {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(String(signature), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
};

const escapeRegExp = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatTransaction = (doc) => {
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  return {
    id: obj.id || String(obj._id),
    _id: obj._id,
    razorpay_order_id: obj.razorpay_order_id || '',
    razorpay_payment_id: obj.razorpay_payment_id || '',
    signature_verified: Boolean(obj.signature_verified),
    amount: Number(obj.amount || 0),
    amount_paise: Number(obj.amount_paise || Math.round(Number(obj.amount || 0) * 100)),
    currency: obj.currency || 'INR',
    receipt: obj.receipt || '',
    status: obj.status || 'created',
    method: obj.method || '',
    payer_name: obj.payer_name || '',
    payer_email: obj.payer_email || '',
    payer_contact: obj.payer_contact || '',
    purpose: obj.purpose || 'General Payment',
    description: obj.description || '',
    reference_type: obj.reference_type || 'general',
    reference_id: obj.reference_id || '',
    donation_id: obj.donation_id || '',
    vpa: obj.vpa || '',
    bank: obj.bank || '',
    wallet: obj.wallet || '',
    card_last4: obj.card_last4 || '',
    card_network: obj.card_network || '',
    fee: Number(obj.fee || 0),
    tax: Number(obj.tax || 0),
    error_code: obj.error_code || '',
    error_description: obj.error_description || '',
    notes: obj.notes || {},
    user_id: obj.user_id || obj.created_by?.id || '',
    member_id: obj.member_id || obj.notes?.member_id || '',
    paid_at: obj.paid_at || obj.createdAt,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    source: obj.source || 'app'
  };
};

const getUserDisplayName = (user) => {
  if (!user) return '';
  if (user.name && String(user.name).trim()) return String(user.name).trim();
  return [user.first_name, user.middle_name, user.last_name].filter(Boolean).join(' ').trim();
};

const buildUserOwnershipConditions = (user) => {
  if (!user) return [];

  const userIds = [...new Set([user._id, user.id].filter(Boolean).map(String))];
  const memberId = user.member_id ? String(user.member_id).trim() : '';
  const rawNumber = user.number ? String(user.number).trim() : '';
  const digits = rawNumber.replace(/\D/g, '');
  const cleanNumber = digits.length >= 10 ? digits.slice(-10) : '';

  const phoneVariants = cleanNumber.length === 10
    ? [...new Set([rawNumber, cleanNumber, `+91${cleanNumber}`, `91${cleanNumber}`, `0${cleanNumber}`].filter(Boolean))]
    : (rawNumber ? [rawNumber] : []);

  const conditions = [];

  userIds.forEach((uid) => {
    conditions.push(
      { user_id: uid },
      { 'created_by.id': uid },
      { 'notes.user_id': uid },
      { reference_type: 'user', reference_id: uid }
    );
  });

  if (memberId) {
    conditions.push(
      { member_id: memberId },
      { 'notes.member_id': memberId }
    );
  }

  if (phoneVariants.length > 0) {
    conditions.push(
      { payer_contact: { $in: phoneVariants } },
      { 'notes.payer_contact': { $in: phoneVariants } },
      { 'raw_payment.contact': { $in: phoneVariants } }
    );
  }

  return conditions;
};

const buildTransactionFilter = (queryParams = {}, baseConditions = []) => {
  const {
    search = '',
    status = '',
    method = '',
    purpose = '',
    start_date = '',
    end_date = ''
  } = queryParams;

  const andConditions = [...baseConditions];

  if (status && status !== 'all') {
    andConditions.push({ status: String(status).toLowerCase() });
  }
  if (method && method !== 'all') {
    andConditions.push({ method: String(method).toLowerCase() });
  }
  if (purpose && String(purpose).trim() && String(purpose).trim().toLowerCase() !== 'all') {
    andConditions.push({
      purpose: new RegExp(`^${escapeRegExp(String(purpose).trim())}$`, 'i')
    });
  }
  if (start_date || end_date) {
    const paidAt = {};
    if (start_date) {
      const start = new Date(start_date);
      if (!Number.isNaN(start.getTime())) paidAt.$gte = start;
    }
    if (end_date) {
      const end = new Date(end_date);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        paidAt.$lte = end;
      }
    }
    if (Object.keys(paidAt).length > 0) {
      andConditions.push({ paid_at: paidAt });
    }
  }

  if (search && String(search).trim()) {
    const regex = new RegExp(escapeRegExp(String(search).trim()), 'i');
    andConditions.push({
      $or: [
        { razorpay_payment_id: regex },
        { razorpay_order_id: regex },
        { payer_name: regex },
        { payer_email: regex },
        { payer_contact: regex },
        { purpose: regex },
        { description: regex },
        { method: regex },
        { receipt: regex },
        { vpa: regex }
      ]
    });
  }

  if (andConditions.length === 0) return {};
  if (andConditions.length === 1) return andConditions[0];
  return { $and: andConditions };
};

const computeTransactionSummary = (rows = []) => rows.reduce((acc, item) => {
  const st = String(item.status || '').toLowerCase();
  const amt = Number(item.amount || 0);
  acc.total_count += 1;
  acc.total_amount += amt;
  if (st === 'captured' || st === 'paid') {
    acc.captured_count += 1;
    acc.captured_amount += amt;
  } else if (st === 'failed') {
    acc.failed_count += 1;
  } else if (st === 'refunded') {
    acc.refunded_count += 1;
  } else {
    acc.pending_count += 1;
  }
  return acc;
}, {
  total_count: 0,
  captured_count: 0,
  failed_count: 0,
  pending_count: 0,
  refunded_count: 0,
  total_amount: 0,
  captured_amount: 0
});

const computePurposeSummary = (rows = []) => {
  const map = new Map();
  rows.forEach((item) => {
    const rawPurpose = String(item.purpose || '').trim() || 'General Payment';
    const key = rawPurpose.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        purpose: rawPurpose,
        total_count: 0,
        captured_count: 0,
        failed_count: 0,
        pending_count: 0,
        refunded_count: 0,
        total_amount: 0,
        captured_amount: 0
      });
    }
    const entry = map.get(key);
    const st = String(item.status || '').toLowerCase();
    const amt = Number(item.amount || 0);
    entry.total_count += 1;
    entry.total_amount += amt;
    if (st === 'captured' || st === 'paid') {
      entry.captured_count += 1;
      entry.captured_amount += amt;
    } else if (st === 'failed') {
      entry.failed_count += 1;
    } else if (st === 'refunded') {
      entry.refunded_count += 1;
    } else {
      entry.pending_count += 1;
    }
  });

  return [...map.values()].sort(
    (a, b) => (b.captured_amount - a.captured_amount) || (b.total_count - a.total_count)
  );
};

const buildPaymentFields = (payment, existing = null) => {
  const notes = payment?.notes && !Array.isArray(payment.notes) ? payment.notes : {};
  const amountInr = Number(((Number(payment?.amount || 0)) / 100).toFixed(2));
  const paidAt = payment?.created_at
    ? new Date(Number(payment.created_at) * 1000)
    : (existing?.paid_at || new Date());

  return {
    razorpay_payment_id: payment?.id || existing?.razorpay_payment_id || '',
    razorpay_order_id: payment?.order_id || existing?.razorpay_order_id || '',
    amount: amountInr || Number(existing?.amount || 0),
    amount_paise: Number(payment?.amount || existing?.amount_paise || 0),
    currency: payment?.currency || existing?.currency || 'INR',
    status: payment?.status || existing?.status || 'created',
    method: payment?.method || existing?.method || '',
    payer_name: existing?.payer_name || notes.payer_name || notes.name || '',
    payer_email: existing?.payer_email || payment?.email || notes.payer_email || '',
    payer_contact: existing?.payer_contact || payment?.contact || notes.payer_contact || '',
    purpose: existing?.purpose || notes.purpose || payment?.description || 'Razorpay Payment',
    description: existing?.description || payment?.description || notes.description || '',
    vpa: payment?.vpa || existing?.vpa || '',
    bank: payment?.bank || existing?.bank || '',
    wallet: payment?.wallet || existing?.wallet || '',
    card_last4: payment?.card?.last4 || existing?.card_last4 || '',
    card_network: payment?.card?.network || existing?.card_network || '',
    fee: Number(((Number(payment?.fee || 0)) / 100).toFixed(2)),
    tax: Number(((Number(payment?.tax || 0)) / 100).toFixed(2)),
    error_code: payment?.error_code || existing?.error_code || '',
    error_description: payment?.error_description || existing?.error_description || '',
    notes: Object.keys(notes).length ? notes : (existing?.notes || {}),
    user_id: existing?.user_id || notes.user_id || '',
    member_id: existing?.member_id || notes.member_id || '',
    raw_payment: payment || existing?.raw_payment || null,
    paid_at: paidAt
  };
};

const syncPaymentsFromRazorpay = async (count = 50) => {
  const client = createRazorpayClient();
  const response = await client.get('/payments', {
    params: { count: Math.min(Math.max(Number(count) || 50, 1), 100), skip: 0 }
  });

  const items = Array.isArray(response.data?.items) ? response.data.items : [];
  let created = 0;
  let updated = 0;

  for (const payment of items) {
    if (!payment?.id) continue;

    let existing = await RazorpayTransaction.findOne({ razorpay_payment_id: payment.id });
    if (!existing && payment.order_id) {
      existing = await RazorpayTransaction.findOne({
        razorpay_order_id: payment.order_id,
        $or: [
          { razorpay_payment_id: { $exists: false } },
          { razorpay_payment_id: '' },
          { razorpay_payment_id: null }
        ]
      });
    }

    const mapped = buildPaymentFields(payment, existing);

    if (existing) {
      Object.assign(existing, mapped);
      await existing.save();
      updated += 1;
    } else {
      await RazorpayTransaction.create({
        id: `RZP${Date.now()}${Math.floor(Math.random() * 1000)}`,
        ...mapped,
        receipt: payment.order_id || '',
        source: 'razorpay_sync'
      });
      created += 1;
    }
  }

  return {
    synced: true,
    fetched: items.length,
    created,
    updated
  };
};

// GET /api/razorpay/config
const getConfig = async (req, res) => {
  try {
    const { key_id, is_test_mode } = getRazorpayKeys();
    return apiResponse(res, 200, 'Razorpay configuration retrieved', {
      key_id,
      is_test_mode,
      currency: 'INR'
    });
  } catch (error) {
    return apiResponse(res, 500, error.message || 'Failed to load Razorpay config');
  }
};

// POST /api/razorpay/create-order
const createOrder = async (req, res) => {
  try {
    const {
      amount,
      currency = 'INR',
      payer_name = '',
      payer_email = '',
      payer_contact = '',
      purpose = 'General Payment',
      description = '',
      reference_type = 'general',
      reference_id = '',
      notes = {},
      create_donation = false
    } = req.body || {};

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return apiResponse(res, 400, 'Valid amount greater than 0 is required');
    }

    const amountPaise = Math.round(numericAmount * 100);
    if (amountPaise < 100) {
      return apiResponse(res, 400, 'Minimum payment amount is ₹1');
    }

    const { key_id, is_test_mode } = getRazorpayKeys();
    const client = createRazorpayClient();

    const receipt = `rcpt_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const userDisplayName = getUserDisplayName(req.user);
    const currentUserId = req.user ? String(req.user._id || req.user.id || '') : '';
    const currentMemberId = req.user?.member_id ? String(req.user.member_id) : '';
    const orderNotes = {
      ...(notes && typeof notes === 'object' ? notes : {}),
      payer_name: String(payer_name || userDisplayName || '').slice(0, 200),
      payer_email: String(payer_email || req.user?.email || '').slice(0, 200),
      payer_contact: String(payer_contact || req.user?.number || '').slice(0, 50),
      purpose: String(purpose || 'General Payment').slice(0, 200),
      reference_type: String(reference_type || 'general').slice(0, 50),
      create_donation: create_donation ? 'true' : 'false',
      ...(currentUserId ? { user_id: currentUserId } : {}),
      ...(currentMemberId ? { member_id: currentMemberId } : {})
    };

    const orderRes = await client.post('/orders', {
      amount: amountPaise,
      currency: String(currency || 'INR').toUpperCase(),
      receipt,
      notes: orderNotes
    });

    const order = orderRes.data;
    const txId = `RZP${Date.now()}`;

    await RazorpayTransaction.create({
      id: txId,
      razorpay_order_id: order.id,
      amount: numericAmount,
      amount_paise: order.amount,
      currency: order.currency || 'INR',
      receipt: order.receipt || receipt,
      status: order.status || 'created',
      payer_name: payer_name || userDisplayName || '',
      payer_email: payer_email || req.user?.email || '',
      payer_contact: payer_contact || req.user?.number || '',
      purpose: purpose || 'General Payment',
      description: description || purpose || '',
      reference_type: reference_type || 'general',
      reference_id: reference_id || '',
      notes: orderNotes,
      paid_at: new Date(),
      user_id: currentUserId,
      member_id: currentMemberId,
      created_by: req.user ? {
        id: currentUserId,
        name: userDisplayName || 'Member'
      } : null,
      source: 'app'
    });

    return apiResponse(res, 201, 'Razorpay order created successfully', {
      transaction_id: txId,
      order_id: order.id,
      amount: order.amount,
      amount_inr: numericAmount,
      currency: order.currency || 'INR',
      receipt: order.receipt || receipt,
      key_id,
      is_test_mode
    });
  } catch (error) {
    const rzpErr = error.response?.data?.error?.description || error.response?.data?.message;
    console.error('Razorpay createOrder error:', rzpErr || error.message);
    return apiResponse(res, error.response?.status || 500, rzpErr || error.message || 'Failed to create Razorpay order');
  }
};

// POST /api/razorpay/verify-payment
const verifyPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      create_donation
    } = req.body || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return apiResponse(res, 400, 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required');
    }

    const { key_secret } = getRazorpayKeys();
    const isValid = verifySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, key_secret);

    if (!isValid) {
      return apiResponse(res, 400, 'Invalid Razorpay payment signature');
    }

    let paymentDetails = null;
    try {
      const client = createRazorpayClient();
      const paymentRes = await client.get(`/payments/${razorpay_payment_id}`);
      paymentDetails = paymentRes.data;
    } catch (fetchErr) {
      console.warn('Could not fetch payment details from Razorpay after verification:', fetchErr.message);
    }

    let tx = await RazorpayTransaction.findOne({
      $or: [
        { razorpay_payment_id },
        { razorpay_order_id }
      ]
    });

    if (paymentDetails) {
      const mapped = buildPaymentFields(paymentDetails, tx);
      if (tx) {
        Object.assign(tx, mapped, {
          razorpay_order_id,
          razorpay_payment_id,
          razorpay_signature,
          signature_verified: true
        });
      } else {
        tx = new RazorpayTransaction({
          id: `RZP${Date.now()}`,
          ...mapped,
          razorpay_order_id,
          razorpay_payment_id,
          razorpay_signature,
          signature_verified: true,
          source: 'app'
        });
      }
    } else if (tx) {
      tx.razorpay_payment_id = razorpay_payment_id;
      tx.razorpay_signature = razorpay_signature;
      tx.signature_verified = true;
      tx.status = 'captured';
      tx.paid_at = new Date();
    } else {
      tx = new RazorpayTransaction({
        id: `RZP${Date.now()}`,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        signature_verified: true,
        status: 'captured',
        paid_at: new Date(),
        source: 'app'
      });
    }

    if (!tx.user_id && req.user) {
      tx.user_id = String(req.user._id || req.user.id || '');
    }
    if (!tx.member_id && req.user?.member_id) {
      tx.member_id = String(req.user.member_id);
    }
    if (!tx.created_by && req.user) {
      tx.created_by = {
        id: String(req.user._id || req.user.id || ''),
        name: getUserDisplayName(req.user) || 'Member'
      };
    }
    if (!tx.payer_contact && req.user?.number) {
      tx.payer_contact = String(req.user.number);
    }

    const shouldCreateDonation =
      (create_donation === true || create_donation === 'true' || tx.notes?.create_donation === 'true') &&
      !tx.donation_id &&
      ['captured', 'authorized', 'paid'].includes(String(tx.status).toLowerCase());

    if (shouldCreateDonation) {
      const donationId = `DON${Date.now()}`;
      const today = new Date().toISOString().slice(0, 10);
      await Donation.create({
        id: donationId,
        donator_name: tx.payer_name || 'Razorpay Payer',
        donate_amount: Number(tx.amount || 0),
        donation_purpose: tx.purpose || 'Online Donation (Razorpay)',
        date: today,
        payment_mode: 'Razorpay',
        receipt_number: tx.razorpay_payment_id,
        status: 1,
        cdate: today
      });
      tx.donation_id = donationId;
    }

    await tx.save();

    return apiResponse(res, 200, 'Payment verified successfully', formatTransaction(tx));
  } catch (error) {
    console.error('Razorpay verifyPayment error:', error.message);
    return apiResponse(res, 500, error.message || 'Failed to verify payment');
  }
};

// POST /api/razorpay/payment-failed
const recordFailedPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id = '',
      razorpay_payment_id = '',
      error_code = '',
      error_description = 'Payment failed or cancelled'
    } = req.body || {};

    if (!razorpay_order_id && !razorpay_payment_id) {
      return apiResponse(res, 400, 'Order ID or Payment ID is required');
    }

    const query = [];
    if (razorpay_payment_id) query.push({ razorpay_payment_id });
    if (razorpay_order_id) query.push({ razorpay_order_id });

    let tx = await RazorpayTransaction.findOne({ $or: query });
    if (tx) {
      if (razorpay_payment_id && !tx.razorpay_payment_id) {
        tx.razorpay_payment_id = razorpay_payment_id;
      }
      if (!['captured', 'paid'].includes(String(tx.status).toLowerCase())) {
        tx.status = 'failed';
      }
      tx.error_code = error_code;
      tx.error_description = error_description;
      await tx.save();
    } else {
      tx = await RazorpayTransaction.create({
        id: `RZP${Date.now()}`,
        razorpay_order_id,
        razorpay_payment_id: razorpay_payment_id || undefined,
        status: 'failed',
        error_code,
        error_description,
        payer_name: getUserDisplayName(req.user),
        payer_email: req.user?.email || '',
        payer_contact: req.user?.number || '',
        user_id: req.user ? String(req.user._id || req.user.id || '') : '',
        member_id: req.user?.member_id ? String(req.user.member_id) : '',
        created_by: req.user ? {
          id: String(req.user._id || req.user.id || ''),
          name: getUserDisplayName(req.user) || 'Member'
        } : null,
        paid_at: new Date(),
        source: 'app'
      });
    }

    return apiResponse(res, 200, 'Failed payment recorded', formatTransaction(tx));
  } catch (error) {
    return apiResponse(res, 500, error.message || 'Failed to record failed payment');
  }
};

// POST /api/razorpay/sync
const syncTransactions = async (req, res) => {
  try {
    const count = req.body?.count || req.query?.count || 100;
    const syncResult = await syncPaymentsFromRazorpay(count);
    return apiResponse(res, 200, 'Razorpay transactions synced successfully', syncResult);
  } catch (error) {
    const rzpErr = error.response?.data?.error?.description || error.message;
    return apiResponse(res, error.response?.status || 500, rzpErr || 'Failed to sync transactions from Razorpay');
  }
};

// GET /api/razorpay/transactions
const getTransactions = async (req, res) => {
  let syncStatus = { synced: false, error: null };

  try {
    const shouldSync = req.query.sync !== 'false';
    if (shouldSync) {
      try {
        syncStatus = await syncPaymentsFromRazorpay(req.query.sync_count || 50);
      } catch (syncErr) {
        syncStatus = {
          synced: false,
          error: syncErr.response?.data?.error?.description || syncErr.message
        };
      }
    }

    const {
      page = 1,
      limit = 15,
      purpose = ''
    } = req.query;

    const filter = buildTransactionFilter(req.query);
    const baseFilterWithoutPurpose = buildTransactionFilter({ ...req.query, purpose: '' });

    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const parsedLimit = Math.max(Math.min(parseInt(limit, 10) || 15, 100), 1);

    const total = await RazorpayTransaction.countDocuments(filter);
    const totalPages = Math.max(Math.ceil(total / parsedLimit), 1);
    const safePage = Math.min(parsedPage, totalPages);

    const rows = await RazorpayTransaction.find(filter)
      .sort({ paid_at: -1, createdAt: -1 })
      .skip((safePage - 1) * parsedLimit)
      .limit(parsedLimit)
      .lean();

    const baseRowsForSummary = await RazorpayTransaction.find(baseFilterWithoutPurpose)
      .select('purpose amount status')
      .lean();

    const selectedPurposeLower = purpose && String(purpose).trim().toLowerCase() !== 'all'
      ? String(purpose).trim().toLowerCase()
      : '';
    const summaryRows = selectedPurposeLower
      ? baseRowsForSummary.filter(item => (String(item.purpose || '').trim() || 'General Payment').toLowerCase() === selectedPurposeLower)
      : baseRowsForSummary;

    const summary = computeTransactionSummary(summaryRows);
    const purpose_summary = computePurposeSummary(baseRowsForSummary);
    const purpose_options = purpose_summary.map(p => p.purpose);

    const { key_id, is_test_mode } = getRazorpayKeys();

    return res.status(200).json({
      status: 200,
      message: 'Razorpay transactions retrieved successfully',
      data: rows.map(formatTransaction),
      summary,
      purpose_summary,
      purpose_options,
      config: { key_id, is_test_mode },
      sync_status: syncStatus,
      pagination: {
        total,
        page: safePage,
        limit: parsedLimit,
        totalPages,
        hasPrevPage: safePage > 1,
        hasNextPage: safePage < totalPages
      }
    });
  } catch (error) {
    console.error('Razorpay getTransactions error:', error.message);
    return apiResponse(res, 500, error.message || 'Failed to retrieve Razorpay transactions');
  }
};

// GET /api/razorpay/my-transactions (Mobile App: Logged-in user's own transactions only)
const getMyTransactions = async (req, res) => {
  let syncStatus = { synced: false, error: null };

  try {
    if (!req.user) {
      return apiResponse(res, 401, 'Unauthorized: User not identified');
    }

    const ownershipConditions = buildUserOwnershipConditions(req.user);
    const {
      page = 1,
      limit = 15,
      purpose = ''
    } = req.query;
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const parsedLimit = Math.max(Math.min(parseInt(limit, 10) || 15, 100), 1);

    if (ownershipConditions.length === 0) {
      return res.status(200).json({
        status: 200,
        message: 'My Razorpay transactions retrieved successfully',
        data: [],
        summary: computeTransactionSummary([]),
        purpose_summary: [],
        purpose_options: [],
        sync_status: syncStatus,
        pagination: {
          total: 0,
          page: 1,
          limit: parsedLimit,
          totalPages: 1,
          hasPrevPage: false,
          hasNextPage: false
        }
      });
    }

    if (req.query.sync === 'true') {
      try {
        syncStatus = await syncPaymentsFromRazorpay(req.query.sync_count || 50);
      } catch (syncErr) {
        syncStatus = {
          synced: false,
          error: syncErr.response?.data?.error?.description || syncErr.message
        };
      }
    }

    const filter = buildTransactionFilter(req.query, [{ $or: ownershipConditions }]);
    const baseFilterWithoutPurpose = buildTransactionFilter(
      { ...req.query, purpose: '' },
      [{ $or: ownershipConditions }]
    );

    const total = await RazorpayTransaction.countDocuments(filter);
    const totalPages = Math.max(Math.ceil(total / parsedLimit), 1);
    const safePage = Math.min(parsedPage, totalPages);

    const rows = await RazorpayTransaction.find(filter)
      .sort({ paid_at: -1, createdAt: -1 })
      .skip((safePage - 1) * parsedLimit)
      .limit(parsedLimit)
      .lean();

    const baseRowsForSummary = await RazorpayTransaction.find(baseFilterWithoutPurpose)
      .select('purpose amount status')
      .lean();

    const selectedPurposeLower = purpose && String(purpose).trim().toLowerCase() !== 'all'
      ? String(purpose).trim().toLowerCase()
      : '';
    const summaryRows = selectedPurposeLower
      ? baseRowsForSummary.filter(item => (String(item.purpose || '').trim() || 'General Payment').toLowerCase() === selectedPurposeLower)
      : baseRowsForSummary;

    const summary = computeTransactionSummary(summaryRows);
    const purpose_summary = computePurposeSummary(baseRowsForSummary);
    const purpose_options = purpose_summary.map(p => p.purpose);

    return res.status(200).json({
      status: 200,
      message: 'My Razorpay transactions retrieved successfully',
      data: rows.map(formatTransaction),
      summary,
      purpose_summary,
      purpose_options,
      sync_status: syncStatus,
      pagination: {
        total,
        page: safePage,
        limit: parsedLimit,
        totalPages,
        hasPrevPage: safePage > 1,
        hasNextPage: safePage < totalPages
      }
    });
  } catch (error) {
    console.error('Razorpay getMyTransactions error:', error.message);
    return apiResponse(res, 500, error.message || 'Failed to retrieve your Razorpay transactions');
  }
};

// GET /api/razorpay/my-transactions/:id (Mobile App: Logged-in user's single transaction)
const getMyTransactionById = async (req, res) => {
  try {
    if (!req.user) {
      return apiResponse(res, 401, 'Unauthorized: User not identified');
    }

    const ownershipConditions = buildUserOwnershipConditions(req.user);
    if (ownershipConditions.length === 0) {
      return apiResponse(res, 404, 'Transaction not found');
    }

    const { id } = req.params;
    const idConditions = [
      { id },
      { razorpay_payment_id: id },
      { razorpay_order_id: id }
    ];
    if (mongoose.isValidObjectId(id)) {
      idConditions.push({ _id: id });
    }

    const tx = await RazorpayTransaction.findOne({
      $and: [
        { $or: idConditions },
        { $or: ownershipConditions }
      ]
    });

    if (!tx) {
      return apiResponse(res, 404, 'Transaction not found');
    }

    if (tx.razorpay_payment_id) {
      try {
        const client = createRazorpayClient();
        const paymentRes = await client.get(`/payments/${tx.razorpay_payment_id}`);
        if (paymentRes.data) {
          Object.assign(tx, buildPaymentFields(paymentRes.data, tx));
          await tx.save();
        }
      } catch (err) {
        // Keep stored transaction if Razorpay live refresh fails
      }
    }

    return apiResponse(res, 200, 'Transaction retrieved successfully', formatTransaction(tx));
  } catch (error) {
    return apiResponse(res, 500, error.message || 'Failed to retrieve transaction');
  }
};

// GET /api/razorpay/transactions/:id
const getTransactionById = async (req, res) => {
  try {
    const { id } = req.params;
    const conditions = [
      { id },
      { razorpay_payment_id: id },
      { razorpay_order_id: id }
    ];
    if (mongoose.isValidObjectId(id)) {
      conditions.push({ _id: id });
    }

    const tx = await RazorpayTransaction.findOne({ $or: conditions });
    if (!tx) {
      return apiResponse(res, 404, 'Transaction not found');
    }

    if (tx.razorpay_payment_id) {
      try {
        const client = createRazorpayClient();
        const paymentRes = await client.get(`/payments/${tx.razorpay_payment_id}`);
        if (paymentRes.data) {
          Object.assign(tx, buildPaymentFields(paymentRes.data, tx));
          await tx.save();
        }
      } catch (err) {
        // Keep stored transaction if Razorpay live refresh fails
      }
    }

    return apiResponse(res, 200, 'Transaction retrieved successfully', formatTransaction(tx));
  } catch (error) {
    return apiResponse(res, 500, error.message || 'Failed to retrieve transaction');
  }
};

module.exports = {
  getConfig,
  createOrder,
  verifyPayment,
  recordFailedPayment,
  syncTransactions,
  getTransactions,
  getTransactionById,
  getMyTransactions,
  getMyTransactionById
};
