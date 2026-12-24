const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/userModels');
const CommitteeMember = require('../models/committeeMemberModel');
const Role = require('../models/roleModel');
const { ALL_PERMISSION_KEYS } = require('../config/permissions');
const { JWT_SECRET } = require('../config/authConfig');

const isInvalidTokenValue = (token) => {
  if (!token) {
    return true;
  }

  const normalized = token.trim().toLowerCase();

  return [
    'bearer',
    'null',
    'undefined',
    '{{token}}',
    '{{toakn}}',
    '{{admin-toakn}}'
  ].includes(normalized);
};

const getTokenFromRequest = (req) => {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  const tokenHeader = req.headers.token || req.headers['x-auth-token'] || req.headers['x-access-token'];
  const headerValue = authHeader || tokenHeader || req.query?.token;

  if (!headerValue || typeof headerValue !== 'string') {
    return null;
  }

  const trimmedHeader = headerValue.trim();
  const bearerMatch = trimmedHeader.match(/^Bearer\s+(.+)$/i);

  const token = (bearerMatch ? bearerMatch[1] : trimmedHeader).trim();

  return isInvalidTokenValue(token) ? null : token;
};

const { tenantContext } = require('../utils/tenantContext');

const getActiveUserModel = (req) => {
  const conn = req?.tenantConn || (tenantContext.getStore()?.tenantConn);
  if (conn) {
    return conn.models.User || conn.model('User', User.schema);
  }
  return User;
};

const getActiveCommitteeModel = (req) => {
  const conn = req?.tenantConn || (tenantContext.getStore()?.tenantConn);
  if (conn) {
    return conn.models.CommitteeMember || conn.model('CommitteeMember', CommitteeMember.schema);
  }
  return CommitteeMember;
};

const populateRoleIfNeeded = async (conn, doc) => {
  if (!doc || !doc.role_id || typeof doc.role_id === 'object' && doc.role_id.name) {
    return doc;
  }
  try {
    const RoleModel = conn.models.Role || conn.model('Role', Role.schema);
    const roleId = doc.role_id;
    let roleDoc = null;
    if (mongoose.isValidObjectId(roleId)) {
      roleDoc = await RoleModel.findById(roleId).lean();
    }
    if (!roleDoc) {
      roleDoc = await RoleModel.collection.findOne({ _id: String(roleId) });
    }
    if (roleDoc) {
      doc.role_id = roleDoc;
    } else {
      doc.role_id = null;
    }
  } catch (_) {
    doc.role_id = null;
  }
  return doc;
};

const findUserInConnection = async (conn, decoded) => {
  if (!conn) return null;
  const UserModel = conn.models.User || conn.model('User', User.schema);
  const CMModel = conn.models.CommitteeMember || conn.model('CommitteeMember', CommitteeMember.schema);
  const userId = decoded.id || decoded._id || decoded.userId;

  if (userId && mongoose.isValidObjectId(userId)) {
    const user = await UserModel.findById(userId).select('-password').populate('role_id');
    if (user) return user;

    const committeeMember = await CMModel.findById(userId).select('-password').populate('role_id');
    if (committeeMember) {
      const cmObj = committeeMember.toObject ? committeeMember.toObject() : { ...committeeMember };
      cmObj.is_committee = true;
      return cmObj;
    }
  }

  // Fallback for documents whose _id is stored as a plain String instead of ObjectId
  if (userId) {
    const rawUser = await UserModel.collection.findOne(
      { _id: String(userId) },
      { projection: { password: 0 } }
    );
    if (rawUser) {
      return populateRoleIfNeeded(conn, rawUser);
    }

    const rawCm = await CMModel.collection.findOne(
      { _id: String(userId) },
      { projection: { password: 0 } }
    );
    if (rawCm) {
      rawCm.is_committee = true;
      return populateRoleIfNeeded(conn, rawCm);
    }

    const user = await UserModel.findOne({ member_id: String(userId) }).select('-password').populate('role_id');
    if (user) return user;
  }

  if (decoded.member_id) {
    const user = await UserModel.findOne({ member_id: String(decoded.member_id) }).select('-password').populate('role_id');
    if (user) return user;
  }

  if (decoded.number) {
    const user = await UserModel.findOne({ number: String(decoded.number) }).select('-password').populate('role_id');
    if (user) return user;
    const committeeMember = await CMModel.findOne({ number: String(decoded.number) }).select('-password').populate('role_id');
    if (committeeMember) {
      const cmObj = committeeMember.toObject ? committeeMember.toObject() : { ...committeeMember };
      cmObj.is_committee = true;
      return cmObj;
    }
  }

  return null;
};

