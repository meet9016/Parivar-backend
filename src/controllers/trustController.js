const mongoose = require('mongoose');
const Trust = require('../models/trustModel');
const TrustMember = require('../models/trustMemberModel');
const { apiResponse, publicUrl } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const LEVEL_LABELS = {
  national: 'National Level (All India)',
  state: 'State Level',
  district: 'District Level',
  taluka: 'Taluka Level',
  village: 'Village Level'
};

const getLevelLabel = (level) => LEVEL_LABELS[level] || level;

const formatTrust = (req, trust) => {
  if (!trust) return null;
  const doc = trust.toObject ? trust.toObject() : trust;
  return {
    ...doc,
    _id: String(doc._id),
    id: String(doc._id),
    logo: publicUrl(req, doc.logo || ''),
    certificate_doc: publicUrl(req, doc.certificate_doc || ''),
    qr_code: publicUrl(req, doc.qr_code || ''),
    other_docs: (doc.other_docs || []).map(d => ({
      ...d,
      url: publicUrl(req, d.url || '')
    }))
  };
};

const formatTrustMember = (req, member, trustInfo = null) => {
  if (!member) return null;
  const doc = member.toObject ? member.toObject() : member;
  return {
    ...doc,
    _id: String(doc._id),
    id: String(doc._id),
    photo: publicUrl(req, doc.photo || ''),
    level_label: doc.level_label || getLevelLabel(doc.level),
    trust: trustInfo ? formatTrust(req, trustInfo) : (doc.trust_id && typeof doc.trust_id === 'object' ? formatTrust(req, doc.trust_id) : undefined)
  };
};

// Auto generate next unique card number
const generateCardNumber = async (offset = 0) => {
  const currentYear = new Date().getFullYear();
  let count = (await TrustMember.countDocuments()) + offset;
  let nextSeq = String(count + 1).padStart(4, '0');
  let cardNum = `CPT-${currentYear}-${nextSeq}`;
  while (await TrustMember.exists({ card_number: cardNum })) {
    count++;
    nextSeq = String(count + 1).padStart(4, '0');
    cardNum = `CPT-${currentYear}-${nextSeq}`;
  }
  return cardNum;
};

// ── TRUST CRUD & LIST CONTROLLERS ──────────────────────────────

// Get list of all registered trusts
const getTrustsList = async (req, res) => {
  try {
    const baseQuery = {};
    if (req.query.status !== undefined && req.query.status !== '') {
      baseQuery.status = Number(req.query.status);
    }

    const trusts = await Trust.find(baseQuery).sort({ createdAt: -1 });

    // Aggregate member count for each trust
    const trustIds = trusts.map(t => t._id);
    const memberCounts = await TrustMember.aggregate([
      { $match: { trust_id: { $in: trustIds }, status: 1 } },
      { $group: { _id: '$trust_id', count: { $sum: 1 } } }
    ]);

    const countMap = {};
    memberCounts.forEach(c => {
      countMap[String(c._id)] = c.count;
    });

    const formatted = trusts.map(t => {
      const f = formatTrust(req, t);
      f.members_count = countMap[String(t._id)] || 0;
      return f;
    });

    return apiResponse(res, 200, 'Trusts list retrieved successfully', formatted);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trusts list', { error: error.message });
  }
};

// Get single trust by id
const getTrustById = async (req, res) => {
  try {
    const trust = await Trust.findById(req.params.id);
    if (!trust) {
      return apiResponse(res, 404, 'Trust not found');
    }
    const count = await TrustMember.countDocuments({ trust_id: trust._id, status: 1 });
    const formatted = formatTrust(req, trust);
    formatted.members_count = count;
    return apiResponse(res, 200, 'Trust details retrieved successfully', formatted);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trust details', { error: error.message });
  }
};

// Backward-compatible trust profile getter
const getTrustProfile = async (req, res) => {
  try {
    let trust = null;
    if (req.query.trust_id && mongoose.Types.ObjectId.isValid(req.query.trust_id)) {
      trust = await Trust.findById(req.query.trust_id);
    }
    if (!trust) {
      trust = await Trust.findOne({ status: 1 }).sort({ createdAt: -1 });
    }
    if (!trust) {
      return apiResponse(res, 200, 'No trust profile found', null);
    }

    const count = await TrustMember.countDocuments({ trust_id: trust._id, status: 1 });
    const formatted = formatTrust(req, trust);
    formatted.members_count = count;
    return apiResponse(res, 200, 'Trust profile retrieved successfully', formatted);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trust profile', { error: error.message });
  }
};

