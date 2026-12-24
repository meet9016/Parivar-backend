const mongoose = require('mongoose');
const { logDeleteActivity, logUpdateActivity } = require('../utils/activityLogger');
const GalleryCategory = require('../models/galleryCategoryModel');
const Banner = require('../models/bannerModel');
const BusinessCategory = require('../models/businessCategoryModel');
const Country = require('../models/countryModel');
const State = require('../models/stateModel');
const City = require('../models/cityModel');
const Master = require('../models/masterModel');
const StandardLevel = require('../models/standardLevelModel');
const DiniTalim = require('../models/diniTalimModel');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const isObjectId = (id) => mongoose.isValidObjectId(id);

const nextPublicId = async (Model, prefix = '') => {
  const count = await Model.countDocuments();
  return `${prefix}${Date.now()}${count}`;
};

const findById = (Model, id, extraQuery = {}) => Model.findOne({
  ...extraQuery,
  $or: [
    { id: String(id) },
    ...(isObjectId(id) ? [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] : [])
  ]
});

const imageFromRequest = (req, fallback = '') => {
  if (req.file) return `/uploads/${req.file.filename}`;
  if (Array.isArray(req.body.images) && req.body.images[0]) return req.body.images[0];
  return req.body.image || req.body.image_url || fallback || '';
};

const listContent = (Model, formatter, label) => async (req, res) => {
  try {
    const { data, pagination } = await queryHelper(Model, req.query, {
      searchFields: ['title', 'subtitle', 'name', 'email', 'phone', 'subject', 'message', 'category', 'year'],
      filterFields: ['status', 'category', 'year']
    });
    return apiResponse(res, 200, `${label} retrieved successfully`, data.map((row) => formatter(req, row)), pagination);
  } catch (error) {
    return apiResponse(res, 500, `Error retrieving ${label.toLowerCase()}`, { error: error.message });
  }
};

const deleteContent = (Model, label,) => async (req, res) => {
  try {
    const existing = await findById(Model, req.params.id);
    if (!existing) return apiResponse(res, 404, `${label} not found`);
    const snapshot = existing.toObject ? existing.toObject() : existing;
    await existing.deleteOne();
    await logDeleteActivity({
      req,
      module: label,
      recordId: existing._id,
      recordName: snapshot.title || snapshot.name || snapshot.label || snapshot.category || '',
      deletedData: snapshot
    });
    return apiResponse(res, 200, `${label} deleted successfully`);
  } catch (error) {
    return apiResponse(res, 500, `Error deleting ${label.toLowerCase()}`, { error: error.message });
  }
};





const galleryPayload = (req, existing = {}) => {
  return {
    ...req.body,

    image: imageFromRequest(req, existing.image),
    category: req.body.category || req.body.event_category || existing.category || 'General',
    year: req.body.year || existing.year || ''
  };
};

const bannerPayload = (req, existing = {}) => ({
  ...req.body,
  title: req.body.title || existing.title || '',
  subtitle: req.body.subtitle || existing.subtitle || '',
  image: imageFromRequest(req, existing.image),
  link: req.body.link || existing.link || ''
});

