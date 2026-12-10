const mongoose = require('mongoose');
const Saujanyashree = require('../models/saujanyashreeModel');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const isObjectId = (id) => mongoose.isValidObjectId(id);

const findByIdOrKey = (id) =>
  Saujanyashree.findOne({
    $or: [
      ...(isObjectId(id) ? [{ _id: id }] : []),
      { id: String(id) }
    ]
  });

const extractImagesFromRequest = (req) => {
  const list = [];
  if (req.file) {
    list.push(`/uploads/${req.file.filename}`);
  }
  const pushVal = (val) => {
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach((v) => {
        if (v && typeof v === 'string' && v.trim()) list.push(v.trim());
      });
    } else if (typeof val === 'string' && val.trim()) {
      list.push(val.trim());
    }
  };
  pushVal(req.body.images);
  pushVal(req.body.image);
  pushVal(req.body.img);
  return [...new Set(list)];
};

const formatSaujanyashree = (req, item = {}) => {
  if (!item) return null;
  const doc = item.toObject ? item.toObject() : item;
  const imgVal = doc.image || doc.img || '';
  return {
    _id: String(doc._id),
    id: String(doc._id),
    image: publicUrl(req, imgVal),
    status: Number(doc.status ?? 1),
    createdAt: doc.createdAt || '',
    updatedAt: doc.updatedAt || ''
  };
};

const getSaujanyashreeList = async (req, res) => {
  try {
    const { data, pagination } = await queryHelper(Saujanyashree, req.query, {
      filterFields: ['status'],
      defaultSort: { createdAt: -1 }
    });
    return apiResponse(
      res,
      200,
      'Saujanyashree retrieved successfully',
      data.map((item) => formatSaujanyashree(req, item)),
      pagination
    );
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Saujanyashree records', { error: error.message });
  }
};

const getSaujanyashreeById = async (req, res) => {
  try {
    const doc = await findByIdOrKey(req.params.id).lean();
    if (!doc) {
      return apiResponse(res, 404, 'Saujanyashree record not found');
    }
    return apiResponse(res, 200, 'Saujanyashree retrieved successfully', formatSaujanyashree(req, doc));
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving Saujanyashree record', { error: error.message });
  }
};

const saveSaujanyashree = async (req, res) => {
  try {
    const { id } = req.params;
    const isEdit = Boolean(id);
    const existing = isEdit ? await findByIdOrKey(id) : null;

    if (isEdit && !existing) {
      return apiResponse(res, 404, 'Saujanyashree record not found');
    }

    const uploadedImages = extractImagesFromRequest(req);
    const status = req.body.status !== undefined
      ? Number(req.body.status)
      : (existing ? Number(existing.status ?? 1) : 1);

    if (existing) {
      if (req.body.remove_image === 'true' || req.body.remove_image === true) {
        return apiResponse(res, 400, 'Image is required');
      }
      if (uploadedImages.length > 0) {
        existing.image = uploadedImages[0];
      }
      existing.status = status;
      await existing.save();
      return apiResponse(res, 200, 'Saujanyashree updated successfully', formatSaujanyashree(req, existing));
    }

    if (uploadedImages.length === 0) {
      return apiResponse(res, 400, 'Image is required');
    }

    if (uploadedImages.length === 1) {
      const created = await Saujanyashree.create({
        image: uploadedImages[0],
        status
      });
      return apiResponse(res, 201, 'Saujanyashree added successfully', formatSaujanyashree(req, created));
    }

    const createdDocs = await Saujanyashree.insertMany(
      uploadedImages.map((imgPath) => ({
        image: imgPath,
        status
      }))
    );
    return apiResponse(
      res,
      201,
      `${createdDocs.length} Saujanyashree images added successfully`,
      createdDocs.map((doc) => formatSaujanyashree(req, doc))
    );
  } catch (error) {
    return apiResponse(res, 400, error.message || 'Error saving Saujanyashree record');
  }
};

const deleteSaujanyashree = async (req, res) => {
  try {
    const existing = await findByIdOrKey(req.params.id);
    if (!existing) {
      return apiResponse(res, 404, 'Saujanyashree record not found');
    }

    await Saujanyashree.deleteOne({ _id: existing._id });
    return apiResponse(res, 200, 'Saujanyashree deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting Saujanyashree record', { error: error.message });
  }
};

module.exports = {
  getSaujanyashreeList,
  getSaujanyashreeById,
  saveSaujanyashree,
  deleteSaujanyashree
};