// Create a new trust
const createTrust = async (req, res) => {
  try {
    const {
      trust_name,
      registration_number,
      registration_date,
      trust_type,
      jurisdiction,
      jurisdiction_label,
      purpose,
      head_office_address,
      state_id,
      state_name,
      district_id,
      district_name,
      taluka_id,
      taluka_name,
      village_id,
      village_name,
      pincode,
      contact_number,
      contact_email,
      website,
      bank_name,
      account_name,
      account_number,
      ifsc_code,
      branch,
      upi_id,
      is_verified,
      status
    } = req.body;

    if (!trust_name || !trust_name.trim()) {
      return apiResponse(res, 400, 'Trust name is required');
    }
    if (!registration_number || !registration_number.trim()) {
      return apiResponse(res, 400, 'Registration number is required');
    }

    const trust = new Trust({
      trust_name: trust_name.trim(),
      registration_number: registration_number.trim(),
      registration_date: registration_date ? new Date(registration_date) : undefined,
      trust_type: trust_type || 'Charitable & Social Welfare Trust',
      jurisdiction: jurisdiction || 'national',
      jurisdiction_label: jurisdiction_label || 'National (All India)',
      purpose: purpose || '',
      head_office_address: head_office_address || '',
      state_id: state_id || '',
      state_name: state_name || '',
      district_id: district_id || '',
      district_name: district_name || '',
      taluka_id: taluka_id || '',
      taluka_name: taluka_name || '',
      village_id: village_id || '',
      village_name: village_name || '',
      pincode: pincode || '',
      contact_number: contact_number || '',
      contact_email: contact_email || '',
      website: website || '',
      bank_name: bank_name ? bank_name.trim() : '',
      account_name: account_name ? account_name.trim() : '',
      account_number: account_number ? account_number.trim() : '',
      ifsc_code: ifsc_code ? ifsc_code.trim() : '',
      branch: branch ? branch.trim() : '',
      upi_id: upi_id ? upi_id.trim() : '',
      is_verified: is_verified !== undefined ? Boolean(is_verified) : true,
      status: status !== undefined ? Number(status) : 1
    });

    // Handle uploaded files
    if (req.files && Array.isArray(req.files)) {
      for (const file of req.files) {
        const fieldName = file.fieldname;
        const filePath = `/uploads/${file.filename}`;
        if (fieldName === 'logo') {
          trust.logo = filePath;
        } else if (fieldName === 'certificate_doc') {
          trust.certificate_doc = filePath;
        } else if (fieldName === 'qr_code') {
          trust.qr_code = filePath;
        } else {
          trust.other_docs.push({
            name: file.originalname || 'Document',
            url: filePath,
            uploaded_at: new Date()
          });
        }
      }
    } else if (req.file) {
      const fieldName = req.file.fieldname;
      const filePath = `/uploads/${req.file.filename}`;
      if (fieldName === 'logo') trust.logo = filePath;
      else if (fieldName === 'certificate_doc') trust.certificate_doc = filePath;
      else if (fieldName === 'qr_code') trust.qr_code = filePath;
    }

    if (req.body.logo && !req.files) trust.logo = req.body.logo;
    if (req.body.certificate_doc && !req.files) trust.certificate_doc = req.body.certificate_doc;
    if (req.body.qr_code && !req.files) trust.qr_code = req.body.qr_code;

    await trust.save();
    return apiResponse(res, 201, 'Trust created successfully', formatTrust(req, trust));
  } catch (error) {
    return apiResponse(res, 500, 'Error creating trust', { error: error.message });
  }
};