const saveContent = (Model, payloadBuilder, formatter, label, prefix) => async (req, res) => {
  try {
    const existing = req.params.id ? await findById(Model, req.params.id) : null;
    const payload = payloadBuilder(req, existing || {});
    if (!payload.title && ['Event', 'Festival', 'Gallery'].includes(label)) {
      return apiResponse(res, 400, `${label} title is required`);
    }
    if (!payload.description && ['Event', 'Festival'].includes(label)) {
      return apiResponse(res, 400, `${label} description is required`);
    }
    const hasGalleryImages = Array.isArray(req.body.images) && req.body.images.length > 0;
    if (!payload.image && label === 'Gallery' && !hasGalleryImages) {
      return apiResponse(res, 400, 'Gallery image is required');
    }
    if (label === 'Gallery' && !existing && hasGalleryImages) {
      const docs = await Promise.all(req.body.images.map(async (image, index) => {
        const doc = new Model();
        if (!doc.id) doc.id = await nextPublicId(Model, `${prefix}${index}_`);
        const galleryDocPayload = { ...payload, image };
        delete galleryDocPayload.images;
        doc.set(galleryDocPayload);
        doc.set('status', req.body.status !== undefined ? Number(req.body.status) : 1);
        await doc.save();
        return formatter(req, doc.toObject());
      }));
      return apiResponse(res, 201, 'Gallery saved successfully', docs);
    }
    const doc = existing || new Model();
    if (!doc.id) doc.id = await nextPublicId(Model, prefix);
    delete payload.images;
    doc.set(payload);
    if (!existing) {
      doc.set('status', req.body.status !== undefined ? Number(req.body.status) : 1);
    } else if (req.body.status !== undefined) {
      doc.set('status', Number(req.body.status));
    }
    await doc.save();
    if (existing) {
      await logUpdateActivity({
        req,
        module: label,
        recordId: doc._id,
        recordName: doc.title || doc.name || doc.label || doc.category || '',
        changedFields: Object.keys(req.body || {})
      });
    }
    return apiResponse(res, existing ? 200 : 201, `${label} saved successfully`, formatter(req, doc.toObject()));
  } catch (error) {
    return apiResponse(res, 500, `Error saving ${label.toLowerCase()}`, { error: error.message });
  }
};




const formatBanner = (req, item) => ({
  id: item.id || String(item._id),
  title: item.title || '',
  subtitle: item.subtitle || '',
  image: publicUrl(req, item.image || ''),
  link: item.link || '',
  status: Number(item.status ?? 1)
});

const masterConfig = {
  business: { Model: BusinessCategory, nameKeys: ['business', 'name'], parentKey: 'state_id', skipCustomId: true },
  country: { Model: Country, nameKeys: ['country', 'name'], skipCustomId: true },
  state: { Model: State, nameKeys: ['state', 'name'], parentKey: 'country_id', skipCustomId: true },
  city: { Model: City, nameKeys: ['city', 'name'], parentKey: 'state_id', skipCustomId: true },
  district: { Model: Master, type: 'district' },
  taluka: { Model: Master, type: 'taluka' },
  village: { Model: Master, type: 'village' },
  area: { Model: Master, type: 'area' },
  'blood-group': { Model: Master, type: 'blood-group' },
  'event-category': { Model: Master, type: 'event-category' },
  'gallery-category': { Model: GalleryCategory, nameKeys: ['category'], skipCustomId: true },
  'expense-category': { Model: Master, type: 'expense-category' },
  'relationship': { Model: Master, type: 'relationship' },
  'standard-level': { Model: StandardLevel, nameKeys: ['name'] },
  'standard': { Model: StandardLevel, nameKeys: ['name'] },
  'dini-talim': { Model: DiniTalim, nameKeys: ['name'] },
  'dinitalim': { Model: DiniTalim, nameKeys: ['name'] }
};


