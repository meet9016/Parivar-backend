const ActivityLog = require('../models/activityLogModel');
const { tenantContext } = require('./tenantContext');

const SENSITIVE_KEYS = new Set([
  'password',
  'otp',
  'otp_expiry',
  'otp_last_sent',
  'otp_count',
  'otp_reset_day',
  'fcm',
  'fcm_token',
  'fcm_tokens',
  'session_id',
  'session_ids',
  '__v'
]);

const formatIST = (dateInput = new Date()) => {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    return { date: '', time: '', isoDate: '' };
  }

  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(d); // DD/MM/YYYY

  const isoParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d); // YYYY-MM-DD

  const timeParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }).format(d); // hh:mm:ss AM/PM

  return { date: dateParts, time: timeParts, isoDate: isoParts };
};

const getClientIp = (req) => {
  if (!req) return '';
  const forwarded = req.headers?.['x-forwarded-for'];
  if (forwarded && typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.headers?.['x-real-ip'] || req.ip || req.socket?.remoteAddress || '';
};

const sanitizeValue = (value, depth = 0) => {
  if (value === null || value === undefined) return value;
  if (depth > 3) return '[Nested]';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'object' && value._bsontype === 'ObjectId') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
    if (value.length > 20) sliced.push(`... (+${value.length - 20} more)`);
    return sliced;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key)) continue;
      out[key] = sanitizeValue(val, depth + 1);
    }
    return out;
  }
  return String(value);
};

const sanitizeSnapshot = (doc) => {
  if (!doc) return null;
  try {
    const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return sanitizeValue(raw, 0);
  } catch (_) {
    return null;
  }
};

const extractFullName = (obj = {}) => {
  if (obj.name && String(obj.name).trim()) return String(obj.name).trim();
  return [obj.first_name, obj.middle_name, obj.last_name]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean)
    .join(' ');
};

const extractActor = (req, fallbackUser = null) => {
  const user = fallbackUser || req?.user || {};
  const roleName =
    user.role_name ||
    (typeof user.role_id === 'object' && user.role_id?.name) ||
    user.committee_role ||
    user.designation ||
    user.role ||
    'Member';

  let userType = 'member';
  if (user.is_super_admin || String(roleName).toLowerCase() === 'admin' || String(roleName).toLowerCase() === 'super admin' || user.role === 'admin') {
    userType = 'admin';
  } else if (user.is_committee) {
    userType = 'committee';
  }

  return {
    user_id: String(user.id || user._id || ''),
    user_name: extractFullName(user) || 'Unknown User',
    user_email: String(user.email || '').trim().toLowerCase(),
    user_number: String(user.number || '').trim(),
    user_role: String(roleName || 'Member').trim(),
    user_type: userType
  };
};

const getLogModel = (conn = null, req = null) => {
  const resolvedConn = conn || req?.tenantConn || tenantContext.getStore()?.tenantConn;
  if (resolvedConn && resolvedConn.models) {
    return resolvedConn.models.ActivityLog || resolvedConn.model('ActivityLog', ActivityLog.schema);
  }
  return ActivityLog;
};

const logLoginActivity = async ({ req, user, userType, sessionId = '', conn = null } = {}) => {
  try {
    const now = new Date();
    const { date, time } = formatIST(now);
    const actor = extractActor(req, user);
    if (userType) actor.user_type = userType;

    const LogModel = getLogModel(conn, req);
    await LogModel.create({
      action: 'LOGIN',
      status: 'ACTIVE',
      ...actor,
      session_id: sessionId || user?.session_id || '',
      module: 'Auth',
      record_id: actor.user_id,
      record_name: actor.user_name,
      description: `${actor.user_name} logged in${actor.user_email ? ` (${actor.user_email})` : ''}`,
      date,
      time,
      ip_address: getClientIp(req),
      user_agent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
      method: req?.method || 'POST',
      path: req?.originalUrl || '',
      timestamp: now
    });
  } catch (err) {
    console.error('[ActivityLogger] Failed to log LOGIN:', err.message);
  }
};