// Update existing trust
const saveTrustProfile = async (req, res) => {
  try {
    const targetId = req.params.id || req.body._id || req.body.id || req.query.trust_id;
    let trust = targetId && mongoose.Types.ObjectId.isValid(targetId)
      ? await Trust.findById(targetId)
      : await Trust.findOne({ status: 1 });

    if (!trust) {
      trust = new Trust();
    }

    const {
      trust_name,
      registration_number,
      registration_date,
      trust_type,
      jurisdiction,
      jurisdiction_label,
      purpose,
      head_office_address,
      state_id,
      state_name,
      district_id,
      district_name,
      taluka_id,
      taluka_name,
      village_id,
      village_name,
      pincode,
      contact_number,
      contact_email,
      website,
      bank_name,
      account_name,
      account_number,
      ifsc_code,
      branch,
      upi_id,
      is_verified,
      status
    } = req.body;

    if (trust_name) trust.trust_name = trust_name.trim();
    if (registration_number) trust.registration_number = registration_number.trim();
    if (registration_date) trust.registration_date = new Date(registration_date);
    if (trust_type !== undefined) trust.trust_type = trust_type;
    if (jurisdiction !== undefined) trust.jurisdiction = jurisdiction;
    if (jurisdiction_label !== undefined) trust.jurisdiction_label = jurisdiction_label;
    if (purpose !== undefined) trust.purpose = purpose;
    if (head_office_address !== undefined) trust.head_office_address = head_office_address;
    if (state_id !== undefined) trust.state_id = state_id;
    if (state_name !== undefined) trust.state_name = state_name;
    if (district_id !== undefined) trust.district_id = district_id;
    if (district_name !== undefined) trust.district_name = district_name;
    if (taluka_id !== undefined) trust.taluka_id = taluka_id;
    if (taluka_name !== undefined) trust.taluka_name = taluka_name;
    if (village_id !== undefined) trust.village_id = village_id;
    if (village_name !== undefined) trust.village_name = village_name;
    if (pincode !== undefined) trust.pincode = pincode;
    if (contact_number !== undefined) trust.contact_number = contact_number;
    if (contact_email !== undefined) trust.contact_email = contact_email;
    if (website !== undefined) trust.website = website;
    if (bank_name !== undefined) trust.bank_name = bank_name.trim();
    if (account_name !== undefined) trust.account_name = account_name.trim();
    if (account_number !== undefined) trust.account_number = account_number.trim();
    if (ifsc_code !== undefined) trust.ifsc_code = ifsc_code.trim();
    if (branch !== undefined) trust.branch = branch.trim();
    if (upi_id !== undefined) trust.upi_id = upi_id.trim();
    if (is_verified !== undefined) trust.is_verified = Boolean(is_verified);
    if (status !== undefined) trust.status = Number(status);

    // Handle files if uploaded
    if (req.files && Array.isArray(req.files)) {
      for (const file of req.files) {
        const fieldName = file.fieldname;
        const filePath = `/uploads/${file.filename}`;
        if (fieldName === 'logo') {
          trust.logo = filePath;
        } else if (fieldName === 'certificate_doc') {
          trust.certificate_doc = filePath;
        } else if (fieldName === 'qr_code') {
          trust.qr_code = filePath;
        } else {
          trust.other_docs.push({
            name: file.originalname || 'Document',
            url: filePath,
            uploaded_at: new Date()
          });
        }
      }
    } else if (req.file) {
      const fieldName = req.file.fieldname;
      const filePath = `/uploads/${req.file.filename}`;
      if (fieldName === 'logo') trust.logo = filePath;
      else if (fieldName === 'certificate_doc') trust.certificate_doc = filePath;
      else if (fieldName === 'qr_code') trust.qr_code = filePath;
    }

    if (req.body.logo && !req.files) trust.logo = req.body.logo;
    if (req.body.certificate_doc && !req.files) trust.certificate_doc = req.body.certificate_doc;
    if (req.body.qr_code && !req.files) trust.qr_code = req.body.qr_code;

    await trust.save();
    return apiResponse(res, 200, 'Trust saved successfully', formatTrust(req, trust));
  } catch (error) {
    return apiResponse(res, 500, 'Error saving trust', { error: error.message });
  }
};

// Delete a trust
const deleteTrust = async (req, res) => {
  try {
    const id = req.params.id;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return apiResponse(res, 400, 'Invalid trust ID');
    }

    const trust = await Trust.findByIdAndDelete(id);
    if (!trust) {
      return apiResponse(res, 404, 'Trust not found');
    }

    // Also remove associated members
    await TrustMember.deleteMany({ trust_id: trust._id });

    return apiResponse(res, 200, 'Trust and associated committee members deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting trust', { error: error.message });
  }
};

