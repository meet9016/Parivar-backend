const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');
const { ALL_PERMISSION_KEYS } = require('../config/permissions');

const roleSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Role name is required'],
    trim: true
  },
  role_type: {
    type: String,
    enum: ['general', 'trust'],
    default: 'general',
    index: true
  },
  is_trust_role: {
    type: Boolean,
    default: false,
    index: true
  },
  village_id: {
    type: String,
    default: '',
    trim: true
  },
  village_name: {
    type: String,
    default: '',
    trim: true
  },
  team: {
    type: String,
    default: '',
    trim: true
  },
  team_name: {
    type: String,
    default: '',
    trim: true
  },
  designation: {
    type: String,
    default: '',
    trim: true
  },
  designations: {
    type: [String],
    default: []
  },
  members: {
    type: [
      {
        designation: { type: String, trim: true, default: '' },
        user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        member_id: { type: String, trim: true, default: '' },
        name: { type: String, trim: true, default: '' },
        mobile: { type: String, trim: true, default: '' }
      }
    ],
    default: []
  },
  description: {
    type: String,
    default: '',
    trim: true
  },
  permissions: {
    type: [String],
    default: [],
    validate: {
      validator: (values) => values.every((value) => ALL_PERMISSION_KEYS.includes(value)),
      message: 'Role contains an invalid permission'
    }
  },
  status: {
    type: Number,
    default: 1
  }
}, {
  timestamps: true,
  strict: false, id: false
});


module.exports = createTenantProxy('Role', roleSchema);
