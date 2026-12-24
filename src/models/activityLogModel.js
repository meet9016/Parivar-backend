const mongoose = require('mongoose');
const { createTenantProxy } = require('../utils/tenantContext');

const activityLogSchema = new mongoose.Schema({
  action: {
    type: String,
    enum: ['LOGIN', 'LOGOUT', 'UPDATE', 'DELETE'],
    required: true,
    index: true
  },
  status: {
    type: String,
    enum: ['ACTIVE', 'LOGGED_OUT', 'UPDATED', 'DELETED'],
    default: 'UPDATED',
    index: true
  },
  // Actor (who performed the login / logout / delete)
  user_id: {
    type: String,
    default: '',
    index: true
  },
  user_name: {
    type: String,
    default: ''
  },
  user_email: {
    type: String,
    default: '',
    index: true
  },
  user_number: {
    type: String,
    default: ''
  },
  user_role: {
    type: String,
    default: ''
  },
  user_type: {
    type: String,
    default: '' // 'admin' | 'committee' | 'member'
  },
  session_id: {
    type: String,
    default: '',
    index: true
  },
  // Record details (especially for DELETE)
  module: {
    type: String,
    default: 'Auth',
    index: true
  },
  record_id: {
    type: String,
    default: ''
  },
  record_name: {
    type: String,
    default: ''
  },
  description: {
    type: String,
    default: ''
  },
  deleted_data: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  changed_fields: {
    type: [String],
    default: []
  },
  // Readable IST date & time
  date: {
    type: String,
    default: ''
  },
  time: {
    type: String,
    default: ''
  },
  logout_at: {
    type: Date,
    default: null
  },
  logout_date: {
    type: String,
    default: ''
  },
  logout_time: {
    type: String,
    default: ''
  },
  // Request metadata
  ip_address: {
    type: String,
    default: ''
  },
  user_agent: {
    type: String,
    default: ''
  },
  method: {
    type: String,
    default: ''
  },
  path: {
    type: String,
    default: ''
  },
  timestamp: {
    type: Date,
    default: Date.now,
    index: true
  }
}, {
  timestamps: true
});

activityLogSchema.index({ timestamp: -1 });
activityLogSchema.index({ action: 1, timestamp: -1 });
activityLogSchema.index({ action: 1, status: 1, timestamp: -1 });

module.exports = createTenantProxy('ActivityLog', activityLogSchema);