const findUserFromToken = async (decoded, req) => {
  const activeConn = req?.tenantConn || (tenantContext.getStore()?.tenantConn);

  // 1. Try in current active tenant connection
  if (activeConn) {
    const user = await findUserInConnection(activeConn, decoded);
    if (user) return user;
  }

  // 2. If token contains tenant_code and it is different, try that tenant connection
  if (decoded.tenant_code) {
    try {
      const { getTenantConnection } = require('../config/registryDb');
      const dbName = decoded.tenant_code.startsWith('parivar_') ? decoded.tenant_code : `parivar_${decoded.tenant_code}`;
      const tokenTenantConn = await getTenantConnection(dbName);
      if (tokenTenantConn && tokenTenantConn !== activeConn) {
        const user = await findUserInConnection(tokenTenantConn, decoded);
        if (user) return user;
      }
    } catch (_) { }
  }

  // 3. Fallback to Primary DB connection
  if (mongoose.connection && mongoose.connection !== activeConn) {
    const user = await findUserInConnection(mongoose.connection, decoded);
    if (user) return user;
  }

  return null;
};


const protect = async (req, res, next) => {
  const token = getTokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      status: 401,
      message: 'Unauthorized: Token missing',
      data: []
    });
  }

  if (token.split('.').length !== 3) {
    return res.status(401).json({
      status: 401,
      message: 'Unauthorized: Invalid or expired token',
      data: []
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = await findUserFromToken(decoded, req);

    if (!req.user) {
      return res.status(401).json({
        status: 401,
        message: 'Unauthorized: Invalid or expired token',
        data: []
      });
    }

    // Single-device login check: Invalidate token if user logged in on another device or logged out
    if (decoded.session_id) {
      if (!req.user.session_id || decoded.session_id !== req.user.session_id) {
        return res.status(401).json({
          status: 401,
          message: 'Your account was logged in on another device. You have been logged out.',
          error: 'session_expired_another_device'
        });
      }
    }

    if (req.user.role_id && req.user.role_id.status === 0) {
      return res.status(401).json({
        status: 401,
        message: 'Unauthorized: Your role has been deactivated. Please contact support.',
        data: []
      });
    }

    return next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        status: 401,
        message: 'Unauthorized: Invalid or expired token',
        data: []
      });
    }

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        status: 401,
        message: 'Unauthorized: Invalid or expired token',
        data: []
      });
    }

    console.error('JWT Verification Error:', error.message);
    return res.status(401).json({
      status: 401,
      message: 'Unauthorized: Invalid or expired token',
      data: []
    });
  }
};

const getRolePermissions = (user = {}) => {
  const roleName = user.role_id?.name?.toLowerCase() || user.role_id?.roleName?.toLowerCase() || String(user.role || '').toLowerCase();
  if (roleName === 'admin' || roleName === 'super admin' || user.role === 'superadmin' || user.committee_role === 'President' || user.is_super_admin === true || (user.is_committee === true && (!user.role_id || user.committee_role === 'Admin'))) {
    return ALL_PERMISSION_KEYS;
  }

  const assignedRole = user.role_id;

  if (assignedRole && typeof assignedRole === 'object' && Number(assignedRole.status ?? 1) === 1) {
    return Array.isArray(assignedRole.permissions) ? assignedRole.permissions : [];
  }

  return [];
};

const ADMIN_CONTROLLED_USER_FIELDS = [
  'role',
  'role_id',
  'permissions',
  'is_committee',
  'committee_role',
  'status'
];

const isSameUser = (user = {}, id = '') => {
  const normalizedId = String(id || '');

  return [
    user._id,
    user.id,
    user.member_id
  ].some((value) => value && String(value) === normalizedId);
};

const isAdminUser = (user = {}) => {
  const roleName = user?.role_id?.name?.toLowerCase() || user?.role_id?.roleName?.toLowerCase() || String(user?.role || '').toLowerCase();
  return (
    user.role === 'admin'
    || roleName === 'admin'
    || user.committee_role === 'President'
    || getRolePermissions(user).includes('members.edit')
  );
};

