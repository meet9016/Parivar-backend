const { createTenantProxy } = require('../utils/tenantContext');
const mongoose = require('mongoose');

const amaraHeroSchema = new mongoose.Schema(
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
    category: {
      type: String,
      default: '',
      trim: true,
      index: true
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

module.exports = createTenantProxy('AmaraHero', amaraHeroSchema);
