const jwt = require('jsonwebtoken');
const User = require('../models/userModels');
const { apiResponse } = require('../utils/apiResponse');
const { sendSMS } = require('../utils/smsService');

const { JWT_SECRET, JWT_EXPIRES_IN } = require('../config/authConfig');
const MEMBER_TOKEN_EXPIRES_IN = JWT_EXPIRES_IN;

const requestData = (req) => ({ ...req.query, ...req.body });

const tokenPayloadFor = (member, sessionId = '', tenantCode = '') => ({
  id: member._id,
  first_name: member.first_name || '',
  middle_name: member.middle_name || '',
  last_name: member.last_name || '',
  number: member.number || '',
  session_id: sessionId || member.session_id || '',
  tenant_code: tenantCode || ''
});

const signArchiveToken = (payload) => {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: MEMBER_TOKEN_EXPIRES_IN });
};

const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();
const STATIC_OTP_NUMBERS = {
  '9510582641': '123456',
  '9876543210': '111111',
};
const getStaticConfig = (numStr) => {
  if (!numStr) return null;
  const digits = String(numStr).replace(/\D/g, '').slice(-10);
  return STATIC_OTP_NUMBERS[digits] ? { number: digits, otp: STATIC_OTP_NUMBERS[digits] } : null;
};

const login = async (req, res) => {
  try {
    const { number, otp, fcm, fcm_token } = requestData(req);

    const rawNumberInput = Array.isArray(number) ? number[0] : number;
    if (!rawNumberInput || !String(rawNumberInput).trim()) {
      return apiResponse(res, 400, 'Number is required');
    }

    const rawNumber = String(rawNumberInput).trim();
    const cleanNumber = rawNumber.replace(/\D/g, '').slice(-10);

    const rawOtpInput = Array.isArray(otp) ? otp[0] : otp;
    const cleanOtp = rawOtpInput !== undefined && rawOtpInput !== null ? String(rawOtpInput).trim() : '';

    const numberQuery = {
      $or: [
        { number: rawNumber },
        { number: cleanNumber },
        { number: `+91${cleanNumber}` },
        { number: `91${cleanNumber}` }
      ]
    };

    const matchingUsers = await User.find(numberQuery)
      .sort({ familyHead: -1, _id: 1 })
      .select('-password');

    if (!matchingUsers || matchingUsers.length === 0) {
      return apiResponse(res, 400, 'Invalid number');
    }

    const user = matchingUsers[0];
    const now = new Date();
    const staticConfig = getStaticConfig(rawNumber) || getStaticConfig(user.number);

    if (!cleanOtp) {
      if (staticConfig) {
        const staticExpiry = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours valid
        await User.updateMany(numberQuery, {
          $set: {
            otp: staticConfig.otp,
            otp_expiry: staticExpiry,
            otp_last_sent: now
          }
        });
        console.log(`[AUTH] Static OTP ${staticConfig.otp} set for test number ${cleanNumber} (No SMS sent)`);
        return apiResponse(res, 200, 'OTP sent successfully', { otp: staticConfig.otp });
      }

      // 1. Check & Reset Daily Rate Limit Tracker if 24 hours have passed
      const shouldResetDay = !user.otp_reset_day || now - new Date(user.otp_reset_day) >= 24 * 60 * 60 * 1000;
      const nextOtpCount = shouldResetDay ? 1 : (user.otp_count || 0) + 1;
      const nextResetDay = shouldResetDay ? now : user.otp_reset_day;

      // 2. Cooldown Control: Must wait 1 minute before requesting a resend
      if (user.otp_last_sent && (now - new Date(user.otp_last_sent) < 60 * 1000)) {
        const secondsLeft = Math.ceil((60 * 1000 - (now - new Date(user.otp_last_sent))) / 1000);
        return apiResponse(res, 429, `Please wait ${secondsLeft} seconds before requesting another OTP.`);
      }

      const generatedOtp = generateOTP();
      const otpExpiry = new Date(now.getTime() + 10 * 60 * 1000);

      // Update OTP across all accounts sharing this mobile number for deterministic verification
      await User.updateMany(numberQuery, {
        $set: {
          otp: generatedOtp,
          otp_expiry: otpExpiry,
          otp_last_sent: now
        }
      });
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            otp_count: nextOtpCount,
            otp_reset_day: nextResetDay
          }
        }
      );

      // Dispatch via SMS gateway helper
      const smsResult = await sendSMS(cleanNumber, generatedOtp);

      if (!smsResult.success) {
        console.warn(`[AUTH WARNING] SMS delivery failed for ${cleanNumber}: ${smsResult.error}`);
        // Still return 200 but inform user of SMS issue
        return apiResponse(res, 200, 'OTP generated but SMS delivery may have failed. Please check your network or try again.');
      }

      return apiResponse(res, 200, 'OTP sent successfully');
    }

    // ==========================================
    // SCENARIO B: VERIFY OTP
    // ==========================================
    const isStaticMatch = staticConfig && (cleanOtp === staticConfig.otp || cleanOtp === '1234');
    let verifiedUser = user;

    if (!isStaticMatch) {
      // 1. Check if an OTP transaction exists and matches on any account sharing this number
      const matchedOtpUser = matchingUsers.find(
        (u) => u.otp !== null && u.otp !== undefined && String(u.otp).trim() === cleanOtp
      );

      if (!matchedOtpUser) {
        return apiResponse(res, 400, 'Invalid OTP');
      }

      // 2. Check if the 10-minute expiration has passed
      if (!matchedOtpUser.otp_expiry || now > new Date(matchedOtpUser.otp_expiry)) {
        return apiResponse(res, 400, 'OTP has expired');
      }

      verifiedUser = matchedOtpUser;
    }

    // 3. Clear token states immediately to avoid replay attacks
    await User.updateMany(numberQuery, {
      $set: {
        otp: null,
        otp_expiry: null
      }
    });

    // Single-device login: Generate new unique session_id to invalidate older devices
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const userUpdates = { session_id: sessionId };
    const resolvedFcm = String(fcm_token ?? fcm ?? '').trim();
    if (resolvedFcm) {
      userUpdates.fcm_token = resolvedFcm;
      userUpdates.fcm = resolvedFcm;
    }
    await User.updateOne({ _id: verifiedUser._id }, { $set: userUpdates });
    verifiedUser.session_id = sessionId;

    // 4. Issue Session Tokens with 48h validity & session tracking
    let tenantSlug = req.headers['x-tenant-id']?.toLowerCase() || '';
    if (!tenantSlug && req.hostname && req.hostname.endsWith('.parivar.me')) {
      const parts = req.hostname.split('.');
      if (parts.length >= 3 && parts[0] !== 'www') tenantSlug = parts[0].toLowerCase();
    }

    const payload = tokenPayloadFor(verifiedUser, sessionId, tenantSlug);
    const token = signArchiveToken(payload);

    return apiResponse(res, 200, 'Login successful', { token, user: payload });

  } catch (error) {
    return apiResponse(res, 500, 'Error in login', { error: error.message });
  }
};

