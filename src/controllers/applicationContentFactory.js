const mongoose = require('mongoose');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const isObjectId = (id) => mongoose.isValidObjectId(id);

const imageFromRequest = (req, fallback = '') => {
  if (req.file) return `/uploads/${req.file.filename}`;
  if (req.body.remove_image === 'true' || req.body.remove_image === true) return '';
  if (req.body.image !== undefined) return req.body.image || '';
  if (req.body.img !== undefined) return req.body.img || '';
  return fallback || '';
};

const createApplicationContentController = (Model, label = 'Record') => {
  const findByIdOrKey = (id) =>
    Model.findOne({
      $or: [
        ...(isObjectId(id) ? [{ _id: id }] : []),
        { id: String(id) }
      ]
    });

  const formatDoc = (req, item = {}) => {
    if (!item) return null;
    const doc = item.toObject ? item.toObject() : item;
    const imageVal = doc.image || doc.img || '';
    return {
      _id: String(doc._id),
      id: String(doc._id),
      title: doc.title || '',
      description: doc.description || '',
      image: publicUrl(req, imageVal),
      status: Number(doc.status ?? 1),
      createdAt: doc.createdAt || '',
      updatedAt: doc.updatedAt || ''
    };
  };

  const getList = async (req, res) => {
    try {
      const { data, pagination } = await queryHelper(Model, req.query, {
        searchFields: ['title', 'description'],
        filterFields: ['status'],
        defaultSort: { createdAt: -1 }
      });
      return apiResponse(
        res,
        200,
        `${label} retrieved successfully`,
        data.map((item) => formatDoc(req, item)),
        pagination
      );
    } catch (error) {
      return apiResponse(res, 500, `Error retrieving ${label} records`, { error: error.message });
    }
  };

  const getById = async (req, res) => {
    try {
      const doc = await findByIdOrKey(req.params.id).lean();
      if (!doc) {
        return apiResponse(res, 404, `${label} record not found`);
      }
      return apiResponse(res, 200, `${label} retrieved successfully`, formatDoc(req, doc));
    } catch (error) {
      return apiResponse(res, 500, `Error retrieving ${label} record`, { error: error.message });
    }
  };

  const save = async (req, res) => {
    try {
      const { id } = req.params;
      const isEdit = Boolean(id);
      const existing = isEdit ? await findByIdOrKey(id) : null;

      if (isEdit && !existing) {
        return apiResponse(res, 404, `${label} record not found`);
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
      const status = req.body.status !== undefined
        ? Number(req.body.status)
        : (existing ? Number(existing.status ?? 1) : 1);

      if (existing) {
        existing.title = title;
        existing.description = description;
        existing.image = image;
        existing.status = status;
        await existing.save();
        return apiResponse(res, 200, `${label} updated successfully`, formatDoc(req, existing));
      }

      const created = await Model.create({
        title,
        description,
        image,
        status
      });

      return apiResponse(res, 201, `${label} added successfully`, formatDoc(req, created));
    } catch (error) {
      return apiResponse(res, 400, error.message || `Error saving ${label} record`);
    }
  };

  const remove = async (req, res) => {
    try {
      const existing = await findByIdOrKey(req.params.id);
      if (!existing) {
        return apiResponse(res, 404, `${label} record not found`);
      }

      await Model.deleteOne({ _id: existing._id });
      return apiResponse(res, 200, `${label} deleted successfully`);
    } catch (error) {
      return apiResponse(res, 500, `Error deleting ${label} record`, { error: error.message });
    }
  };

  return { getList, getById, save, remove };
};

module.exports = createApplicationContentController;
