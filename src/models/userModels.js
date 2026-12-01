const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  member_id: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  parent_member_id: {
    type: String, // Links to a primary member's member_id to represent family hierarchy
    default: null,
    index: true
  },
  first_name: {
    type: String,
    required: [true, 'First name is required'],
    trim: true
  },
  middle_name: {
    type: String,
    trim: true
  },
  last_name: {
    type: String,
    trim: true
  },
  peta_jati: {
    type: String,
    trim: true,
    default: ''
  },
  email: {
    type: String,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    default: "12345" // Fallback password
  },
  number: {
    type: String,
    required: [true, 'Primary phone number is required'],
    trim: true,
    index: true // Multiple members can share the same login phone number
  },
  gender: {
    type: String,
    enum: ['Male', 'Female', 'Other', ''],
    default: ''
  },
  dob: {
    type: Date
  },
  anniversary: {
    type: Date
  },
  blood_group: {
    type: String,
    trim: true
  },

  is_committee: {
    type: Boolean,
    default: false,
    index: true
  },
  committee_role: {
    type: String,
    default: '',
    trim: true
  },
  role_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Role',
    default: null,
    index: true
  },
  profile_image: {
    type: String,
    default: ''
  },
  pincode: {
    type: String,
    default: '',
    trim: true
  },
  country_id: {
    type: String,
    default: ''
  },
  country: {
    type: String,
    default: '',
    trim: true
  },
  state_id: {
    type: String,
    default: ''
  },
  state: {
    type: String,
    default: '',
    trim: true
  },
  city_id: {
    type: String,
    default: ''
  },
  city: {
    type: String,
    default: '',
    trim: true
  },
  address: {
    type: String,
    default: '',
    trim: true
  },
  family_head: {
    id: {
      type: mongoose.Schema.Types.Mixed,
      ref: 'User',
      index: true
    },
    name: { type: String, default: '' }
  },
  relation: {
    type: String,
    default: 'Self', // 'Self', 'Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', etc.
    trim: true
  },
  familyHead: {
    type: Boolean,
    default: false,
    index: true
  },

  parent_id: {
    type: String,
    default: null,
    index: true
  },

  district_id: {
    type: String,
    default: ''
  },
  district: {
    type: String,
    default: '',
    trim: true
  },
  taluka_id: {
    type: String,
    default: ''
  },
  taluka: {
    type: String,
    default: '',
    trim: true
  },
  village_id: {
    type: String,
    default: ''
  },
  village: {
    type: String,
    default: '',
    trim: true
  },
  patti_para_pargana: {
    type: String,
    default: '',
    trim: true
  },
  image: {
    type: String,
    default: ''
  },
  occupation: {
    type: String,
    default: ''
  },
  occupation_type: {
    type: String,
    default: ''
  },
  occupation_details: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({})
  },
  documents: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({})
  },
  registration_step: {
    type: Number,
    default: 1
  },
  registration_status: {
    type: String,
    default: 'in_progress',
    enum: ['in_progress', 'pending_review', 'approved', 'rejected', 'needs_correction']
  },
  father_husband_name: {
    type: String,
    default: ''
  },
  marital_status: {
    type: String,
    default: ''
  },
  rejection_reason: {
    type: String,
    default: ''
  },
  correction_remarks: {
    type: String,
    default: ''
  },
  status: {
    type: Number,
    default: 0,
    index: true
  },
  fcm: {
    type: String,
    default: ''
  },
  fcm_token: {
    type: String,
    default: ''
  },
  otp: { type: String, default: null },
  otp_expiry: { type: Date, default: null },
  otp_last_sent: { type: Date, default: null },
  otp_count: { type: Number, default: 0 },
  otp_reset_day: { type: Date, default: null },
  birthday_notification_year: { type: Number, default: null, index: true },
  anniversary_notification_year: { type: Number, default: null, index: true }
}, {
  timestamps: true,
  strict: false, id: false
});


// Pre-save hook to hash password if it was modified
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Method to compare passwords
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

const { createTenantProxy } = require('../utils/tenantContext');
module.exports = createTenantProxy('User', userSchema);