const DEFAULT_RELATIONSHIPS = [
  { name: 'Wife', gujarati_name: 'પત્ની', hindi_name: 'पत्नी', description: 'પરિવારના વડાની ધર્મપત્ની' },
  { name: 'Husband', gujarati_name: 'પતિ', hindi_name: 'पति', description: 'પરિવારના વડાના જીવનસાથી (પતિ)' },
  { name: 'Son', gujarati_name: 'પુત્ર', hindi_name: 'બેટા / પુત્ર', description: 'દીકરો / પુત્ર' },
  { name: 'Daughter', gujarati_name: 'પુત્રી', hindi_name: 'બેટી / પુત્રી', description: 'દીકરી / પુત્રી' },
  { name: 'Father', gujarati_name: 'પિતા', hindi_name: 'પિતા', description: 'પિતાશ્રી' },
  { name: 'Mother', gujarati_name: 'માતા', hindi_name: 'માતા', description: 'માતુશ્રી' },
  { name: 'Brother', gujarati_name: 'ભાઈ', hindi_name: 'ભાઈ', description: 'સગો ભાઈ' },
  { name: 'Sister', gujarati_name: 'બહેન', hindi_name: 'બહેન', description: 'સગી બહેન' },
  { name: 'Nephew', gujarati_name: 'ભત્રીજો (ભાઈનો દીકરો) / ભાણો', hindi_name: 'ભતીજો (ભાઈ કા લડકા) / ભાણજા', description: 'સગા ભાઈનો દીકરો (ભત્રીજો) અથવા સગી બહેનનો દીકરો (ભાણો)' },
  { name: 'Niece', gujarati_name: 'ભત્રીજી (ભાઈની દીકરી) / ભાણી', hindi_name: 'ભતીજી (ભાઈ કી લડકી) / ભાણજી', description: 'સગા ભાઈની દીકરી (ભત્રીજી) અથવા સગી બહેનની દીકરી (ભાણી)' },
  { name: 'Grandfather', gujarati_name: 'દાદા', hindi_name: 'દાદા / નાના', description: 'પિતાના પિતા (દાદા)' },
  { name: 'Grandmother', gujarati_name: 'દાદી', hindi_name: 'દાદી / નાની', description: 'પિતાની માતા (દાદી)' },
  { name: 'Uncle', gujarati_name: 'કાકા / મામા', hindi_name: 'ચાચા / મામા', description: 'પિતાના ભાઈ (કાકા) અથવા માતાના ભાઈ (મામા)' },
  { name: 'Aunt', gujarati_name: 'કાકી / મામી / ફોઈ', hindi_name: 'ચાચી / મામી / બુઆ', description: 'કાકાના પત્ની (કાકી), મામાના પત્ની (મામી) અથવા પિતાની બહેન (ફોઈ)' },
  { name: 'Daughter-in-law', gujarati_name: 'પુત્રવધૂ', hindi_name: 'બહૂ / પુત્રવધૂ', description: 'પુત્રની પત્ની (વહુ / પુત્રવધૂ)' },
  { name: 'Son-in-law', gujarati_name: 'જમાઈ', hindi_name: 'દામાદ', description: 'દીકરીના પતિ (જમાઈ)' },
  { name: 'Grandson', gujarati_name: 'પૌત્ર', hindi_name: 'પોતા / નાતી', description: 'દીકરાનો દીકરો (પૌત્ર)' },
  { name: 'Granddaughter', gujarati_name: 'પૌત્રી', hindi_name: 'પોતી / નાતિન', description: 'દીકરાની દીકરી (પૌત્રી)' },
  { name: 'Cousin', gujarati_name: 'પિતરાઈ ભાઈ/બહેન (કાકા/બાપાના સંતાન)', hindi_name: 'ચચેરા/મમેરા ભાઈ/બહન (ચાચા/તાઉ કે બેટે-બેટી)', description: 'પિતાના ભાઈ (કાકા/મોટાબાપા) ના સંતાન અથવા મામા/ફોઈ/માસીના સંતાન' },
  { name: 'Father-in-law', gujarati_name: 'સસરા', hindi_name: 'સસુર', description: 'પતિ અથવા પત્નીના પિતા' },
  { name: 'Mother-in-law', gujarati_name: 'સાસુ', hindi_name: 'સાસ', description: 'પતિ અથવા પત્નીની માતા' },
  { name: 'Brother-in-law', gujarati_name: 'સાળો / બનેવી', hindi_name: 'સાલા / જીજા', description: 'પત્નીનો ભાઈ (સાળો) અથવા બહેનનો પતિ (બનેવી)' },
  { name: 'Sister-in-law', gujarati_name: 'સાળી / ભાભી / નણંદ', hindi_name: 'સાલી / ભાભી / નનદ', description: 'પત્નીની બહેન (સાળી) અથવા ભાઈની પત્ની (ભાભી) અથવા પતિની બહેન (નણંદ)' },
  { name: 'Other', gujarati_name: 'અન્ય', hindi_name: 'અન્ય', description: 'અન્ય સંબંધ' }
];