const logLogoutActivity = async ({ req, user, sessionId = '', conn = null } = {}) => {
  try {
    const now = new Date();
    const { date, time } = formatIST(now);
    const actor = extractActor(req, user);
    const LogModel = getLogModel(conn, req);

    // Mark matching active login entry as logged out
    if (sessionId) {
      await LogModel.updateMany(
        { action: 'LOGIN', session_id: sessionId, status: 'ACTIVE' },
        {
          $set: {
            status: 'LOGGED_OUT',
            logout_at: now,
            logout_date: date,
            logout_time: time
          }
        }
      );
    } else if (actor.user_id) {
      const latestActive = await LogModel.findOne({
        action: 'LOGIN',
        user_id: actor.user_id,
        status: 'ACTIVE'
      }).sort({ timestamp: -1 });
      if (latestActive) {
        latestActive.status = 'LOGGED_OUT';
        latestActive.logout_at = now;
        latestActive.logout_date = date;
        latestActive.logout_time = time;
        await latestActive.save();
      }
    }

    await LogModel.create({
      action: 'LOGOUT',
      status: 'LOGGED_OUT',
      ...actor,
      session_id: sessionId || '',
      module: 'Auth',
      record_id: actor.user_id,
      record_name: actor.user_name,
      description: `${actor.user_name} logged out${actor.user_email ? ` (${actor.user_email})` : ''}`,
      date,
      time,
      ip_address: getClientIp(req),
      user_agent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
      method: req?.method || 'POST',
      path: req?.originalUrl || '',
      timestamp: now
    });
  } catch (err) {
    console.error('[ActivityLogger] Failed to log LOGOUT:', err.message);
  }
};

const logDeleteActivity = async ({
  req,
  module = 'Record',
  recordId = '',
  recordName = '',
  description = '',
  deletedData = null,
  conn = null
} = {}) => {
  try {
    const now = new Date();
    const { date, time } = formatIST(now);
    const actor = extractActor(req);
    const LogModel = getLogModel(conn, req);

    const safeRecordId = String(recordId || req?.params?.id || '');
    const safeRecordName = String(recordName || '').trim();
    const desc =
      description ||
      `${actor.user_name} deleted ${module}${safeRecordName ? ` "${safeRecordName}"` : ''}${safeRecordId ? ` (ID: ${safeRecordId})` : ''}`;

    await LogModel.create({
      action: 'DELETE',
      status: 'DELETED',
      ...actor,
      module,
      record_id: safeRecordId,
      record_name: safeRecordName,
      description: desc,
      deleted_data: sanitizeSnapshot(deletedData),
      date,
      time,
      ip_address: getClientIp(req),
      user_agent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
      method: req?.method || 'DELETE',
      path: req?.originalUrl || '',
      timestamp: now
    });
  } catch (err) {
    console.error('[ActivityLogger] Failed to log DELETE:', err.message);
  }
};

const logUpdateActivity = async ({
  req,
  module = 'Record',
  recordId = '',
  recordName = '',
  description = '',
  changedFields = [],
  conn = null
} = {}) => {
  try {
    const now = new Date();
    const { date, time } = formatIST(now);
    const actor = extractActor(req);
    const LogModel = getLogModel(conn, req);

    const safeRecordId = String(recordId || req?.params?.id || '');
    const safeRecordName = String(recordName || '').trim();
    const safeFields = Array.isArray(changedFields)
      ? changedFields.filter((f) => f && !SENSITIVE_KEYS.has(f)).slice(0, 30)
      : [];

    const desc =
      description ||
      `${actor.user_name} edited ${module}${safeRecordName ? ` "${safeRecordName}"` : ''}${safeRecordId ? ` (ID: ${safeRecordId})` : ''}`;

    await LogModel.create({
      action: 'UPDATE',
      status: 'UPDATED',
      ...actor,
      module,
      record_id: safeRecordId,
      record_name: safeRecordName,
      description: desc,
      changed_fields: safeFields,
      date,
      time,
      ip_address: getClientIp(req),
      user_agent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
      method: req?.method || 'PUT',
      path: req?.originalUrl || '',
      timestamp: now
    });
  } catch (err) {
    console.error('[ActivityLogger] Failed to log UPDATE:', err.message);
  }
};

module.exports = {
  formatIST,
  getClientIp,
  sanitizeSnapshot,
  extractActor,
  extractFullName,
  logLoginActivity,
  logLogoutActivity,
  logUpdateActivity,
  logDeleteActivity
};
