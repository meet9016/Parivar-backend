const mongoose = require('mongoose');
const Mandir = require('../models/mandirModel');
const State = require('../models/stateModel');
const Master = require('../models/masterModel');
const City = require('../models/cityModel');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const isObjectId = (id) => mongoose.isValidObjectId(id);

const findMandir = (id) =>
  Mandir.findOne({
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

const resolveMasterName = async (Model, idValue, keys = ['name'], extraFilter = {}) => {
  if (!idValue) return '';
  const strId = String(idValue).trim();
  if (!strId) return '';
  try {
    const doc = await Model.findOne({
      ...extraFilter,
      $or: [
        ...(isObjectId(strId) ? [{ _id: strId }] : []),
        { id: strId }
      ]
    }).lean();
    if (!doc) return '';
    return keys.map((k) => doc[k]).find(Boolean) || doc.name || '';
  } catch (_) {
    return '';
  }
};

const formatMandir = (req, item = {}) => {
  if (!item) return null;
  const doc = item.toObject ? item.toObject() : item;
  const imageVal = doc.image || doc.img || '';
  return {
    _id: String(doc._id),
    id: String(doc._id),
    title: doc.title || '',
    description: doc.description || '',
    image: publicUrl(req, imageVal),
    state_id: doc.state_id || '',
    state_name: doc.state_name || '',
    district_id: doc.district_id || '',
    district_name: doc.district_name || '',
    city_id: doc.city_id || '',
    city_name: doc.city_name || '',
    status: Number(doc.status ?? 1),
    createdAt: doc.createdAt || '',
    updatedAt: doc.updatedAt || ''
  };
};

const getMandirList = async (req, res) => {
  try {
    const baseQuery = {};
    if (req.query.state_id) baseQuery.state_id = String(req.query.state_id).trim();
    if (req.query.district_id) baseQuery.district_id = String(req.query.district_id).trim();
    if (req.query.city_id) baseQuery.city_id = String(req.query.city_id).trim();
    if (req.query.state_name) baseQuery.state_name = String(req.query.state_name).trim();
    if (req.query.district_name) baseQuery.district_name = String(req.query.district_name).trim();
    if (req.query.city_name) baseQuery.city_name = String(req.query.city_name).trim();

    const { data, pagination } = await queryHelper(Mandir, req.query, {
      baseQuery,
      searchFields: ['title', 'description', 'state_name', 'district_name', 'city_name'],
      filterFields: ['status'],
      defaultSort: { createdAt: -1 }
    });

    return apiResponse(
      res,
      200,
      'Mandir retrieved successfully',
      data.map((item) => formatMandir(req, item)),
      pagination
    );
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Mandir records', { error: error.message });
  }
};

const getMandirById = async (req, res) => {
  try {
    const doc = await findMandir(req.params.id).lean();
    if (!doc) {
      return apiResponse(res, 404, 'Mandir record not found');
    }
    return apiResponse(res, 200, 'Mandir retrieved successfully', formatMandir(req, doc));
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Mandir record', { error: error.message });
  }
};

const saveMandir = async (req, res) => {
  try {
    const { id } = req.params;
    const isEdit = Boolean(id);
    const existing = isEdit ? await findMandir(id) : null;

    if (isEdit && !existing) {
      return apiResponse(res, 404, 'Mandir record not found');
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

    const image = imageFromRequest(req, existing ? existing.image || '' : '');

    const state_id = req.body.state_id !== undefined
      ? String(req.body.state_id || '').trim()
      : (existing ? existing.state_id || '' : '');
    let state_name = req.body.state_name !== undefined
      ? String(req.body.state_name || '').trim()
      : (existing ? existing.state_name || '' : '');
    if (state_id && !state_name) {
      state_name = await resolveMasterName(State, state_id, ['state', 'name']);
    }

    const district_id = req.body.district_id !== undefined
      ? String(req.body.district_id || '').trim()
      : (existing ? existing.district_id || '' : '');
    let district_name = req.body.district_name !== undefined
      ? String(req.body.district_name || '').trim()
      : (existing ? existing.district_name || '' : '');
    if (district_id && !district_name) {
      district_name = await resolveMasterName(Master, district_id, ['name'], { type: 'district' });
    }

    const city_id = req.body.city_id !== undefined
      ? String(req.body.city_id || '').trim()
      : (existing ? existing.city_id || '' : '');
    let city_name = req.body.city_name !== undefined
      ? String(req.body.city_name || '').trim()
      : (existing ? existing.city_name || '' : '');
    if (city_id && !city_name) {
      city_name = await resolveMasterName(City, city_id, ['city', 'name']);
    }

    const status = req.body.status !== undefined
      ? Number(req.body.status)
      : (existing ? Number(existing.status ?? 1) : 1);

    if (existing) {
      existing.title = title;
      existing.description = description;
      existing.image = image;
      existing.state_id = state_id;
      existing.state_name = state_name;
      existing.district_id = district_id;
      existing.district_name = district_name;
      existing.city_id = city_id;
      existing.city_name = city_name;
      existing.status = status;
      await existing.save();
      return apiResponse(res, 200, 'Mandir updated successfully', formatMandir(req, existing));
    }

    const created = await Mandir.create({
      title,
      description,
      image,
      state_id,
      state_name,
      district_id,
      district_name,
      city_id,
      city_name,
      status
    });

    return apiResponse(res, 201, 'Mandir added successfully', formatMandir(req, created));
  } catch (error) {
    return apiResponse(res, 400, error.message || 'Error saving Mandir record');
  }
};

const deleteMandir = async (req, res) => {
  try {
    const existing = await findMandir(req.params.id);
    if (!existing) {
      return apiResponse(res, 404, 'Mandir record not found');
    }

    await Mandir.deleteOne({ _id: existing._id });
    return apiResponse(res, 200, 'Mandir deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting Mandir record', { error: error.message });
  }
};

module.exports = {
  getMandirList,
  getMandirById,
  saveMandir,
  deleteMandir
};