const FIXED_RELATION_NAMES = DEFAULT_RELATIONSHIPS.map(d => d.name.toLowerCase());

const formatMaster = (req, type, item, config, parentMap = {}) => {
  const name = config.nameKeys?.map((key) => item[key]).find(Boolean) || item.name || '';
  const parentVal = String(config.parentKey ? item[config.parentKey] || '' : item.parent_id || '');
  const parentName = parentMap[parentVal] || (typeof parentVal === 'object' ? parentVal.name : '') || '';
  
  let gujName = item.gujarati_name || '';
  let hiName = item.hindi_name || '';
  let desc = item.description || '';
  const isDefault = type === 'relationship' && FIXED_RELATION_NAMES.includes((name || '').trim().toLowerCase());

  if (type === 'relationship' && (!gujName || !desc || !hiName)) {
    const defaultMatch = DEFAULT_RELATIONSHIPS.find(d => d.name.toLowerCase() === (name || '').toLowerCase());
    if (defaultMatch) {
      if (!gujName) gujName = defaultMatch.gujarati_name;
      if (!hiName) hiName = defaultMatch.hindi_name || '';
      if (!desc) desc = defaultMatch.description;
    }
  }

  return {
    id: String(item._id),
    type,
    name,
    level: item.level || '',
    gujarati_name: gujName,
    hindi_name: hiName,
    description: desc,
    parent_id: parentVal,
    parent_name: parentName,
    status: Number(item.status ?? 1),
    image: publicUrl(req, item.image || ''),
    is_default: isDefault
  };
};

