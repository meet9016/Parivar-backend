const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');

const shubhechhaSandeshSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true
    },
    description: {
      type: String,
      default: ''
    },
    image: {
      type: String,
      default: ''
    },
    status: {
      type: Number,
      default: 1
    }
  },
  {
    timestamps: true,
    strict: false,
    id: false
  }
);

module.exports = createTenantProxy('ShubhechhaSandesh', shubhechhaSandeshSchema);
