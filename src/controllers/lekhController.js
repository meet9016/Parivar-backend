const mongoose = require('mongoose');
const Lekh = require('../models/lekhModel');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const isObjectId = (id) => mongoose.isValidObjectId(id);

const findLekh = (id) =>
  Lekh.findOne({
    $or: [
      ...(isObjectId(id) ? [{ _id: id }] : []),
      { id: String(id) }
    ]
  });

const imageFromRequest = (req, fallback = '') => {
  if (req.file) return `/uploads/${req.file.filename}`;
  if (req.body.remove_image === 'true' || req.body.remove_image === true) return '';
  if (req.body.image !== undefined) return req.body.image || '';
  if (req.body.img !== undefined) return req.body.img || '';
  return fallback || '';
};

const formatLekh = (req, item = {}) => {
  if (!item) return null;
  const doc = item.toObject ? item.toObject() : item;
  const imageVal = doc.image || doc.img || '';
  return {
    _id: String(doc._id),
    id: String(doc._id),
    title: doc.title || '',
    description: doc.description || '',
    category: doc.category || '',
    image: publicUrl(req, imageVal),
    status: Number(doc.status ?? 1),
    createdAt: doc.createdAt || '',
    updatedAt: doc.updatedAt || ''
  };
};

const getLekhList = async (req, res) => {
  try {
    const baseQuery = {};
    if (req.query.category && String(req.query.category).trim().toLowerCase() !== 'all') {
      const cat = String(req.query.category).trim();
      const escaped = cat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      baseQuery.category = new RegExp(`^${escaped}$`, 'i');
    }

    const { data, pagination } = await queryHelper(Lekh, req.query, {
      baseQuery,
      searchFields: ['title', 'description', 'category'],
      filterFields: ['status'],
      defaultSort: { createdAt: -1 }
    });

    return apiResponse(
      res,
      200,
      'Lekh retrieved successfully',
      data.map((item) => formatLekh(req, item)),
      pagination
    );
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Lekh records', { error: error.message });
  }
};

const getLekhById = async (req, res) => {
  try {
    const doc = await findLekh(req.params.id).lean();
    if (!doc) {
      return apiResponse(res, 404, 'Lekh record not found');
    }
    return apiResponse(res, 200, 'Lekh retrieved successfully', formatLekh(req, doc));
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Lekh record', { error: error.message });
  }
};

const saveLekh = async (req, res) => {
  try {
    const { id } = req.params;
    const isEdit = Boolean(id);
    const existing = isEdit ? await findLekh(id) : null;

    if (isEdit && !existing) {
      return apiResponse(res, 404, 'Lekh record not found');
    }

    const title = req.body.title !== undefined
      ? String(req.body.title).trim()
      : (existing ? existing.title : '');

    if (!title) {
      return apiResponse(res, 400, 'Title is required');
    }

    const description = req.body.description !== undefined
      ? String(req.body.description)
      : (existing ? existing.description || '' : '');

    const category = req.body.category !== undefined
      ? String(req.body.category || '').trim().toLowerCase()
      : (existing ? existing.category || '' : '');

    const image = imageFromRequest(req, existing ? existing.image || '' : '');
    const status = req.body.status !== undefined
      ? Number(req.body.status)
      : (existing ? Number(existing.status ?? 1) : 1);

    if (existing) {
      existing.title = title;
      existing.description = description;
      existing.category = category;
      existing.image = image;
      existing.status = status;
      await existing.save();
      return apiResponse(res, 200, 'Lekh updated successfully', formatLekh(req, existing));
    }

    const created = await Lekh.create({
      title,
      description,
      category,
      image,
      status
    });

    return apiResponse(res, 201, 'Lekh added successfully', formatLekh(req, created));
  } catch (error) {
    return apiResponse(res, 400, error.message || 'Error saving Lekh record');
  }
};

const deleteLekh = async (req, res) => {
  try {
    const existing = await findLekh(req.params.id);
    if (!existing) {
      return apiResponse(res, 404, 'Lekh record not found');
    }

    await Lekh.deleteOne({ _id: existing._id });
    return apiResponse(res, 200, 'Lekh deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting Lekh record', { error: error.message });
  }
};

module.exports = {
  getLekhList,
  getLekhById,
  saveLekh,
  deleteLekh
};
