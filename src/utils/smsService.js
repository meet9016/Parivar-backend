const axios = require('axios');
const FormData = require('form-data');

/**
 * Send OTP SMS via Digitalks Techno API.
 * @param {string|number} number - Recipient mobile number.
 * @param {string|number} otp - OTP code to send.
 * @returns {Promise<{success: boolean, data?: any, error?: string}>}
 */
const sendSMS = async (number, otp) => {
  try {
    const apiUrl = process.env.SMS_API_URL || 'https://sms.digitalkstechno.com/api/send';
    const uniqueId = process.env.SMS_UNIQUE_ID || 'TPL-JZ62EB';
    const type = process.env.SMS_TYPE || 'app';

    const mobile = String(number || '').replace(/\D/g, '');
    if (!mobile) {
      console.error('[SMS ERROR] Mobile number is missing');
      return { success: false, error: 'Mobile number is required' };
    }

    const form = new FormData();
    form.append('unique_id', uniqueId);
    form.append('number', mobile);
    form.append('otp', String(otp ?? ''));
    form.append('type', type);

    const response = await axios.post(apiUrl, form, {
      headers: form.getHeaders(),
      timeout: 20000
    });

    const data = response.data;
    const isSuccess =
      data &&
      (data.status === true ||
        data.status === 'true' ||
        data.status === 'success' ||
        data.success === true ||
        (data.status === undefined && data.success === undefined && response.status >= 200 && response.status < 300));

    if (isSuccess) {
      return { success: true, data };
    }

    const errorMsg = (data && (data.message || data.error || data.ErrorMessage)) || 'Unknown API Error';
    console.error(`[SMS ERROR] Failed to send OTP: ${errorMsg}`);
    console.error('[SMS ERROR] API Response:', data);
    return { success: false, error: errorMsg };
  } catch (error) {
    const errorMsg =
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.message ||
      'Unknown error';
    console.error(`[SMS ERROR] Failed to send OTP: ${errorMsg}`);
    console.error('[SMS ERROR] Full error:', error.response?.data || error);
    return { success: false, error: errorMsg };
  }
};

module.exports = { sendSMS };