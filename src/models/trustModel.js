const mongoose = require('mongoose');

const trustSchema = new mongoose.Schema(
  {
    trust_name: {
      type: String,
      required: [true, 'Trust name is required'],
      trim: true
    },
    registration_number: {
      type: String,
      required: [true, 'Registration number is required'],
      trim: true,
      index: true
    },
    registration_date: {
      type: Date
    },
    trust_type: {
      type: String,
      default: 'Charitable Trust',
      trim: true
    },
    jurisdiction: {
      type: String,
      enum: ['national', 'state', 'district', 'other'],
      default: 'national'
    },
    jurisdiction_label: {
      type: String,
      default: 'National (All India)'
    },
    purpose: {
      type: String,
      trim: true,
      default: ''
    },
    head_office_address: {
      type: String,
      trim: true,
      default: ''
    },
    state_id: {
      type: String,
      default: ''
    },
    state_name: {
      type: String,
      default: ''
    },
    district_id: {
      type: String,
      default: ''
    },
    district_name: {
      type: String,
      default: ''
    },
    taluka_id: {
      type: String,
      default: ''
    },
    taluka_name: {
      type: String,
      default: ''
    },
    village_id: {
      type: String,
      default: ''
    },
    village_name: {
      type: String,
      default: ''
    },
    pincode: {
      type: String,
      default: ''
    },
    contact_number: {
      type: String,
      trim: true,
      default: ''
    },
    contact_email: {
      type: String,
      trim: true,
      default: ''
    },
    website: {
      type: String,
      trim: true,
      default: ''
    },
    bank_name: {
      type: String,
      trim: true,
      default: ''
    },
    account_name: {
      type: String,
      trim: true,
      default: ''
    },
    account_number: {
      type: String,
      trim: true,
      default: ''
    },
    ifsc_code: {
      type: String,
      trim: true,
      default: ''
    },
    branch: {
      type: String,
      trim: true,
      default: ''
    },
    upi_id: {
      type: String,
      trim: true,
      default: ''
    },
    qr_code: {
      type: String,
      default: ''
    },
    logo: {
      type: String,
      default: ''
    },
    certificate_doc: {
      type: String,
      default: ''
    },
    other_docs: [
      {
        name: { type: String, default: '' },
        url: { type: String, default: '' },
        uploaded_at: { type: Date, default: Date.now }
      }
    ],
    is_verified: {
      type: Boolean,
      default: true
    },
    status: {
      type: Number,
      default: 1
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('Trust', trustSchema);

