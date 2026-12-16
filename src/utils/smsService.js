const axios = require('axios');
const FormData = require('form-data');

const DEFAULT_SMS_URL = 'https://sms.digitalkstechno.com/api/send';
const DEFAULT_UNIQUE_ID = 'TPL-JZ62EB';
const DEFAULT_TYPE = 'app';

const sendSMS = async (number, otp) => {
  try {
    const configuredUrl = (process.env.SMS_BASE_URL || '').trim();
    const baseUrl =
      configuredUrl && !configuredUrl.includes('smsgatewayhub.com')
        ? configuredUrl
        : DEFAULT_SMS_URL;
    const uniqueId = (process.env.SMS_UNIQUE_ID || DEFAULT_UNIQUE_ID).trim();
    const type = (process.env.SMS_TYPE || DEFAULT_TYPE).trim();

    const digits = String(number || '').replace(/\D/g, '');
    const mobile = digits.length >= 10 ? digits.slice(-10) : String(number || '').trim();

    if (!mobile) {
      return { success: false, error: 'Mobile number is required' };
    }

    const formData = new FormData();
    formData.append('unique_id', uniqueId);
    formData.append('number', mobile);
    formData.append('otp', String(otp ?? ''));
    formData.append('type', type);

    const response = await axios.post(baseUrl, formData, {
      headers: {
        ...formData.getHeaders()
      },
      timeout: 20000
    });

    const data = response.data;
    const statusText = typeof data?.status === 'string' ? data.status.toLowerCase() : '';
    const isExplicitFailure =
      data?.status === false ||
      data?.success === false ||
      statusText === 'error' ||
      statusText === 'failed' ||
      statusText === 'fail' ||
      Boolean(data?.error);

    if (!isExplicitFailure) {
      return { success: true, data };
    }

    const errorMsg = data?.message || data?.error || 'Unknown API Error';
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