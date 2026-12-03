const mongoose = require('mongoose');
const Role = require('../models/roleModel');
const User = require('../models/userModels');
const { ACTIONS, ALL_PERMISSION_KEYS, PERMISSION_MODULES, PERMISSIONS } = require('../config/permissions');
const { apiResponse } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const TRUST_TEAM_OPTIONS = [
  'મુખ્ય ટીમ',
  'યુવા ટીમ',
  'મહિલા ટીમ',
  'વડીલ માર્ગદર્શન ટીમ',
  'અન્ય ટીમ'
];

const TRUST_DESIGNATION_OPTIONS = [
  'પ્રમુખ',
  'ઉપપ્રમુખ',
  'મહામંત્રી',
  'સહમંત્રી',
  'મંત્રી',
  'સંગઠન મંત્રી',
  'સલાહકાર',
  'ખજાનચી',
  'કારોબારી સભ્ય',
  'સભ્ય'
];

const sanitizePermissions = (permissions = []) => {
  const input = Array.isArray(permissions) ? permissions : String(permissions).split(',');
  return [...new Set(input.map((item) => String(item).trim()).filter((item) => ALL_PERMISSION_KEYS.includes(item)))];
};

const parseArrayField = (val) => {
  if (val === undefined) return undefined;
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
};

const sanitizeRoleMembers = (members) => {
  const list = parseArrayField(members);
  if (list === undefined) return undefined;
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const uid = item.user_id && mongoose.isValidObjectId(item.user_id) ? item.user_id : null;
      return {
        designation: String(item.designation || '').trim(),
        user_id: uid,
        member_id: String(item.member_id || '').trim(),
        name: String(item.name || '').trim(),
        mobile: String(item.mobile || '').trim()
      };
    })
    .filter((item) => item.designation || item.name || item.mobile || item.user_id);
};

const formatRole = (role) => {
  const members = Array.isArray(role.members) ? role.members : [];
  const teamVal = role.team || role.team_name || '';
  return {
    id: String(role._id),
    _id: String(role._id),
    name: role.name,
    description: role.description || '',
    role_type: role.role_type || (role.is_trust_role ? 'trust' : 'general'),
    is_trust_role: Boolean(role.role_type === 'trust' || role.is_trust_role),
    village_id: role.village_id || '',
    village_name: role.village_name || '',
    team: teamVal,
    team_name: role.team_name || teamVal,
    designation: role.designation || '',
    designations: Array.isArray(role.designations) ? role.designations : [],
    members,
    members_count: members.length,
    permissions: role.permissions || [],
    permission_count: role.permissions?.length || 0,
    status: role.status ?? 1
  };
};

const getTrustRoleOptions = async (req, res) => {
  return apiResponse(res, 200, 'Trust role options retrieved successfully', {
    teams: TRUST_TEAM_OPTIONS,
    designations: TRUST_DESIGNATION_OPTIONS
  });
};

const getPermissionOptions = async (req, res) => {
  return apiResponse(res, 200, 'Permission options retrieved successfully', {
    actions: ACTIONS,
    modules: PERMISSION_MODULES.map((module) => ({
      ...module,
      permissions: ACTIONS.map((action) => ({
        key: `${module.key}.${action.key}`,
        label: action.label,
        action: action.key
      }))
    })),
    permissions: PERMISSIONS
  });
};

const getRoles = async (req, res) => {
  try {
    const baseQuery = {};
    if (req.query.role_type) {
      if (req.query.role_type === 'trust') {
        baseQuery.$or = [{ role_type: 'trust' }, { is_trust_role: true }];
      } else if (req.query.role_type === 'general') {
        baseQuery.$or = [
          { role_type: 'general' },
          { role_type: { $exists: false } },
          { role_type: null },
          { role_type: '' }
        ];
        baseQuery.is_trust_role = { $ne: true };
      } else {
        baseQuery.role_type = req.query.role_type;
      }
    }

    if (req.query.village_id) {
      baseQuery.village_id = req.query.village_id;
    }
    if (req.query.village_name) {
      baseQuery.village_name = req.query.village_name;
    }
    if (req.query.team) {
      baseQuery.$and = baseQuery.$and || [];
      baseQuery.$and.push({ $or: [{ team: req.query.team }, { team_name: req.query.team }] });
    }

    const { data, pagination } = await queryHelper(Role, req.query, {
      searchFields: ['name', 'description', 'permissions', 'village_name', 'team', 'team_name', 'designation'],
      filterFields: ['name', 'status'],
      baseQuery,
      defaultSort: { name: 1 }
    });
    return apiResponse(res, 200, 'Roles retrieved successfully', data.map(formatRole), pagination);
  } catch (error) {
    return apiResponse(res, 500, 'Error retrieving roles', { error: error.message });
  }
};