// ── TRUST COMMITTEE MEMBERS CONTROLLERS ────────────────────────
const getTrustMembers = async (req, res) => {
  try {
    const baseQuery = {};

    if (req.query.trust_id && req.query.trust_id !== 'all') {
      baseQuery.trust_id = req.query.trust_id;
    }

    if (req.query.level && req.query.level !== 'all') {
      baseQuery.level = req.query.level;
    }

    if (req.query.tenure_status) {
      baseQuery.tenure_status = req.query.tenure_status;
    }

    if (req.query.state_id) baseQuery.state_id = req.query.state_id;
    if (req.query.district_id) baseQuery.district_id = req.query.district_id;
    if (req.query.taluka_id) baseQuery.taluka_id = req.query.taluka_id;
    if (req.query.village_id) baseQuery.village_id = req.query.village_id;

    if (req.query.status !== undefined && req.query.status !== '') {
      baseQuery.status = Number(req.query.status);
    }

    const { data: members, pagination } = await queryHelper(TrustMember, req.query, {
      searchFields: [
        'name',
        'mobile',
        'email',
        'designation',
        'card_number',
        'member_id',
        'trust_name',
        'state_name',
        'district_name',
        'taluka_name',
        'village_name',
        'address'
      ],
      baseQuery,
      defaultSort: { createdAt: -1 },
      populate: [{ path: 'trust_id', select: 'trust_name logo registration_number jurisdiction_label contact_number' }]
    });

    const formatted = members.map(m => formatTrustMember(req, m));
    return apiResponse(res, 200, 'Trust members retrieved successfully', formatted, pagination);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trust members', { error: error.message });
  }
};

const getTrustMemberById = async (req, res) => {
  try {
    const member = await TrustMember.findById(req.params.id).populate('trust_id');
    if (!member) {
      return apiResponse(res, 404, 'Trust member not found');
    }

    const trust = member.trust_id || (await Trust.findOne({ status: 1 }));
    return apiResponse(res, 200, 'Trust member retrieved successfully', formatTrustMember(req, member, trust));
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trust member', { error: error.message });
  }
};

