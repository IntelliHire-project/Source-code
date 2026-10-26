const crypto = require('crypto');
const keys = require('../../key');

const SANDBOX_CHECKOUT_URL = 'https://sandbox.payhere.lk/pay/checkout';
const LIVE_CHECKOUT_URL = 'https://payhere.lk/pay/checkout';

// PayHere server-notify status codes -> local payment statuses.
const NOTIFY_STATUS_MAP = {
  '2': 'paid',
  '0': 'pending',
  '-1': 'failed',
  '-2': 'refunded',
  '-3': 'held',
};

const md5 = (value) =>
  crypto.createHash('md5').update(value).digest('hex').toUpperCase();

const isSandbox = () => keys.payhereSandbox !== false;

const isConfigured = () =>
  Boolean(keys.payhereMerchantId && keys.payhereMerchantSecret);

const getCheckoutUrl = () =>
  isSandbox() ? SANDBOX_CHECKOUT_URL : LIVE_CHECKOUT_URL;

const getNotifyUrl = () =>
  keys.payhereNotifyUrl ||
  `${keys.appUrl || 'http://localhost:8080'}/api/payments/notify`;

/**
 * Hash required by the PayHere checkout (startPayment) call:
 * md5(merchant_id + order_id + amount + currency + merchant_secret).
 * @param {string} orderId
 * @param {string} amount - formatted with 2 decimals, e.g. '2497.50'
 * @param {string} currency
 */
const buildCheckoutHash = (orderId, amount, currency) =>
  md5(`${keys.payhereMerchantId}${orderId}${amount}${currency}${keys.payhereMerchantSecret}`);

/**
 * md5sig verification for PayHere server notifications:
 * md5(merchant_id + order_id + payhere_amount + payhere_currency + status + merchant_secret).
 * @param {object} body - form-encoded notify payload sent by PayHere
 */
const verifyNotifySignature = (body = {}) => {
  if (!body.merchant_id || !body.order_id || !body.md5sig) {
    return false;
  }
  const expected = md5(
    `${body.merchant_id}${body.order_id}${body.payhere_amount}${body.payhere_currency}${body.status}${keys.payhereMerchantSecret}`
  );
  return String(body.md5sig).toUpperCase() === expected;
};

/**
 * Maps a PayHere notify status code to a local payment status.
 * @param {string|number} statusCode
 * @returns {'paid'|'pending'|'failed'|'refunded'|'held'|null}
 */
const mapNotifyStatus = (statusCode) =>
  NOTIFY_STATUS_MAP[String(statusCode)] || null;

module.exports = {
  isSandbox,
  isConfigured,
  getCheckoutUrl,
  getNotifyUrl,
  buildCheckoutHash,
  verifyNotifySignature,
  mapNotifyStatus,
};
