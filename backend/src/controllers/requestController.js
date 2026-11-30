const db = require('../config/database');
const notificationService = require('../services/notificationService');
const {
  computeServiceRequestFee,
  generateNextRequestNumber,
} = require('../utils/cardChequeHelper');
const { t } = require('../utils/i18n');

/**
 * Submit a new service request
 */
async function createRequest(req, res, next) {
  const client = await db.getClient();
  try {
    const { service_id, subject, details } = req.body;
    const customerId = req.user.customer_id;

    if (!customerId) {
      return res.status(403).json({
        success: false,
        message: t(req, 'শুধুমাত্র নিবন্ধিত গ্রাহকরাই সার্ভিস আবেদন জমা দিতে পারবেন।', 'Only registered customers can submit service requests.'),
      });
    }

    if (!service_id || !subject) {
      return res.status(400).json({
        success: false,
        message: t(req, 'সার্ভিসের ধরন এবং বিষয় প্রদান করা আবশ্যক।', 'Service category and subject are required.'),
      });
    }

    // Verify service exists and is active
    const serviceRes = await client.query('SELECT * FROM services WHERE id = $1 AND is_active = TRUE', [service_id]);
    if (serviceRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: t(req, 'নির্বাচিত ব্যাংকিং সেবাটি পাওয়া যায়নি।', 'Selected banking service is not available.'),
      });
    }
    const service = serviceRes.rows[0];

    await client.query('BEGIN');

    // Lock customer record to enforce operational status & atomic fee deduction
    const custRes = await client.query(
      `SELECT id, account_number, balance, kyc_status, account_operational_status, card_number, card_status
       FROM customers
       WHERE id = $1 FOR UPDATE`,
      [customerId]
    );
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Customer profile not found.' });
    }
    const customer = custRes.rows[0];

    if (customer.account_operational_status === 'Closed') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: t(
          req,
          'এই ব্যাংক অ্যাকাউন্টটি বন্ধ (Closed) রয়েছে। নতুন সার্ভিস আবেদন করার আগে অ্যাকাউন্ট পুনরায় চালু করুন।',
          'This bank account is Closed. Please reopen your account before submitting a new service request.'
        ),
      });
    }

    const { feeAmount, includesCard, includesCheque, requestedLeaves } = computeServiceRequestFee(
      service.service_code,
      req.body
    );

    if (service.service_code === 'CARD_ACTIVATE' && customer.card_status === 'Active') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(req, 'আপনার ডেবিট কার্ডটি ইতিমধ্যেই অ্যাক্টিভ রয়েছে।', 'Your debit card is already active.'),
      });
    }

    if (service.service_code === 'CARD_RENEW' && (!customer.card_number || customer.card_status === 'Not Issued')) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'নবায়ন (Renewal) করার জন্য এখনো কোনো সক্রিয়/ইস্যুকৃত ডেবিট কার্ড পাওয়া যায়নি।',
          'No issued debit card found to renew.'
        ),
      });
    }

    let updatedBalance = parseFloat(customer.balance || 0);
    if (feeAmount > 0) {
      if (updatedBalance < feeAmount) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_BALANCE',
          required_fee: feeAmount,
          available_balance: updatedBalance,
          message: t(
            req,
            `অপর্যাপ্ত ব্যালেন্স! এই সেবার জন্য ৳${feeAmount.toFixed(2)} টাকা ফি প্রযোজ্য (বর্তমান ব্যালেন্স: ৳${updatedBalance.toFixed(2)})। অনুগ্রহ করে ডিপোজিট করে আবার চেষ্টা করুন।`,
            `Insufficient balance! This service requires a fee of BDT ${feeAmount.toFixed(2)} (current balance: BDT ${updatedBalance.toFixed(2)}). Please deposit funds and try again.`
          ),
        });
      }

      const debitRes = await client.query(
        `UPDATE customers
         SET balance = balance - $1, updated_at = NOW()
         WHERE id = $2
         RETURNING balance`,
        [feeAmount, customerId]
      );
      updatedBalance = parseFloat(debitRes.rows[0].balance);
    }

    const requestNumber = await generateNextRequestNumber(client);
    const isInstantReviewService =
      feeAmount > 0 ||
      ['CARD_ACTIVATE', 'CARD_REPLACE', 'CARD_RENEW', 'CHEQUE_BOOK', 'CARD_AND_CHEQUE', 'CARD_NEW', 'ACC_UPDATE'].includes(service.service_code);
    const initialStatus = isInstantReviewService ? 'Pending Admin Review' : 'Submitted';

    // Insert request
    const insertQuery = `
      INSERT INTO service_requests (
        request_number, customer_id, service_id, subject, details, status,
        fee_amount, requested_leaves, includes_card, includes_cheque, submitted_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)
      RETURNING *
    `;
    const reqRes = await client.query(insertQuery, [
      requestNumber,
      customerId,
      service_id,
      subject.trim(),
      details ? details.trim() : null,
      initialStatus,
      feeAmount,
      requestedLeaves,
      includesCard,
      includesCheque,
    ]);
    const newRequest = reqRes.rows[0];

    // Record fee debit transaction in ledger if fee charged
    if (feeAmount > 0) {
      let feeLabel = `${service.name} Fee`;
      if (includesCard && includesCheque) {
        feeLabel = `Card Replacement + Cheque Book Bundle Fee (${feeAmount} BDT)`;
      } else if (includesCheque) {
        feeLabel = `Cheque Book Fee (${requestedLeaves} leaves - ${feeAmount} BDT)`;
      } else if (includesCard) {
        feeLabel = `Lost/Damaged Card Replacement Fee (${feeAmount} BDT)`;
      }

      const txnNum = `TXN-FEE-${Date.now()}-${customerId}`;
      await client.query(
        `INSERT INTO real_transactions (
           transaction_number, customer_id, account_number, type, amount,
           counterparty_account, counterparty_name, reference, balance_after
         )
         VALUES ($1, $2, $3, 'Fee', $4, 'SMART_BANK_FEES', 'Smart Banking PLC Fee Desk', $5, $6)`,
        [txnNum, customerId, customer.account_number, feeAmount, `${feeLabel} (${requestNumber})`, updatedBalance]
      );
    }

    // Record initial status in request_status_history
    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, NULL, $2, $3, $4)`,
      [
        newRequest.id,
        initialStatus,
        req.user.id,
        feeAmount > 0
          ? `Customer submitted request. Service fee BDT ${feeAmount.toFixed(2)} deducted from account.`
          : 'Customer created and submitted request form.',
      ]
    );

    // Create in-app notification inside transaction
    await notificationService.createNotification({
      userId: req.user.id,
      requestId: newRequest.id,
      client,
      title: 'Service Request Submitted',
      message:
        feeAmount > 0
          ? `Your request (${requestNumber}) for "${service.name}" was submitted. Fee BDT ${feeAmount.toFixed(2)} deducted (New balance: BDT ${updatedBalance.toFixed(2)}).`
          : `Your request (${requestNumber}) for "${service.name}" was submitted successfully. Please attach any supporting documents if required.`,
    });

    // Record audit log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'REQUEST_SUBMITTED', 'service_requests', $2, $3, $4)`,
      [
        req.user.id,
        String(newRequest.id),
        JSON.stringify({
          request_number: requestNumber,
          service: service.service_code,
          fee_charged: feeAmount,
          includes_card: includesCard,
          includes_cheque: includesCheque,
        }),
        req.ip || '127.0.0.1',
      ]
    );

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message:
        feeAmount > 0
          ? t(
              req,
              `✅ আবেদন ${requestNumber} সফলভাবে জমা হয়েছে! সার্ভিস ফি ৳${feeAmount.toFixed(2)} অ্যাকাউন্ট থেকে কর্তন করা হয়েছে।`,
              `✅ Request ${requestNumber} submitted! Service fee of BDT ${feeAmount.toFixed(2)} deducted from your account.`
            )
          : t(
              req,
              `✅ আবেদন ${requestNumber} সফলভাবে তৈরি হয়েছে!`,
              `Request ${requestNumber} created successfully!`
            ),
      request: newRequest,
      fee_charged: feeAmount,
      new_balance: updatedBalance,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Get all requests submitted by the current authenticated customer
 */
