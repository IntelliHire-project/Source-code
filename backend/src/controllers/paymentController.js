const { randomUUID } = require('crypto');
const path = require('path');
const db = require('../config/db');
const keys = require('../../key');
const { createVacancy } = require('../models/vacancyModel');
const { findRecruiterByUserId } = require('../models/recruiterModel');
const paymentModel = require('../models/paymentModel');
const cloudinaryService = require('../services/cloudinaryService');
const payhereService = require('../services/payhereService');
const { errorResponse, successResponse } = require('../utils/response');

const PAYMENT_AMOUNT = 2497.5;

const hasValidFileSignature = (file) => {
  const buffer = file.buffer;
  if (file.mimetype === 'application/pdf') {
    return buffer.subarray(0, 5).toString() === '%PDF-';
  }
  if (file.mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (file.mimetype === 'image/png') {
    return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (file.mimetype === 'image/webp') {
    return buffer.subarray(0, 4).toString() === 'RIFF'
      && buffer.subarray(8, 12).toString() === 'WEBP';
  }
  return false;
};

const submitBankTransfer = async (req, res) => {
  const file = req.file;
  if (!file || !hasValidFileSignature(file)) {
    return errorResponse(res, 'Upload a valid PDF, JPG, PNG, or WEBP payment slip.', 400);
  }

  let vacancyData;
  try {
    vacancyData = JSON.parse(req.body.vacancy || '{}');
  } catch {
    return errorResponse(res, 'Vacancy information is invalid. Return to the vacancy preview and try again.', 400);
  }
  if (!vacancyData.jobTitle && !vacancyData.title) {
    return errorResponse(res, 'Vacancy information is missing. Return to the vacancy preview and try again.', 400);
  }

  const paymentReference = String(req.body.paymentReference || '');
  if (!/^[A-Za-z0-9-]{6,64}$/.test(paymentReference)) {
    return errorResponse(res, 'Payment reference is invalid. Refresh the page and try again.', 400);
  }

  let uploadedProof;
  let client;
  let transactionStarted = false;
  try {
    const recruiter = await findRecruiterByUserId(req.user.id);
    if (!recruiter) {
      return errorResponse(res, 'Recruiter profile not found.', 403);
    }

    const proofId = `proof-${randomUUID()}`;
    uploadedProof = await cloudinaryService.uploadBuffer(
      file.buffer,
      file.originalname,
      {
        folder: 'intellihire/payment-proofs',
        public_id: proofId,
        type: 'authenticated',
        access_mode: 'authenticated',
      }
    );

    client = await db.connect();
    await client.query('BEGIN');
    transactionStarted = true;

    const vacancy = await createVacancy(
      { ...vacancyData, status: 'pending' },
      req.user.id,
      recruiter.id,
      client
    );

    const result = await client.query(
      `INSERT INTO payment_transactions (
        user_id, vacancy_id, payment_reference, payment_method, status,
        amount, currency, proof_url, proof_public_id, proof_filename
      )
      VALUES ($1, $2, $3, 'bank_transfer', 'pending', $4, 'LKR', $5, $6, $7)
      RETURNING id, vacancy_id, payment_reference, status, amount, currency, created_at`,
      [
        req.user.id,
        vacancy.numericId,
        paymentReference,
        PAYMENT_AMOUNT,
        uploadedProof.secure_url,
        uploadedProof.public_id,
        path.basename(file.originalname),
      ]
    );

    await client.query('COMMIT');
    transactionStarted = false;
    return successResponse(
      res,
      'Payment slip received. Your payment is pending verification.',
      { payment: result.rows[0], vacancy },
      201
    );
  } catch (error) {
    if (transactionStarted && client) {
      await client.query('ROLLBACK');
    }
    if (uploadedProof) {
      try {
        await cloudinaryService.deleteFile(uploadedProof.public_id, {
          type: 'authenticated',
        });
      } catch (cleanupError) {
        console.error('Failed to remove unlinked payment proof:', cleanupError);
      }
    }
    console.error('Error submitting bank transfer:', error);
    if (error.code === '23505') {
      return errorResponse(res, 'This payment reference has already been used. Refresh and submit again.', 409);
    }
    return errorResponse(res, 'Could not submit the bank transfer. Please try again.', 500);
  } finally {
    if (client) client.release();
  }
};

const getBankTransferStatus = async (req, res) => {
  const paymentReference = String(req.params.reference || '');
  if (!/^[A-Za-z0-9-]{6,64}$/.test(paymentReference)) {
    return errorResponse(res, 'Payment reference is invalid.', 400);
  }

  try {
    const result = await db.query(
      `SELECT payment.id, payment.vacancy_id, payment.payment_reference,
        payment.payment_method, payment.status, payment.amount, payment.currency,
        payment.rejection_reason, payment.reviewed_at, payment.created_at,
        vacancy.title AS vacancy_title
       FROM payment_transactions AS payment
       LEFT JOIN vacancies AS vacancy ON vacancy.id = payment.vacancy_id
       WHERE payment.payment_reference = $1
         AND payment.user_id = $2
         AND payment.payment_method = 'bank_transfer'`,
      [paymentReference, req.user.id]
    );
    if (result.rows.length === 0) {
      return errorResponse(res, 'Payment record not found.', 404);
    }
    return successResponse(res, 'Bank transfer status retrieved.', {
      payment: result.rows[0],
    });
  } catch (error) {
    console.error('Error retrieving bank transfer status:', error);
    return errorResponse(res, 'Could not retrieve payment status.', 500);
  }
};

const generateCardPaymentReference = () =>
  `IH-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;

const splitName = (fullName = '') => {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Recruiter', lastName: 'User' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
};

/**
 * Creates (or reuses) a pending card payment and returns the signed PayHere
 * checkout payload. The vacancy is NOT created here — it is created and
 * published once PayHere confirms the payment through the notify webhook.
 */
const initiateCardPayment = async (req, res) => {
  if (!payhereService.isConfigured()) {
    return errorResponse(
      res,
      'Card payments are not configured. Set the PayHere merchant credentials first.',
      503
    );
  }

  let vacancyData;
  try {
    vacancyData = JSON.parse(req.body.vacancy || '{}');
  } catch {
    return errorResponse(res, 'Vacancy information is invalid. Return to the vacancy preview and try again.', 400);
  }
  if (!vacancyData.jobTitle && !vacancyData.title) {
    return errorResponse(res, 'Vacancy information is missing. Return to the vacancy preview and try again.', 400);
  }

  const requestedReference = String(req.body.paymentReference || '');
  if (requestedReference && !/^[A-Za-z0-9-]{6,64}$/.test(requestedReference)) {
    return errorResponse(res, 'Payment reference is invalid. Refresh the page and try again.', 400);
  }

  try {
    const recruiter = await findRecruiterByUserId(req.user.id);
    if (!recruiter) {
      return errorResponse(res, 'Recruiter profile not found.', 403);
    }

    const userResult = await db.query(
      'SELECT full_name, email FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = userResult.rows[0] || {};
    const { firstName, lastName } = splitName(user.full_name);

    // Reuse a still-pending card payment (e.g. after a cancelled checkout or
    // a failed attempt) so retries never create duplicate payment records.
    let payment = null;
    if (requestedReference) {
      const existing = await paymentModel.findPaymentByReference(requestedReference, 'card');
      if (existing && existing.user_id === req.user.id && existing.status === 'pending') {
        await db.query(
          'UPDATE payment_transactions SET vacancy_data = $1, updated_at = NOW() WHERE id = $2',
          [JSON.stringify(vacancyData), existing.id]
        );
        payment = existing;
      }
    }

    if (!payment) {
      const insertResult = await db.query(
        `INSERT INTO payment_transactions (
          user_id, payment_reference, payment_method, status,
          amount, currency, vacancy_data
        )
        VALUES ($1, $2, 'card', 'pending', $3, 'LKR', $4)
        RETURNING id, user_id, payment_reference, payment_method, status, amount, currency, created_at`,
        [
          req.user.id,
          generateCardPaymentReference(),
          PAYMENT_AMOUNT,
          JSON.stringify(vacancyData),
        ]
      );
      payment = insertResult.rows[0];
    }

    const amount = Number(payment.amount).toFixed(2);
    const orderId = payment.payment_reference;
    const baseUrl = keys.appUrl || 'http://localhost:8080';

    const checkout = {
      merchant_id: keys.payhereMerchantId,
      return_url: `${baseUrl}/recruiter/payment-status?method=card`,
      cancel_url: `${baseUrl}/recruiter/payment-status?method=card&cancelled=1`,
      notify_url: payhereService.getNotifyUrl(),
      order_id: orderId,
      items: vacancyData.jobTitle || vacancyData.title || 'Vacancy listing',
      amount,
      currency: payment.currency || 'LKR',
      first_name: firstName || 'Recruiter',
      last_name: lastName || 'User',
      email: user.email || '',
      phone: recruiter.phone_number || '',
      address: recruiter.company_location || 'Colombo',
      city: 'Colombo',
      country: 'Sri Lanka',
      custom_1: String(payment.id),
      hash: payhereService.buildCheckoutHash(orderId, amount, payment.currency || 'LKR'),
      mode: payhereService.isSandbox() ? 'sandbox' : 'live',
    };

    return successResponse(res, 'Checkout session created.', {
      payment: {
        id: payment.id,
        payment_reference: payment.payment_reference,
        payment_method: payment.payment_method,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        created_at: payment.created_at,
      },
      checkout,
      checkoutUrl: payhereService.getCheckoutUrl(),
      sandbox: payhereService.isSandbox(),
    });
  } catch (error) {
    console.error('Error initiating card payment:', error);
    return errorResponse(res, 'Could not start the card payment. Please try again.', 500);
  }
};

/**
 * Public PayHere server-notify (webhook) endpoint. Verifies the md5sig,
 * maps the gateway status and — on success — creates the vacancy and
 * publishes it in the same transaction.
 */
const handlePayhereNotify = async (req, res) => {
  if (!payhereService.isConfigured()) {
    return res.status(503).send('PayHere is not configured.');
  }

  const body = req.body || {};
  if (!payhereService.verifyNotifySignature(body)) {
    console.warn('PayHere notify rejected: invalid md5sig for order', body.order_id || 'unknown');
    return res.status(403).send('Invalid signature');
  }

  const orderId = String(body.order_id || '');
  const mappedStatus = payhereService.mapNotifyStatus(body.status);
  if (!orderId || !mappedStatus) {
    return res.status(400).send('Invalid payload');
  }

  let client;
  let transactionStarted = false;
  try {
    const payment = await paymentModel.findPaymentByReference(orderId, 'card');
    if (!payment) {
      return res.status(404).send('Payment not found');
    }

    if (Number(body.payhere_amount) !== Number(payment.amount) || body.payhere_currency !== payment.currency) {
      console.warn('PayHere notify rejected: amount/currency mismatch for order', orderId);
      return res.status(400).send('Amount mismatch');
    }

    // Already final — acknowledge without changing anything (PayHere retries).
    if (['paid', 'failed', 'refunded'].includes(payment.status)) {
      return res.status(200).send('OK');
    }

    client = await db.connect();
    await client.query('BEGIN');
    transactionStarted = true;

    await paymentModel.updatePaymentGatewayResult(
      payment.id,
      {
        status: mappedStatus,
        gatewayStatus: String(body.status),
        gatewayPaymentId: body.payment_id || null,
        gatewayPayload: body,
      },
      client
    );

    if (mappedStatus === 'paid' && payment.vacancy_id === null) {
      const recruiterResult = await client.query(
        'SELECT id FROM recruiters WHERE user_id = $1',
        [payment.user_id]
      );
      const vacancyData = payment.vacancy_data || {};
      const vacancy = await createVacancy(
        { ...vacancyData, status: 'published' },
        payment.user_id,
        recruiterResult.rows[0]?.id || null,
        client
      );
      await client.query(
        'UPDATE payment_transactions SET vacancy_id = $1, updated_at = NOW() WHERE id = $2',
        [vacancy.numericId, payment.id]
      );
    }

    await client.query('COMMIT');
    transactionStarted = false;
    return res.status(200).send('OK');
  } catch (error) {
    if (transactionStarted && client) {
      await client.query('ROLLBACK');
    }
    console.error('Error handling PayHere notify:', error);
    return res.status(500).send('Error');
  } finally {
    if (client) client.release();
  }
};

/**
 * Recruiter-facing status lookup for card payments (used by the payment
 * status page after PayHere redirects back or while the notify is pending).
 */
const getCardPaymentStatus = async (req, res) => {
  const paymentReference = String(req.params.reference || '');
  if (!/^[A-Za-z0-9-]{6,64}$/.test(paymentReference)) {
    return errorResponse(res, 'Payment reference is invalid.', 400);
  }

  try {
    const payment = await paymentModel.findPaymentByReference(paymentReference, 'card');
    if (!payment || payment.user_id !== req.user.id) {
      return errorResponse(res, 'Payment record not found.', 404);
    }
    return successResponse(res, 'Card payment status retrieved.', { payment });
  } catch (error) {
    console.error('Error retrieving card payment status:', error);
    return errorResponse(res, 'Could not retrieve payment status.', 500);
  }
};

module.exports = {
  submitBankTransfer,
  getBankTransferStatus,
  initiateCardPayment,
  handlePayhereNotify,
  getCardPaymentStatus,
};
