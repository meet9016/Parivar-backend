const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');

const mandirSchema = new mongoose.Schema(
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
    state_id: {
      type: String,
      default: '',
      trim: true,
      index: true
    },
    state_name: {
      type: String,
      default: '',
      trim: true
    },
    district_id: {
      type: String,
      default: '',
      trim: true,
      index: true
    },
    district_name: {
      type: String,
      default: '',
      trim: true
    },
    city_id: {
      type: String,
      default: '',
      trim: true,
      index: true
    },
    city_name: {
      type: String,
      default: '',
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

module.exports = createTenantProxy('Mandir', mandirSchema);