const logout = async (req, res) => {
  try {
    const { getTokenFromRequest } = require('../middleware/auth');
    const token = getTokenFromRequest(req);
    let userId = req.user?._id || req.user?.id;
    let decodedSessionId = null;

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET, { ignoreExpiration: true });
        if (!userId) userId = decoded.id || decoded._id || decoded.userId;
        decodedSessionId = decoded.session_id || null;
      } catch (_) { }
    }

    const reqFcmToken = (req.body?.fcm_token || req.query?.fcm_token || '').trim();
    const UserModel = req.tenantConn?.models?.User || User;

    if (userId) {
      const user = await UserModel.findById(userId);
      if (user) {
        // Only clear session_id if this logout came from the active session
        // (Prevents an already-invalidated older device from logging out the newer active device)
        if (!decodedSessionId || decodedSessionId === user.session_id) {
          user.session_id = null;
        }

        // Only clear fcm_token if it belongs to this device or matches current active token
        if (!reqFcmToken || reqFcmToken === user.fcm_token) {
          user.fcm_token = '';
        }

        await user.save();
      }
    }

    return apiResponse(res, 200, 'Logged out successfully');
  } catch (error) {
    console.error('[LOGOUT ERROR]:', error);
    return apiResponse(res, 200, 'Logged out successfully');
  }
};

const versionCode = async (req, res) => {
  return apiResponse(res, 200, 'Version code fetch successfully', []);
};

module.exports = { login, logout, versionCode };