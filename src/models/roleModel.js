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