async function getCustomerRequests(req, res, next) {
  try {
    const customerId = req.user.customer_id;
    if (!customerId) {
      return res.status(403).json({ success: false, message: 'Customer profile required.' });
    }

    const { status, limit = 20, page = 1 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    let whereClause = `WHERE sr.customer_id = $1`;
    const params = [customerId];

    if (status) {
      params.push(status);
      whereClause += ` AND sr.status = $${params.length}`;
    }

    const countQuery = `SELECT COUNT(*) FROM service_requests sr ${whereClause}`;
    const countRes = await db.query(countQuery, params);
    const total = parseInt(countRes.rows[0].count, 10);

    const query = `
      SELECT sr.*, s.name AS service_name, s.service_code, s.category AS service_category,
             COUNT(rd.id) AS document_count
      FROM service_requests sr
      JOIN services s ON s.id = sr.service_id
      LEFT JOIN request_documents rd ON rd.request_id = sr.id
      ${whereClause}
      GROUP BY sr.id, s.name, s.service_code, s.category
      ORDER BY sr.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    params.push(parseInt(limit, 10), offset);
    const result = await db.query(query, params);

    res.json({
      success: true,
      requests: result.rows,
      pagination: {
        total,
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        totalPages: Math.ceil(total / parseInt(limit, 10)),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Get single request details by ID
 */
async function getRequestById(req, res, next) {
  try {
    const { requestId } = req.params;

    const parsedId = parseInt(requestId, 10);
    if (isNaN(parsedId)) {
      return res.status(400).json({ success: false, message: 'Invalid request ID format.' });
    }

    const requestQuery = `
      SELECT sr.*, s.name AS service_name, s.service_code, s.description AS service_description,
             u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
             c.customer_reference, c.account_number, c.address AS customer_address,
             c.card_status, c.cheque_book_number, c.cheque_book_leaves_remaining, c.cheque_book_status,
             admin_u.full_name AS assigned_admin_name
      FROM service_requests sr
      JOIN services s ON s.id = sr.service_id
      JOIN customers c ON c.id = sr.customer_id
      JOIN users u ON u.id = c.user_id
      LEFT JOIN admins a ON a.id = sr.assigned_admin_id
      LEFT JOIN users admin_u ON admin_u.id = a.user_id
      WHERE sr.id = $1
    `;
    const reqRes = await db.query(requestQuery, [requestId]);

    if (reqRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Service request not found.' });
    }

    const requestData = reqRes.rows[0];

    // Check authorization: Customer can only view their own request
    if (req.user.role === 'CUSTOMER' && requestData.customer_id !== req.user.customer_id) {
      return res.status(403).json({ success: false, message: 'Access denied to this service request.' });
    }

    // Fetch documents
    const docQuery = `
      SELECT rd.*, dt.name AS document_type_name, dt.description AS document_type_description
      FROM request_documents rd
      JOIN document_types dt ON dt.id = rd.document_type_id
      WHERE rd.request_id = $1
      ORDER BY rd.created_at ASC
    `;
    const docRes = await db.query(docQuery, [requestId]);

    // Fetch required documents for this service
    const reqDocQuery = `
      SELECT sdr.*, dt.name AS document_name
      FROM service_document_requirements sdr
      JOIN document_types dt ON dt.id = sdr.document_type_id
      WHERE sdr.service_id = $1
    `;
    const reqDocRes = await db.query(reqDocQuery, [requestData.service_id]);

    // Fetch all available document types so customers can upload additional supporting images/docs
    const allDocTypesRes = await db.query('SELECT id, name, description FROM document_types ORDER BY id ASC');

    // Fetch status history
    const historyQuery = `
      SELECT rsh.*, u.full_name AS changed_by_name, u.role AS changed_by_role
      FROM request_status_history rsh
      JOIN users u ON u.id = rsh.changed_by_user_id
      WHERE rsh.request_id = $1
      ORDER BY rsh.created_at ASC
    `;
    const historyRes = await db.query(historyQuery, [requestId]);

    res.json({
      success: true,
      request: requestData,
      documents: docRes.rows,
      requirements: reqDocRes.rows,
      documentTypes: allDocTypesRes.rows,
      statusHistory: historyRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Cancel a request (customer initiated)
 */
async function cancelRequest(req, res, next) {
  const client = await db.getClient();
  try {
    const { requestId } = req.params;
    const { remarks } = req.body;

    const findReq = await client.query('SELECT * FROM service_requests WHERE id = $1', [requestId]);
    if (findReq.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Service request not found.' });
    }

    const existingReq = findReq.rows[0];

    // Must be owner
    if (existingReq.customer_id !== req.user.customer_id) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    // Cancellation business rule: only before final decision or physical issuance
    if (['Approved', 'Ready for Pickup', 'Delivered', 'Rejected', 'Completed', 'Cancelled'].includes(existingReq.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel a request that is already in '${existingReq.status}' status.`,
      });
    }

    await client.query('BEGIN');

    await client.query(
      `UPDATE service_requests SET status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [requestId]
    );

    const paidFee = parseFloat(existingReq.fee_amount || 0);
    if (paidFee > 0) {
      const refRes = await client.query(
        `UPDATE customers SET balance = balance + $1, updated_at = NOW() WHERE id = $2 RETURNING account_number, balance`,
        [paidFee, existingReq.customer_id]
      );
      if (refRes.rows.length > 0) {
        await client.query(
          `INSERT INTO real_transactions (
             transaction_number, customer_id, account_number, type, amount,
             counterparty_account, counterparty_name, reference, balance_after
           )
           VALUES ($1, $2, $3, 'Refund', $4, 'SMART_BANK_FEES', 'Smart Banking PLC Fee Refund', $5, $6)`,
          [
            `TXN-REF-${Date.now()}-${existingReq.customer_id}`,
            existingReq.customer_id,
            refRes.rows[0].account_number,
            paidFee,
            `Fee Refund on Request Cancellation (${existingReq.request_number})`,
            parseFloat(refRes.rows[0].balance),
          ]
        );
      }
    }

    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, $2, 'Cancelled', $3, $4)`,
      [requestId, existingReq.status, req.user.id, remarks || 'Cancelled by customer']
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Service request has been cancelled successfully.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  createRequest,
  getCustomerRequests,
  getRequestById,
  cancelRequest,
};

