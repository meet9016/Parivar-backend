const mongoose = require('mongoose');

const trustMemberSchema = new mongoose.Schema(
  {
    trust_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Trust',
      index: true
    },
    trust_name: {
      type: String,
      default: ''
    },
    role_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Role',
      index: true
    },
    member_id: {
      type: String,
      default: '',
      index: true
    },
    card_number: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true
    },
    name: {
      type: String,
      required: [true, 'Member name is required'],
      trim: true
    },
    gujarati_name: {
      type: String,
      trim: true,
      default: ''
    },
    photo: {
      type: String,
      default: ''
    },
    mobile: {
      type: String,
      required: [true, 'Mobile number is required'],
      trim: true
    },
    email: {
      type: String,
      trim: true,
      default: ''
    },
    designation: {
      type: String,
      required: [true, 'Designation / Role is required'],
      trim: true
    },
    gujarati_designation: {
      type: String,
      trim: true,
      default: ''
    },
    level: {
      type: String,
      enum: ['national', 'state', 'district', 'taluka', 'village'],
      required: [true, 'Level is required'],
      index: true
    },
    level_label: {
      type: String,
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
    address: {
      type: String,
      trim: true,
      default: ''
    },
    blood_group: {
      type: String,
      default: ''
    },
    term_start: {
      type: Date,
      default: Date.now
    },
    term_end: {
      type: Date
    },
    tenure_status: {
      type: String,
      enum: ['active', 'completed', 'replaced'],
      default: 'active',
      index: true
    },
    is_mobile_public: {
      type: Boolean,
      default: true
    },
    is_verified: {
      type: Boolean,
      default: true
    },
    notes: {
      type: String,
      default: ''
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

module.exports = mongoose.model('TrustMember', trustMemberSchema);