const saveTrustMember = async (req, res) => {
  try {
    const isEdit = Boolean(req.params.id);

    // If edit mode: single member update
    if (isEdit) {
      let member = await TrustMember.findById(req.params.id);
      if (!member) {
        return apiResponse(res, 404, 'Trust member not found');
      }

      const {
        trust_id,
        role_id,
        name,
        member_id,
        mobile,
        email,
        designation,
        level,
        state_id,
        state_name,
        district_id,
        district_name,
        taluka_id,
        taluka_name,
        village_id,
        village_name,
        address,
        blood_group,
        term_start,
        term_end,
        tenure_status,
        is_mobile_public,
        is_verified,
        notes,
        status
      } = req.body;

      let targetTrustId = trust_id || member.trust_id;
      let matchedTrust = null;
      if (targetTrustId && mongoose.Types.ObjectId.isValid(targetTrustId)) {
        member.trust_id = targetTrustId;
        matchedTrust = await Trust.findById(targetTrustId);
        if (matchedTrust) {
          member.trust_name = matchedTrust.trust_name;
        }
      }

      if (role_id) member.role_id = role_id;
      if (name) member.name = name.trim();
      if (member_id !== undefined) member.member_id = member_id.trim();
      if (mobile) member.mobile = mobile.trim();
      if (email !== undefined) member.email = email.trim();
      if (designation) member.designation = designation.trim();

      if (level) {
        member.level = level;
        member.level_label = getLevelLabel(level);
      }

      if (state_id !== undefined) member.state_id = state_id;
      if (state_name !== undefined) member.state_name = state_name;
      if (district_id !== undefined) member.district_id = district_id;
      if (district_name !== undefined) member.district_name = district_name;
      if (taluka_id !== undefined) member.taluka_id = taluka_id;
      if (taluka_name !== undefined) member.taluka_name = taluka_name;
      if (village_id !== undefined) member.village_id = village_id;
      if (village_name !== undefined) member.village_name = village_name;

      if (address !== undefined) member.address = address;
      if (blood_group !== undefined) member.blood_group = blood_group;
      if (term_start) member.term_start = new Date(term_start);
      if (term_end) member.term_end = new Date(term_end);
      if (tenure_status) member.tenure_status = tenure_status;
      if (is_mobile_public !== undefined) member.is_mobile_public = Boolean(is_mobile_public === true || is_mobile_public === 'true' || is_mobile_public === 1 || is_mobile_public === '1');
      if (is_verified !== undefined) member.is_verified = Boolean(is_verified === true || is_verified === 'true' || is_verified === 1 || is_verified === '1');
      if (notes !== undefined) member.notes = notes;
      if (status !== undefined) member.status = Number(status);

      if (req.file) {
        member.photo = `/uploads/${req.file.filename}`;
      } else if (req.body.photo) {
        member.photo = req.body.photo;
      }

      await member.save();
      return apiResponse(res, 200, 'Trust member updated successfully', formatTrustMember(req, member, matchedTrust));
    }

    // CREATE MODE: Check if multiple members are submitted
    let membersList = [];
    if (typeof req.body.members === 'string') {
      try {
        membersList = JSON.parse(req.body.members);
      } catch (e) {
        membersList = [];
      }
    } else if (Array.isArray(req.body.members)) {
      membersList = req.body.members;
    }

    // Resolve common Trust info
    let targetTrustId = req.body.trust_id;
    let matchedTrust = null;
    if (targetTrustId && mongoose.Types.ObjectId.isValid(targetTrustId)) {
      matchedTrust = await Trust.findById(targetTrustId);
    }
    const trustName = matchedTrust ? matchedTrust.trust_name : (req.body.trust_name || '');

    // If multiple members array is provided
    if (membersList.length > 0) {
      const createdMembers = [];
      for (let i = 0; i < membersList.length; i++) {
        const item = membersList[i];
        if (!item.name || !item.name.trim() || !item.mobile || !item.mobile.trim()) {
          continue; // skip invalid or empty entries
        }

        const newMember = new TrustMember();
        newMember.trust_id = targetTrustId;
        newMember.trust_name = trustName;
        const rawRoleId = item.role_id !== undefined ? item.role_id : (item.designation ? undefined : req.body.role_id);
        newMember.role_id = rawRoleId && mongoose.Types.ObjectId.isValid(rawRoleId) ? rawRoleId : undefined;
        newMember.name = item.name.trim();
        newMember.member_id = item.member_id !== undefined ? String(item.member_id).trim() : '';
        newMember.mobile = item.mobile.trim();
        newMember.email = item.email ? String(item.email).trim() : (req.body.email ? String(req.body.email).trim() : '');
        newMember.designation = (item.designation || req.body.designation || 'Member').trim();

        const memberLevel = item.level || req.body.level || 'national';
        newMember.level = memberLevel;
        newMember.level_label = getLevelLabel(memberLevel);

        newMember.state_id = item.state_id || req.body.state_id || '';
        newMember.state_name = item.state_name || req.body.state_name || '';
        newMember.district_id = item.district_id || req.body.district_id || '';
        newMember.district_name = item.district_name || req.body.district_name || '';
        newMember.taluka_id = item.taluka_id || req.body.taluka_id || '';
        newMember.taluka_name = item.taluka_name || req.body.taluka_name || '';
        newMember.village_id = item.village_id || req.body.village_id || '';
        newMember.village_name = item.village_name || req.body.village_name || '';

        newMember.address = item.address !== undefined ? item.address : (req.body.address || '');
        newMember.blood_group = item.blood_group || req.body.blood_group || '';
        newMember.term_start = item.term_start ? new Date(item.term_start) : (req.body.term_start ? new Date(req.body.term_start) : new Date());
        if (item.term_end || req.body.term_end) {
          newMember.term_end = new Date(item.term_end || req.body.term_end);
        }
        newMember.tenure_status = item.tenure_status || req.body.tenure_status || 'active';
        newMember.is_mobile_public = item.is_mobile_public !== undefined ? Boolean(item.is_mobile_public) : (req.body.is_mobile_public !== undefined ? Boolean(req.body.is_mobile_public) : true);
        newMember.is_verified = item.is_verified !== undefined ? Boolean(item.is_verified) : (req.body.is_verified !== undefined ? Boolean(req.body.is_verified) : true);
        newMember.notes = item.notes || req.body.notes || '';
        newMember.status = item.status !== undefined ? Number(item.status) : 1;

        newMember.card_number = await generateCardNumber(i);

        // Photo file: check item.photoKey in req.body or item.photo
        const photoKey = item.photoKey || `photo_${i}`;
        if (req.body[photoKey]) {
          newMember.photo = req.body[photoKey];
        } else if (item.photo) {
          newMember.photo = item.photo;
        }

        await newMember.save();
        createdMembers.push(formatTrustMember(req, newMember, matchedTrust));
      }

      if (createdMembers.length === 0) {
        return apiResponse(res, 400, 'Please provide valid member details (Name and Mobile are required for each member)');
      }

      return apiResponse(res, 201, `${createdMembers.length} trust member(s) added successfully`, createdMembers);
    }

    // Single member create fallback (exact existing behavior)
    const {
      role_id,
      name,
      member_id,
      mobile,
      email,
      designation,
      level,
      state_id,
      state_name,
      district_id,
      district_name,
      taluka_id,
      taluka_name,
      village_id,
      village_name,
      address,
      blood_group,
      term_start,
      term_end,
      tenure_status,
      is_mobile_public,
      is_verified,
      notes,
      status
    } = req.body;

    const member = new TrustMember();
    member.trust_id = targetTrustId;
    member.trust_name = trustName;

    if (role_id) member.role_id = role_id;
    if (name) member.name = name.trim();
    if (member_id !== undefined) member.member_id = member_id.trim();
    if (mobile) member.mobile = mobile.trim();
    if (email !== undefined) member.email = email.trim();
    if (designation) member.designation = designation.trim();

    if (level) {
      member.level = level;
      member.level_label = getLevelLabel(level);
    }

    if (state_id !== undefined) member.state_id = state_id;
    if (state_name !== undefined) member.state_name = state_name;
    if (district_id !== undefined) member.district_id = district_id;
    if (district_name !== undefined) member.district_name = district_name;
    if (taluka_id !== undefined) member.taluka_id = taluka_id;
    if (taluka_name !== undefined) member.taluka_name = taluka_name;
    if (village_id !== undefined) member.village_id = village_id;
    if (village_name !== undefined) member.village_name = village_name;

    if (address !== undefined) member.address = address;
    if (blood_group !== undefined) member.blood_group = blood_group;
    if (term_start) member.term_start = new Date(term_start);
    if (term_end) member.term_end = new Date(term_end);
    if (tenure_status) member.tenure_status = tenure_status;
    if (is_mobile_public !== undefined) member.is_mobile_public = Boolean(is_mobile_public === true || is_mobile_public === 'true' || is_mobile_public === 1 || is_mobile_public === '1');
    if (is_verified !== undefined) member.is_verified = Boolean(is_verified === true || is_verified === 'true' || is_verified === 1 || is_verified === '1');
    if (notes !== undefined) member.notes = notes;
    if (status !== undefined) member.status = Number(status);

    member.card_number = await generateCardNumber();

    if (req.file) {
      member.photo = `/uploads/${req.file.filename}`;
    } else if (req.body.photo) {
      member.photo = req.body.photo;
    }

    await member.save();
    return apiResponse(res, 201, 'Trust member added successfully', formatTrustMember(req, member, matchedTrust));
  } catch (error) {
    return apiResponse(res, 500, 'Error saving trust member', { error: error.message });
  }
};

