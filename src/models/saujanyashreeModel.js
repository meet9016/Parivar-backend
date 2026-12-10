const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');

const saujanyashreeSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    },
    image: {
      type: String,
      required: [true, 'Image is required'],
      trim: true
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

module.exports = createTenantProxy('Saujanyashree', saujanyashreeSchema);
