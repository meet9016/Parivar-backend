const mongoose = require('mongoose');
const Role = require('../models/roleModel');
const User = require('../models/userModels');
const { ACTIONS, ALL_PERMISSION_KEYS, PERMISSION_MODULES, PERMISSIONS } = require('../config/permissions');
const { apiResponse } = require('../utils/apiResponse');
const queryHelper = require('../utils/queryHelper');

const sanitizePermissions = (permissions = []) => {
  const input = Array.isArray(permissions) ? permissions : String(permissions).split(',');
  return [...new Set(input.map((item) => String(item).trim()).filter((item) => ALL_PERMISSION_KEYS.includes(item)))];
};

const formatRole = (role) => ({
  id: String(role._id),
  _id: String(role._id),
  name: role.name,
  description: role.description || '',
  role_type: role.role_type || (role.is_trust_role ? 'trust' : 'general'),
  is_trust_role: Boolean(role.role_type === 'trust' || role.is_trust_role),
  permissions: role.permissions || [],
  permission_count: role.permissions?.length || 0,
  status: role.status ?? 1
});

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

    const { data, pagination } = await queryHelper(Role, req.query, {
      searchFields: ['name', 'description', 'permissions'],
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
    const { name, description, permissions, status, role_type, is_trust_role } = req.body;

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

    const payload = {
      name: roleName,
      description: description !== undefined ? String(description).trim() : (existing ? existing.description : ''),
      role_type: targetRoleType,
      is_trust_role: targetRoleType === 'trust',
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
  saveRole
};