const deleteTrustMember = async (req, res) => {
  try {
    const id = req.params.id;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return apiResponse(res, 400, 'Invalid member ID');
    }
    const member = await TrustMember.findByIdAndDelete(id);
    if (!member) {
      return apiResponse(res, 404, 'Trust member not found');
    }
    return apiResponse(res, 200, 'Trust member deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting trust member', { error: error.message });
  }
};

const getTrustStats = async (req, res) => {
  try {
    const filter = { status: 1 };
    if (req.query.trust_id && req.query.trust_id !== 'all') {
      filter.trust_id = req.query.trust_id;
    }

    const [total, national, state, district, taluka, village, active, completed] = await Promise.all([
      TrustMember.countDocuments(filter),
      TrustMember.countDocuments({ ...filter, level: 'national' }),
      TrustMember.countDocuments({ ...filter, level: 'state' }),
      TrustMember.countDocuments({ ...filter, level: 'district' }),
      TrustMember.countDocuments({ ...filter, level: 'taluka' }),
      TrustMember.countDocuments({ ...filter, level: 'village' }),
      TrustMember.countDocuments({ ...filter, tenure_status: 'active' }),
      TrustMember.countDocuments({ ...filter, tenure_status: { $in: ['completed', 'replaced'] } })
    ]);

    return apiResponse(res, 200, 'Trust statistics retrieved successfully', {
      total,
      national,
      state,
      district,
      taluka,
      village,
      active,
      completed
    });
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving trust statistics', { error: error.message });
  }
};

module.exports = {
  getTrustsList,
  getTrustById,
  getTrustProfile,
  createTrust,
  saveTrustProfile,
  deleteTrust,
  getTrustMembers,
  getTrustMemberById,
  saveTrustMember,
  deleteTrustMember,
  getTrustStats
};