const getMasters = async (req, res) => {
  try {
    const type = req.params.type;
    const config = masterConfig[type];
    if (!config) return apiResponse(res, 404, 'Master type not found');

    // Auto seed or backfill default relationships
    if (type === 'relationship') {
      const existingRels = await config.Model.find({ type: 'relationship' });
      const existingNames = new Set(existingRels.map(r => (r.name || '').toLowerCase().trim()));

      // Insert any missing default relationships (including Nephew, Niece, Cousin)
      for (const relItem of DEFAULT_RELATIONSHIPS) {
        if (!existingNames.has(relItem.name.toLowerCase())) {
          await config.Model.create({
            id: `REL_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            type: 'relationship',
            name: relItem.name,
            gujarati_name: relItem.gujarati_name,
            hindi_name: relItem.hindi_name,
            description: relItem.description,
            status: 1
          });
        }
      }

      // Backfill and update existing records with accurate gujarati_name, hindi_name, description
      for (const relDoc of existingRels) {
        const match = DEFAULT_RELATIONSHIPS.find(d => d.name.toLowerCase() === (relDoc.name || '').toLowerCase().trim());
        if (match) {
          let updated = false;
          if (relDoc.gujarati_name !== match.gujarati_name) {
            relDoc.set('gujarati_name', match.gujarati_name);
            updated = true;
          }
          if (relDoc.hindi_name !== match.hindi_name) {
            relDoc.set('hindi_name', match.hindi_name);
            updated = true;
          }
          if (relDoc.description !== match.description) {
            relDoc.set('description', match.description);
            updated = true;
          }
          if (updated) await relDoc.save();
        }
      }
    }


    const query = { ...(config.type ? { type: config.type } : {}) };
    if (req.query.parent_id && config.parentKey) query[config.parentKey] = String(req.query.parent_id);
    if (req.query.parent_id && config.type) query.parent_id = String(req.query.parent_id);
    if (req.query.level) query.level = req.query.level;
    if (req.query.status !== undefined && req.query.status !== null && req.query.status !== '') {
      const statusNum = Number(req.query.status);
      query.$or = [{ status: statusNum }, { status: String(statusNum) }];
    }

    const { data, pagination } = await queryHelper(config.Model, req.query, {
      baseQuery: query,
      searchFields: [...(config.nameKeys || ['name']), 'name', 'level', 'gujarati_name', 'description']
    });

    const rawParentIds = data.map((item) => String(config.parentKey ? item[config.parentKey] || '' : item.parent_id || '')).filter(Boolean);
    const parentIds = Array.from(new Set(rawParentIds));
    const parentMap = {};
    if (parentIds.length > 0) {
      const validObjIds = parentIds.filter(id => mongoose.isValidObjectId(id));
      const queryCond = {
        $or: [
          ...(validObjIds.length > 0 ? [{ _id: { $in: validObjIds } }] : []),
          { id: { $in: parentIds } }
        ]
      };
      
      const [masterDocs, countryDocs, stateDocs, cityDocs] = await Promise.all([
        Master.find(queryCond).lean(),
        Country.find(queryCond).lean(),
        State.find(queryCond).lean(),
        City.find(queryCond).lean()
      ]);

      [...masterDocs, ...countryDocs, ...stateDocs, ...cityDocs].forEach((p) => {
        const pName = p.name || p.country || p.state || p.city || p.district || p.taluka || p.village || '';
        if (pName) {
          if (p._id) parentMap[String(p._id)] = pName;
          if (p.id) parentMap[String(p.id)] = pName;
        }
      });
    }

    return apiResponse(res, 200, 'Master data retrieved successfully', data.map((row) => formatMaster(req, type, row, config, parentMap)), pagination);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving master data', { error: error.message });
  }
};

const getMasterById = async (req, res) => {
  try {
    const type = req.params.type;
    const config = masterConfig[type];
    if (!config) return apiResponse(res, 404, 'Master type not found');
    const existing = await findById(config.Model, req.params.id);
    if (!existing) return apiResponse(res, 404, 'Master data not found');
    return apiResponse(res, 200, 'Master data retrieved successfully', formatMaster(req, type, existing.toObject(), config));
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving master data', { error: error.message });
  }
};

const saveMaster = async (req, res) => {
  try {
    const type = req.params.type;
    const config = masterConfig[type];
    const existing = req.params.id ? await findById(config.Model, req.params.id) : null;
    const name = req.body.name || req.body[type] || req.body.business || req.body.country || req.body.state || req.body.city || (existing ? (existing.name || existing.country || existing.state || existing.city || existing.category || existing.business || (config.nameKeys?.map(k => existing[k]).find(Boolean))) : '');
    
    if (!existing && !name) return apiResponse(res, 400, 'Name is required');

    // Validation for standard-level
    if (type === 'standard-level' || type === 'standard') {
      const allowedLevels = [
        'Standard / School Level',
        'Graduation (Bachelor Degree)',
        'Post Graduation (Master Degree)'
      ];
      const level = req.body.level || (existing ? existing.level : '');
      if (!level) {
        return apiResponse(res, 400, 'Standard / Level is required');
      }
      if (!allowedLevels.includes(level)) {
        return apiResponse(res, 400, `Invalid Standard / Level. Must be one of: ${allowedLevels.join(', ')}`);
      }
    }

    // Prevent duplicate entries with the same name (case-insensitive) for the same master type / parent
    const trimmedName = String(name).trim();
    if (trimmedName) {
      const nameRegex = new RegExp(`^${trimmedName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i');
      const duplicateQuery = {
        _id: { $ne: existing ? existing._id : null }
      };

      if (config.type) {
        duplicateQuery.type = config.type;
        duplicateQuery.name = nameRegex;
        if (req.body.parent_id) {
          duplicateQuery.parent_id = req.body.parent_id;
        }
        if (req.body.level || existing?.level) {
          duplicateQuery.level = req.body.level || existing?.level;
        }
      } else {
        const primaryNameKey = config.nameKeys?.[0] || 'name';
        duplicateQuery.$or = [
          { [primaryNameKey]: nameRegex },
          { name: nameRegex }
        ];
        if (config.parentKey && (req.body.parent_id || req.body[config.parentKey])) {
          duplicateQuery[config.parentKey] = req.body.parent_id || req.body[config.parentKey];
        }
        if (type === 'standard-level' || type === 'standard') {
          duplicateQuery.level = req.body.level || existing?.level;
        }
      }

      // If existing is null, remove the null check from query
      if (!existing) {
        delete duplicateQuery._id;
      }

      const duplicateDoc = await config.Model.findOne(duplicateQuery);
      if (duplicateDoc) {
        return apiResponse(res, 400, `"${trimmedName}" already exists. Duplicate entries are not allowed.`);
      }
    }

    const doc = existing || new config.Model();
    if (!existing && !config.skipCustomId) doc.id = await nextPublicId(config.Model, `${type.toUpperCase().replace(/-/g, '_')}_`);
    if (config.type) {
      doc.type = config.type;
      doc.name = name;
      doc.parent_id = req.body.parent_id || '';
      if (req.body.level !== undefined) doc.set('level', req.body.level);
      if (req.body.gujarati_name !== undefined) doc.set('gujarati_name', req.body.gujarati_name);
      if (req.body.description !== undefined) doc.set('description', req.body.description);
    } else {
      const primaryNameKey = config.nameKeys[0];
      doc[primaryNameKey] = name;
      doc.name = name;
      if (req.body.level !== undefined) doc.set('level', req.body.level);
      if (req.body.gujarati_name !== undefined) doc.set('gujarati_name', req.body.gujarati_name);
      if (req.body.description !== undefined) doc.set('description', req.body.description);
      if (config.parentKey) doc[config.parentKey] = req.body.parent_id || req.body[config.parentKey] || doc[config.parentKey] || '';
    }
    const image = imageFromRequest(req, existing?.image);
    if (image || req.body.remove_image) {
      doc.image = req.body.remove_image ? '' : image;
    }
    if (!existing) {
      doc.set('status', req.body.status !== undefined ? Number(req.body.status) : 1);
    } else if (req.body.status !== undefined) {
      doc.set('status', Number(req.body.status));
    }
    await doc.save();
    if (existing) {
      await logUpdateActivity({
        req,
        module: `Master (${type})`,
        recordId: doc._id,
        recordName: doc.name || doc.title || doc.label || doc.value || '',
        changedFields: Object.keys(req.body || {})
      });
    }
    return apiResponse(res, existing ? 200 : 201, 'Master data saved successfully', formatMaster(req, type, doc.toObject(), config));
  } catch (error) {
    return apiResponse(res, 500, 'Error saving master data', { error: error.message });
  }
};

const deleteMaster = async (req, res) => {
  try {
    const type = req.params.type;
    const config = masterConfig[type];
    if (!config) return apiResponse(res, 404, 'Master type not found');
    const existing = await findById(config.Model, req.params.id);
    if (!existing) return apiResponse(res, 404, 'Master data not found');
    const snapshot = existing.toObject ? existing.toObject() : existing;
    await existing.deleteOne();
    await logDeleteActivity({
      req,
      module: `Master (${type})`,
      recordId: existing._id,
      recordName: snapshot.name || snapshot.title || snapshot.label || snapshot.value || '',
      deletedData: snapshot
    });
    return apiResponse(res, 200, 'Master data deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting master data', { error: error.message });
  }
};


module.exports = {
  getBanners: listContent(Banner, formatBanner, 'Banners'),
  saveBanner: saveContent(Banner, bannerPayload, formatBanner, 'Banner', 'BAN'),
  deleteBanner: deleteContent(Banner, 'Banner'),
  getMasters,
  getMasterById,
  saveMaster,
  deleteMaster
};