const saveRole = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      permissions,
      status,
      role_type,
      is_trust_role,
      village_id,
      village_name,
      team,
      team_name,
      designation,
      designations,
      members
    } = req.body;

    const existing = id && mongoose.isValidObjectId(id) ? await Role.findById(id) : null;
    if (id && !existing) {
      return apiResponse(res, 404, 'Role not found');
    }

    const roleName = name ? String(name).trim() : (existing ? existing.name : '');
    if (!roleName) {
      return apiResponse(res, 400, 'Role name is required');
    }

    let cleanPermissions = permissions !== undefined ? sanitizePermissions(permissions) : (existing ? existing.permissions : []);
    const isSuperAdmin = req.user?.committee_role === 'President' || req.user?.role === 'superadmin';
    if (!isSuperAdmin) {
      cleanPermissions = cleanPermissions.filter(p => !p.startsWith('committee.') && !p.startsWith('roles.'));
    }

    const targetRoleType = role_type || (is_trust_role ? 'trust' : (existing?.role_type || 'general'));
    const rawTeam = team !== undefined ? team : (team_name !== undefined ? team_name : undefined);
    const resolvedTeam = rawTeam !== undefined
      ? String(rawTeam || '').trim()
      : (existing ? (existing.team || existing.team_name || '') : '');

    const parsedMembers = sanitizeRoleMembers(members);
    const resolvedMembers = parsedMembers !== undefined ? parsedMembers : (existing ? existing.members || [] : []);

    const parsedDesignations = parseArrayField(designations);
    const resolvedDesignations = parsedDesignations !== undefined
      ? [...new Set(parsedDesignations.map((d) => String(d).trim()).filter(Boolean))]
      : (parsedMembers !== undefined
        ? [...new Set(resolvedMembers.map((m) => m.designation).filter(Boolean))]
        : (existing ? existing.designations || [] : []));

    const payload = {
      name: roleName,
      description: description !== undefined ? String(description).trim() : (existing ? existing.description : ''),
      role_type: targetRoleType,
      is_trust_role: targetRoleType === 'trust',
      village_id: village_id !== undefined ? String(village_id || '').trim() : (existing ? existing.village_id || '' : ''),
      village_name: village_name !== undefined ? String(village_name || '').trim() : (existing ? existing.village_name || '' : ''),
      team: resolvedTeam,
      team_name: team_name !== undefined ? String(team_name || '').trim() : resolvedTeam,
      designation: designation !== undefined ? String(designation || '').trim() : (existing ? existing.designation || '' : ''),
      designations: resolvedDesignations,
      members: resolvedMembers,
      permissions: cleanPermissions,
      status: status !== undefined ? Number(status) : (existing ? existing.status : 1)
    };

    let role;
    if (id) {
      if (!mongoose.isValidObjectId(id)) {
        return apiResponse(res, 400, 'Invalid role id');
      }
      role = await Role.findOneAndUpdate({ _id: id }, payload, { new: true, runValidators: true });
      if (!role) {
        return apiResponse(res, 404, 'Role not found');
      }
    } else {
      role = await Role.create(payload);
    }

    return apiResponse(res, id ? 200 : 201, 'Role saved successfully', formatRole(role));
  } catch (error) {
    if (error.code === 11000) {
      return apiResponse(res, 409, 'Role name already exists');
    }
    return apiResponse(res, 500, 'Error saving role', { error: error.message });
  }
};

const deleteRole = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return apiResponse(res, 400, 'Invalid role id');
    }

    const assignedUsers = await User.countDocuments({
      $and: [
        { role_id: id }
      ]
    });
    if (assignedUsers > 0) {
      return apiResponse(res, 409, 'Role is assigned to users and cannot be deleted');
    }

    const deleted = await Role.findOneAndDelete({ _id: id });
    if (!deleted) {
      return apiResponse(res, 404, 'Role not found');
    }

    return apiResponse(res, 200, 'Role deleted successfully');
  } catch (error) {
    return apiResponse(res, 500, 'Error deleting role', { error: error.message });
  }
};

module.exports = {
  deleteRole,
  getPermissionOptions,
  getRoles,
  getTrustRoleOptions,
  saveRole
};