const DECEASED_UPDATE_FIELDS = [
  'is_deceased',
  'death_date',
  'death_time',
  'death_place',
  'death_note',
  'janaza_date',
  'janaza_time',
  'janaza_place',
  'kabrastan',
  'ziyarat_date',
  'ziyarat_time',
  'ziyarat_place',
  'besnu_date',
  'besnu_time',
  'besnu_place'
];

const authorizeUserUpdate = (req, res, next) => {
  const targetId = req.params.id || req.body?.id || req.body?.member_id;
  const isAdmin = isAdminUser(req.user);
  const isSelfUpdate = targetId && isSameUser(req.user, targetId);
  const isRoleUpdate = ADMIN_CONTROLLED_USER_FIELDS.some((field) => (
    req.body && Object.prototype.hasOwnProperty.call(req.body, field)
  ));

  if (isAdmin && isSelfUpdate && isRoleUpdate) {
    return res.status(403).json({ message: 'You cannot change your own role.' });
  }

  if (isAdmin) {
    return next();
  }

  // Check if this is an vafat / Death record update
  const isDeceasedUpdate = Boolean(
    req.body && (
      req.body.is_deceased !== undefined ||
      DECEASED_UPDATE_FIELDS.some(field => Object.prototype.hasOwnProperty.call(req.body, field))
    )
  );

  // Allow authenticated members to record/update vafat details of members
  if (isDeceasedUpdate) {
    // Strip any admin-controlled role fields for security
    ADMIN_CONTROLLED_USER_FIELDS.forEach((field) => {
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, field)) {
        delete req.body[field];
      }
    });
    return next();
  }

  if (!targetId || !isSelfUpdate) {
    return res.status(403).json({
      status: 403,
      message: 'Forbidden: You do not have permission for this action',
      data: []
    });
  }

  ADMIN_CONTROLLED_USER_FIELDS.forEach((field) => {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, field)) {
      delete req.body[field];
    }
  });

  return next();
};

const legacyPermissionFor = (permission) => {
  const legacyMap = {
    'members.': 'users.manage',
    'committee.': 'committee.manage',
    'roles.': 'roles.manage',
    'festivals.': 'festivals.manage',
    'events.': 'events.manage',
    'gallery.': 'gallery.manage',
    'banners.': 'banners.manage',
    'businesses.': 'businesses.manage',
    'news.': 'news.manage',
    'posts.': 'posts.manage',
    'matrimonies.': 'matrimonies.manage',
    'settings.': 'settings.manage',
    'country.': 'masters.manage',
    'state.': 'masters.manage',
    'district.': 'masters.manage',
    'taluka.': 'masters.manage',
    'city.': 'masters.manage',
    'village.': 'masters.manage',
    'area.': 'masters.manage',
    'blood-group.': 'masters.manage',
    'event-category.': 'masters.manage',
    'news.': 'news.manage',
    'notice.': 'notice.manage',
    'reports.': 'reports.view',
    'dashboard.view': 'dashboard.view',
    'users.': 'users.manage',
    'donations.': 'donations.manage',
    'birthday.': 'users.manage',
    'death.': 'users.manage',
    'obituary.': 'users.manage',
    'job-vacancy.': 'job-vacancy.manage',
    'bank-details.': 'masters.manage',
    'expenses.': 'expenses.manage',
    'expense-category.': 'expense-category.manage',
    'appeals.': 'appeals.manage',
    'razorpay.': 'razorpay.manage'
  };

  return Object.entries(legacyMap).find(([prefix]) => permission.startsWith(prefix))?.[1] || permission;
};

const requirePermission = (permission) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      status: 401,
      message: 'Unauthorized: User not authenticated',
      data: []
    });
  }

  const permissions = getRolePermissions(req.user);
  const resolvedPermission = typeof permission === 'function' ? permission(req) : permission;
  const required = Array.isArray(resolvedPermission) ? resolvedPermission : [resolvedPermission];
  const accepted = required.flatMap((item) => [item, legacyPermissionFor(item)]);

  if (accepted.some((item) => permissions.includes(item))) {
    return next();
  }

  return res.status(403).json({
    status: 403,
    message: 'Forbidden: You do not have permission for this action',
    data: []
  });
};

module.exports = { authorizeUserUpdate, getRolePermissions, protect, getTokenFromRequest, requirePermission };
