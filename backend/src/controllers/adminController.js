const db = require('../config/database');
const reportService = require('../services/reportService');
const notificationService = require('../services/notificationService');
const emailService = require('../services/emailService');
const { t } = require('../utils/i18n');
const {
  STARTER_CHEQUE_LEAVES,
  CARD_ANNUAL_FEE,
  CARD_VALIDITY_YEARS,
  maskCardNumber,
  generateCvcCode,
  computeCardLifecycleInfo,
  generateUniqueCardNumber,
  generateChequeBookNumber,
  generateExpiryDate,
  processAnnualCardFeeForCustomer,
  syncOpenRequestsStatus,
} = require('../utils/cardChequeHelper');

/**
 * Admin Dashboard statistics
 */
async function getDashboard(req, res, next) {
  try {
    const summary = await reportService.getDashboardSummary();
    res.json({
      success: true,
      summary,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Build consistent customer/account/card search clause (handles spaced & unspaced 16-digit card numbers)
 */
function appendCustomerSearchCondition(whereClauses, params, search, extraColumns = []) {
  const clean = String(search || '').trim();
  if (!clean) return;
  const compact = clean.replace(/\s+/g, '');
  params.push(`%${clean}%`);
  const idx = params.length;
  params.push(`%${compact}%`);
  const idxCompact = params.length;

  const cols = [
    `u.full_name ILIKE $${idx}`,
    `u.email ILIKE $${idx}`,
    `c.customer_reference ILIKE $${idx}`,
    `c.account_number ILIKE $${idx}`,
    `COALESCE(c.card_number, '') ILIKE $${idx}`,
    `REPLACE(COALESCE(c.card_number, ''), ' ', '') ILIKE $${idxCompact}`,
    ...extraColumns.map((col) => `COALESCE(${col}, '') ILIKE $${idx}`)
  ];
  whereClauses.push(`(${cols.join(' OR ')})`);
}

/**
 * List all customers with search and pagination
 */
async function getCustomers(req, res, next) {
  try {
    const { search, limit = 20, page = 1 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const whereClauses = [`u.role = 'CUSTOMER'`];
    const params = [];
    appendCustomerSearchCondition(whereClauses, params, search);
    const whereClause = `WHERE ${whereClauses.join(' AND ')}`;

    const countQuery = `
      SELECT COUNT(*) FROM users u
      JOIN customers c ON c.user_id = u.id
      ${whereClause}
    `;
    const countRes = await db.query(countQuery, params);
    const total = parseInt(countRes.rows[0].count, 10);

    const query = `
      SELECT u.id AS user_id, u.full_name, u.email, u.phone, u.is_active, u.created_at,
             c.id AS customer_id, c.customer_reference, c.account_number, c.account_type,
             c.balance, c.kyc_status, c.account_operational_status, c.address,
             c.card_number, c.card_cvc, c.card_status, c.card_expiry_date, c.card_ready_email_sent,
             c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid, c.card_annual_fee_hold, c.card_renewal_count,
             c.cheque_book_number, c.cheque_book_leaves_remaining, c.cheque_book_status, c.cheque_ready_email_sent,
             c.initial_card_issued, c.initial_cheque_book_issued,
             COUNT(sr.id) AS total_requests
      FROM users u
      JOIN customers c ON c.user_id = u.id
      LEFT JOIN service_requests sr ON sr.customer_id = c.id
      ${whereClause}
      GROUP BY u.id, c.id
      ORDER BY u.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    params.push(parseInt(limit, 10), offset);
    const result = await db.query(query, params);
    const enriched = result.rows.map((row) => ({
      ...row,
      card_number_masked: row.card_number ? maskCardNumber(row.card_number) : null,
      card_lifecycle: computeCardLifecycleInfo(row),
    }));

    res.json({
      success: true,
      customers: enriched,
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
 * Admin request queue with rich filters
 */
async function getAdminRequests(req, res, next) {
  try {
    const { status, serviceId, search, limit = 20, page = 1 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    let whereClauses = [];
    let params = [];

    if (status) {
      params.push(status);
      whereClauses.push(`sr.status = $${params.length}`);
    }

    if (serviceId) {
      params.push(serviceId);
      whereClauses.push(`sr.service_id = $${params.length}`);
    }

    if (search) {
      appendCustomerSearchCondition(whereClauses, params, search, ['sr.request_number', 'sr.subject']);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const countQuery = `
      SELECT COUNT(*)
      FROM service_requests sr
      JOIN customers c ON c.id = sr.customer_id
      JOIN users u ON u.id = c.user_id
      ${whereSql}
    `;
    const countRes = await db.query(countQuery, params);
    const total = parseInt(countRes.rows[0].count, 10);

    const query = `
      SELECT sr.*, s.name AS service_name, s.service_code,
             u.full_name AS customer_name, u.email AS customer_email,
             c.customer_reference, c.account_number, c.card_number, c.card_status,
             COUNT(rd.id) AS document_count,
             COUNT(rd.id) FILTER (WHERE rd.ai_validation_status = 'Completed') AS ai_validated_count
      FROM service_requests sr
      JOIN services s ON s.id = sr.service_id
      JOIN customers c ON c.id = sr.customer_id
      JOIN users u ON u.id = c.user_id
      LEFT JOIN request_documents rd ON rd.request_id = sr.id
      ${whereSql}
      GROUP BY sr.id, s.name, s.service_code, u.full_name, u.email, c.customer_reference, c.account_number, c.card_number, c.card_status
      ORDER BY 
        CASE 
          WHEN sr.status = 'Pending Admin Review' THEN 1
          WHEN sr.status = 'Ready for Pickup' THEN 2
          WHEN sr.status = 'AI Validation' THEN 3
          WHEN sr.status = 'Document Review' THEN 4
          WHEN sr.status = 'Submitted' THEN 5
          ELSE 6
        END,
        sr.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    params.push(parseInt(limit, 10), offset);
    const result = await db.query(query, params);
    const enrichedRequests = result.rows.map((r) => ({
      ...r,
      card_number_masked: r.card_number ? maskCardNumber(r.card_number) : null,
    }));

    res.json({
      success: true,
      requests: enrichedRequests,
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
 * Detailed request review for admins with AI results and full documents
 */
async function getAdminRequestDetails(req, res, next) {
  try {
    const { requestId } = req.params;

    const reqQuery = `
      SELECT sr.*, s.name AS service_name, s.service_code, s.description AS service_description,
             u.id AS customer_user_id, u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
             c.id AS customer_id, c.customer_reference, c.account_number, c.account_type,
             c.address AS customer_address, c.permanent_address, c.date_of_birth,
             c.father_name, c.mother_name, c.nid_number, c.occupation, c.monthly_income,
             c.nominee_name, c.nominee_relation, c.nominee_nid,
             c.card_number, c.card_cvc, c.card_status, c.card_expiry_date, c.card_ready_email_sent,
             c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid, c.card_annual_fee_hold, c.card_renewal_count,
             c.cheque_book_number, c.cheque_book_leaves_remaining, c.cheque_book_status, c.cheque_ready_email_sent,
             c.initial_card_issued, c.initial_cheque_book_issued,
             admin_u.full_name AS assigned_admin_name
      FROM service_requests sr
      JOIN services s ON s.id = sr.service_id
      JOIN customers c ON c.id = sr.customer_id
      JOIN users u ON u.id = c.user_id
      LEFT JOIN admins a ON a.id = sr.assigned_admin_id
      LEFT JOIN users admin_u ON admin_u.id = a.user_id
      WHERE sr.id = $1
    `;
    const reqRes = await db.query(reqQuery, [requestId]);

    if (reqRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    const requestData = reqRes.rows[0];
    requestData.card_number_masked = requestData.card_number ? maskCardNumber(requestData.card_number) : null;

    // Fetch documents with their latest AI validation output
    const docQuery = `
      SELECT rd.*, dt.name AS document_type_name,
             av.readability_status, av.completeness_status, av.possible_mismatch,
             av.confidence, av.issues, av.summary AS ai_summary, av.recommendation AS ai_recommendation,
             av.uncertainty_note, av.model_id
      FROM request_documents rd
      JOIN document_types dt ON dt.id = rd.document_type_id
      LEFT JOIN LATERAL (
        SELECT * FROM ai_validations
        WHERE request_document_id = rd.id
        ORDER BY created_at DESC
        LIMIT 1
      ) av ON TRUE
      WHERE rd.request_id = $1
      ORDER BY rd.created_at ASC
    `;
    const docRes = await db.query(docQuery, [requestId]);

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
      statusHistory: historyRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Shared helper: Apply admin-verified updates to customer & user profile fields
 * Supports Name, Phone, Addresses, Father/Mother, NID, Occupation, and Nominee info
 */
async function applyCustomerFieldUpdates({ client, customerId, customerUserId, updates, adminUser, requestId, ip }) {
  if (!updates || typeof updates !== 'object') return [];

  const updatedFields = [];

  // 1. Update users table fields (full_name, phone)
  const userUpdates = [];
  const userParams = [];
  if (typeof updates.full_name === 'string' && updates.full_name.trim()) {
    userParams.push(updates.full_name.trim());
    userUpdates.push(`full_name = $${userParams.length}`);
    updatedFields.push('full_name');
  }
  if (typeof updates.phone === 'string' && updates.phone.trim()) {
    const cleanPhone = updates.phone.trim();
    const dupPhone = await client.query(
      'SELECT id FROM users WHERE phone = $1 AND id != $2',
      [cleanPhone, customerUserId]
    );
    if (dupPhone.rows.length > 0) {
      const err = new Error('এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
      err.statusCode = 409;
      throw err;
    }
    userParams.push(cleanPhone);
    userUpdates.push(`phone = $${userParams.length}`);
    updatedFields.push('phone');
  }

  if (userUpdates.length > 0) {
    userParams.push(customerUserId);
    await client.query(
      `UPDATE users SET ${userUpdates.join(', ')}, updated_at = NOW() WHERE id = $${userParams.length}`,
      userParams
    );
  }

  // 2. Update customers table fields
  const allowedCustomerCols = [
    'address',
    'permanent_address',
    'father_name',
    'mother_name',
    'nid_number',
    'occupation',
    'nominee_name',
    'nominee_relation',
    'nominee_nid',
  ];

  const custUpdates = [];
  const custParams = [];
  for (const col of allowedCustomerCols) {
    if (typeof updates[col] === 'string') {
      const val = updates[col].trim();
      if (val) {
        custParams.push(val);
        custUpdates.push(`${col} = $${custParams.length}`);
        updatedFields.push(col);
      }
    }
  }

  if (custUpdates.length > 0) {
    custParams.push(customerId);
    await client.query(
      `UPDATE customers SET ${custUpdates.join(', ')}, updated_at = NOW() WHERE id = $${custParams.length}`,
      custParams
    );
  }

  if (updatedFields.length > 0) {
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'ADMIN_CUSTOMER_INFO_UPDATED', 'customers', $2, $3, $4)`,
      [
        adminUser.id,
        String(customerId),
        JSON.stringify({
          request_id: requestId || null,
          updated_fields: updatedFields,
          admin: adminUser.full_name,
        }),
        ip || '127.0.0.1',
      ]
    );
  }

  return updatedFields;
}

/**
 * Admin: Update customer / nominee profile fields directly while reviewing a service request
 */
async function updateCustomerInfoFromRequest(req, res, next) {
  const client = await db.getClient();
  try {
    const { requestId } = req.params;
    const findReq = await client.query(
      `SELECT sr.id, sr.customer_id, sr.status, c.user_id AS customer_user_id
       FROM service_requests sr
       JOIN customers c ON c.id = sr.customer_id
       WHERE sr.id = $1`,
      [requestId]
    );

    if (findReq.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'সার্ভিস রিকোয়েস্টটি পাওয়া যায়নি।', 'Service request not found.') });
    }

    const reqRow = findReq.rows[0];
    const updates = req.body || {};

    await client.query('BEGIN');
    const updatedFields = await applyCustomerFieldUpdates({
      client,
      customerId: reqRow.customer_id,
      customerUserId: reqRow.customer_user_id,
      updates,
      adminUser: req.user,
      requestId,
      ip: req.ip,
    });

    if (updatedFields.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(req, 'আপডেট করার জন্য কোনো পরিবর্তন পাওয়া যায়নি।', 'No changes found to update.'),
      });
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: t(req, 'গ্রাহক ও নমিনি তথ্য সফলভাবে ডাটাবেজে আপডেট করা হয়েছে!', 'Customer and nominee details updated successfully!'),
      updated_fields: updatedFields,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Shared DB helper: fetch locked customer + user profile for card/cheque operations
 */
async function fetchLockedCustomerWithUser(client, customerId) {
  const res = await client.query(
    `SELECT c.*, u.id AS user_id, u.full_name, u.email, u.phone
     FROM customers c
     JOIN users u ON u.id = c.user_id
     WHERE c.id = $1 FOR UPDATE`,
    [customerId]
  );
  return res.rows[0] || null;
}

/**
 * Shared DB helper: mark card ready at branch & queue ready email
 */
async function performCardReady({ client, customer, adminUser, requestId = null, ip = '127.0.0.1' }) {
  let cardNumber = customer.card_number;
  let cardCvc = customer.card_cvc;
  let expiryDate = customer.card_expiry_date;
  let cardStatus = customer.card_status;

  if (!cardNumber || ['Not Issued', 'Closed'].includes(cardStatus)) {
    cardNumber = await generateUniqueCardNumber(client);
    cardCvc = generateCvcCode(cardCvc);
    expiryDate = generateExpiryDate(CARD_VALIDITY_YEARS);
    cardStatus = 'Pending Pickup';
  } else if (!cardCvc) {
    cardCvc = generateCvcCode();
  }

  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_cvc = COALESCE($2, card_cvc),
         card_expiry_date = COALESCE($3, card_expiry_date),
         card_issued_at = COALESCE(card_issued_at, NOW()),
         card_annual_fee_last_charged_at = COALESCE(card_annual_fee_last_charged_at, NOW()),
         card_status = $4,
         card_ready_email_sent = TRUE,
         updated_at = NOW()
     WHERE id = $5`,
    [cardNumber, cardCvc, expiryDate, cardStatus, customer.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '💳 আপনার ডেবিট কার্ড ব্রাঞ্চে প্রস্তুত রয়েছে',
      `আপনার ডেবিট কার্ড (${maskCardNumber(cardNumber)}) ব্রাঞ্চে পৌঁছেছে। অনুগ্রহ করে মূল NID নিয়ে নিকটস্থ Smart Banking শাখা থেকে কার্ডটি সংগ্রহ করুন।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_CARD_READY_EMAIL', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({ account_number: customer.account_number, card_masked: maskCardNumber(cardNumber), request_id: requestId }),
      ip || '127.0.0.1'
    ]
  );

  await syncOpenRequestsStatus({
    client,
    customerId: customer.id,
    itemType: 'CARD',
    targetStatus: 'Ready for Pickup',
    adminId: adminUser.admin_id,
    adminUserId: adminUser.id,
    remarks: `Debit Card (${maskCardNumber(cardNumber)}) is ready for branch pickup — branch pickup email sent.`,
    specificRequestId: requestId
  });

  return {
    cardNumber,
    afterCommit: () => emailService.sendCardReadyEmail(customer.email, customer.full_name, customer.account_number, 'Debit Card')
  };
}

/**
 * Shared DB helper: mark cheque book ready at branch & queue ready email
 */
async function performChequeReady({ client, customer, leaves = STARTER_CHEQUE_LEAVES, adminUser, requestId = null, ip = '127.0.0.1' }) {
  const bookNo = customer.cheque_book_number || generateChequeBookNumber();
  const nextStatus = (!customer.cheque_book_status || ['Not Issued', 'Closed'].includes(customer.cheque_book_status))
    ? 'Pending Pickup'
    : customer.cheque_book_status;

  await client.query(
    `UPDATE customers
     SET cheque_book_number = $1,
         cheque_book_status = $2,
         cheque_ready_email_sent = TRUE,
         updated_at = NOW()
     WHERE id = $3`,
    [bookNo, nextStatus, customer.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '📒 আপনার চেকবই ব্রাঞ্চে প্রস্তুত রয়েছে',
      `আপনার ${leaves} পাতার চেকবই (${bookNo}) ব্রাঞ্চে প্রস্তুত রয়েছে। অনুগ্রহ করে মূল NID নিয়ে Smart Banking শাখা থেকে সংগ্রহ করুন।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_CHEQUE_READY_EMAIL', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({ account_number: customer.account_number, cheque_book_number: bookNo, leaves, request_id: requestId }),
      ip || '127.0.0.1'
    ]
  );

  await syncOpenRequestsStatus({
    client,
    customerId: customer.id,
    itemType: 'CHEQUE',
    targetStatus: 'Ready for Pickup',
    adminId: adminUser.admin_id,
    adminUserId: adminUser.id,
    remarks: `Cheque Book (${leaves} leaves, ${bookNo}) is ready for branch pickup — notification email sent.`,
    specificRequestId: requestId
  });

  return {
    chequeBookNumber: bookNo,
    leaves,
    afterCommit: () => emailService.sendChequeBookReadyEmail(customer.email, customer.full_name, customer.account_number, leaves)
  };
}

/**
 * Shared DB helper: mark physical card delivered (Inactive until customer activates in portal)
 */
async function performCardDelivery({ client, customer, adminUser, requestId = null, remarks = '', ip = '127.0.0.1' }) {
  let cardNumber = customer.card_number;
  let cardCvc = customer.card_cvc;
  let expiryDate = customer.card_expiry_date;

  if (!cardNumber || ['Not Issued', 'Closed'].includes(customer.card_status)) {
    cardNumber = await generateUniqueCardNumber(client);
    cardCvc = generateCvcCode(cardCvc);
    expiryDate = generateExpiryDate(CARD_VALIDITY_YEARS);
  } else if (!cardCvc) {
    cardCvc = generateCvcCode();
  }

  // After delivery, card starts Inactive so customer activates it from their portal
  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_cvc = COALESCE($2, card_cvc),
         card_expiry_date = COALESCE($3, card_expiry_date),
         card_issued_at = COALESCE(card_issued_at, NOW()),
         card_annual_fee_last_charged_at = COALESCE(card_annual_fee_last_charged_at, NOW()),
         card_status = 'Inactive',
         initial_card_issued = TRUE,
         card_delivered_at = NOW(),
         updated_at = NOW()
     WHERE id = $4`,
    [cardNumber, cardCvc, expiryDate, customer.id]
  );

  const masked = maskCardNumber(cardNumber);

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '✅ ডেবিট কার্ড ডেলিভারি সম্পন্ন — এখন পোর্টালে অ্যাক্টিভ করুন',
      `আপনার ডেবিট কার্ড (${masked}) ডেলিভারি সম্পন্ন হয়েছে। ড্যাশবোর্ড বা প্রোফাইলে গিয়ে আপনার কার্ড নম্বর দেখে "Activate Card" বাটনে ক্লিক করে কার্ডটি সক্রিয় করুন।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_CARD_DELIVERED', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({ account_number: customer.account_number, card_masked: masked, request_id: requestId }),
      ip || '127.0.0.1'
    ]
  );

  await syncOpenRequestsStatus({
    client,
    customerId: customer.id,
    itemType: 'CARD',
    targetStatus: 'Delivered',
    adminId: adminUser.admin_id,
    adminUserId: adminUser.id,
    remarks: remarks || `Debit Card (${masked}) physically delivered to customer. Customer may now activate card from portal.`,
    specificRequestId: requestId
  });

  return {
    cardNumber,
    cardStatus: 'Inactive',
    afterCommit: () => emailService.sendCardDeliveredEmail(customer.email, customer.full_name, masked, customer.account_number, 'Debit Card')
  };
}

/**
 * Shared DB helper: mark physical cheque book delivered & credit leaves
 */
async function performChequeDelivery({ client, customer, leaves = STARTER_CHEQUE_LEAVES, adminUser, requestId = null, remarks = '', ip = '127.0.0.1' }) {
  const isStarterDelivery = !customer.initial_cheque_book_issued;
  const effectiveLeaves = isStarterDelivery ? STARTER_CHEQUE_LEAVES : (parseInt(leaves, 10) || STARTER_CHEQUE_LEAVES);
  const currentRemaining = parseInt(customer.cheque_book_leaves_remaining || 0, 10);
  const nextRemaining = isStarterDelivery
    ? Math.max(currentRemaining, STARTER_CHEQUE_LEAVES)
    : (currentRemaining + effectiveLeaves);
  const nextBookNo = isStarterDelivery && customer.cheque_book_number
    ? customer.cheque_book_number
    : generateChequeBookNumber();

  await client.query(
    `UPDATE customers
     SET cheque_book_number = $1,
         cheque_book_leaves_remaining = $2,
         cheque_book_status = 'Delivered',
         initial_cheque_book_issued = TRUE,
         cheque_book_delivered_at = NOW(),
         updated_at = NOW()
     WHERE id = $3`,
    [nextBookNo, nextRemaining, customer.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '✅ চেকবই ডেলিভারি সম্পন্ন হয়েছে',
      `আপনার ${effectiveLeaves} পাতার চেকবই (${nextBookNo}) সফলভাবে ডেলিভারি করা হয়েছে। মোট অবশিষ্ট চেক পাতা: ${nextRemaining} টি।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_CHEQUE_DELIVERED', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({ account_number: customer.account_number, cheque_book_number: nextBookNo, leaves_issued: effectiveLeaves, total_leaves: nextRemaining, request_id: requestId }),
      ip || '127.0.0.1'
    ]
  );

  await syncOpenRequestsStatus({
    client,
    customerId: customer.id,
    itemType: 'CHEQUE',
    targetStatus: 'Delivered',
    adminId: adminUser.admin_id,
    adminUserId: adminUser.id,
    remarks: remarks || `Cheque Book (${effectiveLeaves} leaves, ${nextBookNo}) physically delivered to customer.`,
    specificRequestId: requestId
  });

  return {
    chequeBookNumber: nextBookNo,
    leavesIssued: effectiveLeaves,
    totalLeavesRemaining: nextRemaining,
    afterCommit: () => emailService.sendChequeBookDeliveredEmail(customer.email, customer.full_name, customer.account_number, effectiveLeaves)
  };
}

/**
 * Shared DB helper: Card Re-issue / Lost Replacement.
 * Keeps the exact SAME 16-digit card number and rotates ONLY the 3-digit CVC.
 * (Only generates a fresh 16-digit number if customer never had a card issued yet.)
 */
async function performIssueNewCardNumber({ client, customer, adminUser, requestId = null, ip = '127.0.0.1' }) {
  const hadExistingCard = Boolean(customer.card_number);
  const preservedCardNumber = hadExistingCard ? customer.card_number : await generateUniqueCardNumber(client);
  const oldCvc = customer.card_cvc || null;
  const newCvc = generateCvcCode(oldCvc);
  const expiryDate = customer.card_expiry_date || generateExpiryDate(CARD_VALIDITY_YEARS);
  const masked = maskCardNumber(preservedCardNumber);

  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_cvc = $2,
         card_expiry_date = $3,
         card_issued_at = COALESCE(card_issued_at, NOW()),
         card_annual_fee_last_charged_at = COALESCE(card_annual_fee_last_charged_at, NOW()),
         card_status = 'Pending Pickup',
         card_ready_email_sent = FALSE,
         card_delivered_at = NULL,
         initial_card_issued = TRUE,
         updated_at = NOW()
     WHERE id = $4`,
    [preservedCardNumber, newCvc, expiryDate, customer.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '🔄 রি-ইস্যু ডেবিট কার্ড প্রস্তুত প্রক্রিয়ায় (একই নম্বর, নতুন CVC)',
      hadExistingCard
        ? `আপনার ডেবিট কার্ড (${masked})-এর নম্বর হুবহু অপরিবর্তিত রেখে শুধু নতুন নিরাপত্তা CVC ইস্যু করা হয়েছে। কার্ডটি শাখায় পৌঁছালে ইমেইলের মাধ্যমে জানানো হবে।`
        : `আপনার ডেবিট কার্ড (${masked}) ইস্যু প্রক্রিয়ায় রয়েছে। শাখায় পৌঁছালে ইমেইলের মাধ্যমে জানানো হবে।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_ISSUE_NEW_CARD', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({
        card_masked: masked,
        same_card_preserved: hadExistingCard,
        cvc_rotated: true,
        old_cvc: oldCvc,
        new_cvc: newCvc,
        request_id: requestId,
      }),
      ip || '127.0.0.1'
    ]
  );

  if (requestId) {
    await syncOpenRequestsStatus({
      client,
      customerId: customer.id,
      itemType: 'CARD',
      targetStatus: 'Approved',
      adminId: adminUser.admin_id,
      adminUserId: adminUser.id,
      remarks: hadExistingCard
        ? `Card re-issued with exact same Card Number (${masked}) and rotated security CVC — queued for branch pickup.`
        : `Debit Card (${masked}) issued — queued for branch pickup.`,
      specificRequestId: requestId
    });
  }

  return {
    newCardNumber: preservedCardNumber,
    newMasked: masked,
    newCvc,
    sameCardPreserved: hadExistingCard,
    afterCommit: () => emailService.sendCardReplacedEmail(customer.email, customer.full_name, masked, customer.account_number, hadExistingCard)
  };
}

/**
 * Shared DB helper: 5-Year Debit Card Renewal.
 * Preserves the exact SAME 16-digit card number AND the exact SAME 3-digit CVC,
 * extending validity expiry by +5 years ("renewal card a cvc change hobe nah").
 */
async function performRenewCard({ client, customer, adminUser, requestId = null, ip = '127.0.0.1' }) {
  const preservedCardNumber = customer.card_number || await generateUniqueCardNumber(client);
  const preservedCvc = customer.card_cvc || generateCvcCode();
  const newExpiry = generateExpiryDate(CARD_VALIDITY_YEARS);
  const nextRenewalCount = parseInt(customer.card_renewal_count || 0, 10) + 1;
  const masked = maskCardNumber(preservedCardNumber);

  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_cvc = $2,
         card_expiry_date = $3,
         card_renewal_count = $4,
         card_issued_at = COALESCE(card_issued_at, NOW()),
         card_annual_fee_last_charged_at = COALESCE(card_annual_fee_last_charged_at, NOW()),
         card_status = 'Pending Pickup',
         card_ready_email_sent = FALSE,
         card_delivered_at = NULL,
         initial_card_issued = TRUE,
         updated_at = NOW()
     WHERE id = $5`,
    [preservedCardNumber, preservedCvc, newExpiry, nextRenewalCount, customer.id]
  );

  await client.query(
    `INSERT INTO notifications (user_id, request_id, title, message, channel)
     VALUES ($1, $2, $3, $4, 'IN_APP')`,
    [
      customer.user_id,
      requestId,
      '🔁 ৫-বছর মেয়াদী ডেবিট কার্ড রিনিউয়াল (একই কার্ড নম্বর ও একই CVC)',
      `আপনার ডেবিট কার্ড (${masked}) হুবহু একই কার্ড নম্বর এবং একই CVC অপরিবর্তিত রেখে পরবর্তী ৫ বছরের জন্য নবায়ন (Renewal #${nextRenewalCount}) করা হয়েছে। নতুন মেয়াদ: ${newExpiry}। শাখায় পৌঁছালে ইমেইল পাঠানো হবে।`
    ]
  );

  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, 'ADMIN_CARD_RENEWED', 'customers', $2, $3, $4)`,
    [
      adminUser.id,
      String(customer.id),
      JSON.stringify({
        card_masked: masked,
        same_card_preserved: true,
        same_cvc_preserved: true,
        renewal_count: nextRenewalCount,
        new_expiry_date: newExpiry,
        request_id: requestId,
      }),
      ip || '127.0.0.1'
    ]
  );

  if (requestId) {
    await syncOpenRequestsStatus({
      client,
      customerId: customer.id,
      itemType: 'CARD',
      targetStatus: 'Approved',
      adminId: adminUser.admin_id,
      adminUserId: adminUser.id,
      remarks: `5-Year Card Renewal (#${nextRenewalCount}) processed with exact same Card Number (${masked}) and same CVC preserved; expiry extended to ${newExpiry}.`,
      specificRequestId: requestId
    });
  }

  return {
    cardNumber: preservedCardNumber,
    masked,
    cardCvc: preservedCvc,
    newExpiry,
    renewalCount: nextRenewalCount,
    afterCommit: () => emailService.sendCardRenewedEmail(customer.email, customer.full_name, masked, customer.account_number, newExpiry)
  };
}

/**
 * Admin Decision Endpoint (Approve / Reject / Correction Required / Deliver)
 */
async function makeDecision(req, res, next) {
  const client = await db.getClient();
  const afterCommitTasks = [];
  try {
    const { requestId } = req.params;
    const { decision, remarks, customerUpdates } = req.body;
    // decision must be: 'APPROVE', 'REJECT', 'CORRECTION_REQUIRED', or 'DELIVER'/'DISPATCH'

    if (!['APPROVE', 'REJECT', 'CORRECTION_REQUIRED', 'DELIVER', 'DISPATCH'].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'অবৈধ সিদ্ধান্ত। APPROVE, REJECT, CORRECTION_REQUIRED অথবা DELIVER হতে হবে।',
          'Invalid decision. Must be APPROVE, REJECT, CORRECTION_REQUIRED, or DELIVER.'
        ),
      });
    }

    if (['REJECT', 'CORRECTION_REQUIRED'].includes(decision) && (!remarks || !remarks.trim())) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'বাতিল বা সংশোধনের জন্য সুস্পষ্ট কারণ/মন্তব্য প্রদান করা আবশ্যক।',
          'A clear reason/remark is mandatory when rejecting or requesting correction.'
        ),
      });
    }

    await client.query('BEGIN');

    // Fetch & lock current request + customer profile
    const findReq = await client.query(
      `SELECT sr.*, c.user_id AS customer_user_id, c.account_number,
              c.card_number, c.card_cvc, c.card_status, c.card_expiry_date, c.card_renewal_count,
              c.cheque_book_number, c.cheque_book_leaves_remaining, c.cheque_book_status,
              c.initial_card_issued, c.initial_cheque_book_issued,
              u.email AS customer_email, u.full_name AS customer_name,
              s.service_code, s.name AS service_name
       FROM service_requests sr
       JOIN customers c ON c.id = sr.customer_id
       JOIN users u ON u.id = c.user_id
       JOIN services s ON s.id = sr.service_id
       WHERE sr.id = $1 FOR UPDATE`,
      [requestId]
    );

    if (findReq.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    const currentReq = findReq.rows[0];
    const customerObj = {
      id: currentReq.customer_id,
      user_id: currentReq.customer_user_id,
      account_number: currentReq.account_number,
      full_name: currentReq.customer_name,
      email: currentReq.customer_email,
      card_number: currentReq.card_number,
      card_cvc: currentReq.card_cvc,
      card_status: currentReq.card_status,
      card_expiry_date: currentReq.card_expiry_date,
      card_renewal_count: currentReq.card_renewal_count,
      cheque_book_number: currentReq.cheque_book_number,
      cheque_book_leaves_remaining: currentReq.cheque_book_leaves_remaining,
      cheque_book_status: currentReq.cheque_book_status,
      initial_card_issued: currentReq.initial_card_issued,
      initial_cheque_book_issued: currentReq.initial_cheque_book_issued,
    };

    let newStatus = '';
    let notificationTitle = '';
    let notificationMsg = '';
    let updatedProfileFields = [];

    if (decision === 'APPROVE') {
      newStatus = 'Approved';
      notificationTitle = 'Service Request Approved';
      notificationMsg = `Your request (${currentReq.request_number}) for "${currentReq.service_name}" has been approved. Remarks: ${remarks || 'All verifications passed.'}`;

      const mergedUpdates = {};
      if (currentReq.service_code === 'ACC_UPDATE') {
        const det = currentReq.details || '';
        const nameMatch = det.match(/\[NEW_NAME:\s*([^\]]+)\]/i);
        const phoneMatch = det.match(/\[NEW_PHONE:\s*([^\]]+)\]/i);
        const addressMatch = det.match(/\[NEW_(?:PRESENT_)?ADDRESS:\s*([^\]]+)\]/i);
        const permAddressMatch = det.match(/\[NEW_PERMANENT_ADDRESS:\s*([^\]]+)\]/i);
        const nomineeMatch = det.match(/\[NEW_NOMINEE:\s*([^\]]+)\]/i);

        if (nameMatch && nameMatch[1]) mergedUpdates.full_name = nameMatch[1].trim();
        if (phoneMatch && phoneMatch[1]) mergedUpdates.phone = phoneMatch[1].trim();
        if (addressMatch && addressMatch[1]) mergedUpdates.address = addressMatch[1].trim();
        if (permAddressMatch && permAddressMatch[1]) mergedUpdates.permanent_address = permAddressMatch[1].trim();
        if (nomineeMatch && nomineeMatch[1]) mergedUpdates.nominee_name = nomineeMatch[1].trim();
      }

      if (customerUpdates && typeof customerUpdates === 'object') {
        Object.assign(mergedUpdates, customerUpdates);
      }

      updatedProfileFields = await applyCustomerFieldUpdates({
        client,
        customerId: currentReq.customer_id,
        customerUserId: currentReq.customer_user_id,
        updates: mergedUpdates,
        adminUser: req.user,
        requestId,
        ip: req.ip,
      });

      if (updatedProfileFields.length > 0) {
        notificationMsg += ' Your account/nominee records have been updated.';
      }

      // Blocked Card Reactivation Request
      if (currentReq.service_code === 'CARD_ACTIVATE' && customerObj.card_number) {
        await client.query(`UPDATE customers SET card_status = 'Active', updated_at = NOW() WHERE id = $1`, [customerObj.id]);
        newStatus = 'Completed';
        notificationTitle = '🔓 আপনার ডেবিট কার্ড পুনরায় অ্যাক্টিভ হয়েছে';
        notificationMsg = `আপনার আবেদন (${currentReq.request_number}) যাচাই শেষে কার্ড (${maskCardNumber(customerObj.card_number)}) পুনরায় অ্যাক্টিভ করা হয়েছে।`;
        afterCommitTasks.push(() => emailService.sendCardActivatedEmail(
          customerObj.email, customerObj.full_name, maskCardNumber(customerObj.card_number), customerObj.account_number, true
        ));
      }

      // Re-issue / Lost Card: preserve exact same Card Number and rotate ONLY CVC
      if (currentReq.service_code === 'CARD_REPLACE' || currentReq.service_code === 'CARD_AND_CHEQUE') {
        const alreadyRotated = await client.query(
          `SELECT id FROM audit_logs WHERE action = 'ADMIN_ISSUE_NEW_CARD' AND entity_id = $1 AND details->>'request_id' = $2 LIMIT 1`,
          [String(customerObj.id), String(requestId)]
        );
        if (alreadyRotated.rows.length === 0) {
          const issued = await performIssueNewCardNumber({ client, customer: customerObj, adminUser: req.user, requestId, ip: req.ip });
          customerObj.card_number = issued.newCardNumber;
          customerObj.card_cvc = issued.newCvc;
          afterCommitTasks.push(issued.afterCommit);
          notificationMsg += issued.sameCardPreserved
            ? ` Card re-issued with the exact same card number (${issued.newMasked}) and updated security CVC; queued for branch pickup.`
            : ` Card (${issued.newMasked}) issued and queued for branch pickup.`;
        }
      }

      // 5-Year Card Renewal: keep exact same Card Number AND exact same CVC, extend expiry +5 years
      if (currentReq.service_code === 'CARD_RENEW') {
        const alreadyRenewed = await client.query(
          `SELECT id FROM audit_logs WHERE action = 'ADMIN_CARD_RENEWED' AND entity_id = $1 AND details->>'request_id' = $2 LIMIT 1`,
          [String(customerObj.id), String(requestId)]
        );
        if (alreadyRenewed.rows.length === 0) {
          const renewed = await performRenewCard({ client, customer: customerObj, adminUser: req.user, requestId, ip: req.ip });
          customerObj.card_number = renewed.cardNumber;
          customerObj.card_cvc = renewed.cardCvc;
          afterCommitTasks.push(renewed.afterCommit);
          notificationMsg += ` Card (${renewed.masked}) renewed for 5 years (new expiry ${renewed.newExpiry}) with same card number and same CVC preserved; queued for branch pickup.`;
        }
      }
    } else if (decision === 'DELIVER' || decision === 'DISPATCH') {
      newStatus = 'Delivered';
      notificationTitle = 'Physical Item Delivered';
      notificationMsg = `Your requested item for "${currentReq.service_name}" (Account: ${currentReq.account_number}) has been delivered. Remarks: ${remarks || 'Collected / Delivered.'}`;

      const includesCard = Boolean(currentReq.includes_card || ['CARD_NEW', 'CARD_REPLACE', 'CARD_AND_CHEQUE', 'CARD_RENEW'].includes(currentReq.service_code));
      const includesCheque = Boolean(currentReq.includes_cheque || ['CHEQUE_BOOK', 'CARD_AND_CHEQUE'].includes(currentReq.service_code));
      const leaves = parseInt(currentReq.requested_leaves, 10) || STARTER_CHEQUE_LEAVES;

      if (includesCard) {
        const cardRes = await performCardDelivery({ client, customer: customerObj, adminUser: req.user, requestId, remarks, ip: req.ip });
        afterCommitTasks.push(cardRes.afterCommit);
      }
      if (includesCheque) {
        const chqRes = await performChequeDelivery({ client, customer: customerObj, leaves, adminUser: req.user, requestId, remarks, ip: req.ip });
        afterCommitTasks.push(chqRes.afterCommit);
      }
      if (!includesCard && !includesCheque) {
        afterCommitTasks.push(() => emailService.sendDeliveryEmail(
          currentReq.customer_email, currentReq.customer_name, currentReq.service_name, currentReq.account_number
        ));
      }
    } else if (decision === 'REJECT') {
      newStatus = 'Rejected';
      notificationTitle = 'Service Request Rejected';
      notificationMsg = `Your request (${currentReq.request_number}) was rejected. Reason: ${remarks}`;

      // Refund any paid fee upon rejection
      const paidFee = parseFloat(currentReq.fee_amount || 0);
      if (paidFee > 0 && currentReq.status !== 'Rejected') {
        const refBalRes = await client.query(
          `UPDATE customers SET balance = balance + $1, updated_at = NOW() WHERE id = $2 RETURNING balance`,
          [paidFee, currentReq.customer_id]
        );
        const refundedBal = parseFloat(refBalRes.rows[0].balance);
        await client.query(
          `INSERT INTO real_transactions (
             transaction_number, customer_id, account_number, type, amount,
             counterparty_account, counterparty_name, reference, balance_after
           )
           VALUES ($1, $2, $3, 'Refund', $4, 'SMART_BANK_FEES', 'Smart Banking PLC Fee Refund', $5, $6)`,
          [
            `TXN-REF-${Date.now()}-${currentReq.customer_id}`,
            currentReq.customer_id,
            currentReq.account_number,
            paidFee,
            `Service Fee Refund (${currentReq.request_number})`,
            refundedBal
          ]
        );
        notificationMsg += ` Service fee BDT ${paidFee.toFixed(2)} has been refunded to your account.`;
      }
    } else if (decision === 'CORRECTION_REQUIRED') {
      newStatus = 'Correction Required';
      notificationTitle = 'Action Required: Document Correction Needed';
      notificationMsg = `Your request (${currentReq.request_number}) requires your action. Correction note: ${remarks}`;
    }

    // Update request status & assign to current admin
    await client.query(
      `UPDATE service_requests 
       SET status = $1, assigned_admin_id = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [newStatus, req.user.admin_id || null, requestId]
    );

    // Record in request_status_history
    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestId, currentReq.status, newStatus, req.user.id, remarks || `Admin decision: ${newStatus}`]
    );

    // Create Customer Notification inside tx
    await client.query(
      `INSERT INTO notifications (user_id, request_id, title, message, channel)
       VALUES ($1, $2, $3, $4, 'IN_APP')`,
      [currentReq.customer_user_id, currentReq.id, notificationTitle, notificationMsg]
    );

    // Record Audit Log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, 'service_requests', $3, $4, $5)`,
      [
        req.user.id,
        `ADMIN_${decision}`,
        String(requestId),
        JSON.stringify({
          from_status: currentReq.status,
          to_status: newStatus,
          remarks: remarks || '',
          updated_profile_fields: updatedProfileFields,
          admin: req.user.full_name,
        }),
        req.ip || '127.0.0.1',
      ]
    );

    await client.query('COMMIT');

    // Execute email notifications asynchronously/safely after transaction commits
    for (const fn of afterCommitTasks) {
      try {
        await fn();
      } catch (mailErr) {
        console.error('[Decision Email Error]:', mailErr.message);
      }
    }

    res.json({
      success: true,
      message: t(req, `আবেদনের স্ট্যাটাস সফলভাবে '${newStatus}' করা হয়েছে।`, `Request status successfully updated to '${newStatus}'.`),
      status: newStatus,
      updated_fields: updatedProfileFields,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin Desk: List all customers with Card & Cheque Book status and pending requests
 */
async function getCardsAndChequesDesk(req, res, next) {
  try {
    const { search, filter } = req.query;
    const params = [];
    const whereClauses = [`u.role = 'CUSTOMER'`];

    appendCustomerSearchCondition(whereClauses, params, search, ['c.cheque_book_number']);

    if (filter === 'pending_pickup') {
      whereClauses.push(`(c.card_status = 'Pending Pickup' OR c.cheque_book_status = 'Pending Pickup')`);
    } else if (filter === 'blocked') {
      whereClauses.push(`c.card_status = 'Blocked'`);
    } else if (filter === 'active') {
      whereClauses.push(`c.card_status = 'Active'`);
    }

    const query = `
      SELECT c.id AS customer_id, c.customer_reference, c.account_number, c.account_type,
             c.kyc_status, c.account_operational_status, c.balance,
             c.card_number, c.card_cvc, c.card_status, c.card_expiry_date, c.card_ready_email_sent, c.card_delivered_at,
             c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid, c.card_annual_fee_hold, c.card_renewal_count, c.created_at,
             c.cheque_book_number, c.cheque_book_leaves_remaining, c.cheque_book_status, c.cheque_ready_email_sent, c.cheque_book_delivered_at,
             c.initial_card_issued, c.initial_cheque_book_issued,
             u.id AS user_id, u.full_name, u.email, u.phone,
             (
               SELECT COUNT(*) FROM service_requests sr
               JOIN services s ON s.id = sr.service_id
               WHERE sr.customer_id = c.id
                 AND sr.status IN ('Submitted', 'Pending Admin Review', 'Approved', 'Ready for Pickup')
                 AND (sr.includes_card = TRUE OR sr.includes_cheque = TRUE OR s.service_code IN ('CARD_NEW', 'CARD_REPLACE', 'CARD_RENEW', 'CHEQUE_BOOK', 'CARD_AND_CHEQUE', 'CARD_ACTIVATE'))
             ) AS open_card_cheque_requests
      FROM customers c
      JOIN users u ON u.id = c.user_id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY c.created_at DESC
    `;

    const result = await db.query(query, params);
    const items = result.rows.map((r) => ({
      ...r,
      card_number_masked: r.card_number ? maskCardNumber(r.card_number) : null,
      card_lifecycle: computeCardLifecycleInfo(r),
      open_card_cheque_requests: parseInt(r.open_card_cheque_requests || 0, 10),
    }));

    res.json({ success: true, items });
  } catch (err) {
    next(err);
  }
}

/**
 * Admin: Send Ready-for-Pickup Email for Card (customer branch notification)
 */
async function sendCardReadyNotification(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    const result = await performCardReady({ client, customer, adminUser: req.user, requestId, ip: req.ip });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Card Ready Email Error]:', e.message);
    }

    res.json({
      success: true,
      message: t(
        req,
        `📧 কার্ড সংগ্রহের ইমেইল সফলভাবে ${customer.email} এ পাঠানো হয়েছে!`,
        `📧 Card pickup notice email sent successfully to ${customer.email}!`
      ),
      card_number_masked: maskCardNumber(result.cardNumber),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Mark Card as Delivered (Customer collected card -> now Inactive until activated in portal)
 */
async function deliverCard(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;
    const remarks = req.body?.remarks || '';

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    if (['Active', 'Inactive'].includes(customer.card_status) && !requestId) {
      const openReq = await client.query(
        `SELECT id FROM service_requests WHERE customer_id = $1 AND includes_card = TRUE AND status NOT IN ('Delivered', 'Completed', 'Rejected', 'Cancelled') LIMIT 1`,
        [customerId]
      );
      if (openReq.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: t(
            req,
            'এই কার্ডটি ইতিমধ্যেই ডেলিভারি করা হয়েছে। নতুন কার্ড দিতে হলে আগে Issue New Card Number করুন।',
            'This card has already been delivered. Please click Issue New Card Number to replace it.'
          ),
        });
      }
    }

    const result = await performCardDelivery({ client, customer, adminUser: req.user, requestId, remarks, ip: req.ip });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Card Delivered Email Error]:', e.message);
    }

    res.json({
      success: true,
      card_status: result.cardStatus,
      card_number_masked: maskCardNumber(result.cardNumber),
      message: t(
        req,
        `✅ কার্ড ডেলিভারি সম্পন্ন ও কনফার্মেশন ইমেইল (${customer.email}) পাঠানো হয়েছে! গ্রাহক এখন পোর্টালে কার্ডটি অ্যাক্টিভ করতে পারবেন।`,
        `✅ Card delivery confirmed and email sent to ${customer.email}! The customer can now activate the card in their portal.`
      ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Send Ready-for-Pickup Email for Cheque Book
 */
async function sendChequeReadyNotification(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;
    const leaves = parseInt(req.body?.leaves, 10) || STARTER_CHEQUE_LEAVES;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    const result = await performChequeReady({ client, customer, leaves, adminUser: req.user, requestId, ip: req.ip });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Cheque Ready Email Error]:', e.message);
    }

    res.json({
      success: true,
      message: t(
        req,
        `📧 চেকবই সংগ্রহের ইমেইল সফলভাবে ${customer.email} এ পাঠানো হয়েছে!`,
        `📧 Cheque book pickup notice email sent successfully to ${customer.email}!`
      ),
      cheque_book_number: result.chequeBookNumber,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Mark Cheque Book as Delivered
 */
async function deliverChequeBook(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;
    const remarks = req.body?.remarks || '';
    let leaves = parseInt(req.body?.leaves, 10) || 0;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    if (customer.cheque_book_status === 'Delivered' && !requestId) {
      const openReq = await client.query(
        `SELECT id, requested_leaves FROM service_requests WHERE customer_id = $1 AND includes_cheque = TRUE AND status NOT IN ('Delivered', 'Completed', 'Rejected', 'Cancelled') ORDER BY created_at ASC LIMIT 1`,
        [customerId]
      );
      if (openReq.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: t(
            req,
            'এই চেকবইটি ইতিমধ্যেই ডেলিভারি করা হয়েছে। নতুন চেকবই আবেদন থাকলে তা প্রসেস করুন।',
            'This cheque book has already been delivered. Process a new cheque book request if submitted.'
          ),
        });
      }
      if (!leaves) leaves = parseInt(openReq.rows[0].requested_leaves, 10) || STARTER_CHEQUE_LEAVES;
    } else if (!leaves && requestId) {
      const rRes = await client.query('SELECT requested_leaves FROM service_requests WHERE id = $1', [requestId]);
      if (rRes.rows.length > 0) leaves = parseInt(rRes.rows[0].requested_leaves, 10) || STARTER_CHEQUE_LEAVES;
    }

    const result = await performChequeDelivery({
      client,
      customer,
      leaves: leaves || STARTER_CHEQUE_LEAVES,
      adminUser: req.user,
      requestId,
      remarks,
      ip: req.ip,
    });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Cheque Delivered Email Error]:', e.message);
    }

    res.json({
      success: true,
      cheque_book_number: result.chequeBookNumber,
      cheque_book_leaves_remaining: result.totalLeavesRemaining,
      message: t(
        req,
        `✅ চেকবই ডেলিভারি সম্পন্ন (${result.leavesIssued} পাতা) ও কনফার্মেশন ইমেইল পাঠানো হয়েছে! মোট চেক পাতা: ${result.totalLeavesRemaining}`,
        `✅ Cheque book (${result.leavesIssued} leaves) marked Delivered and email sent! Total remaining leaves: ${result.totalLeavesRemaining}`
      ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Issue New Card Number for Lost/Damaged Card -> Resets to Pending Pickup flow
 */
async function issueNewCardNumber(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    const result = await performIssueNewCardNumber({ client, customer, adminUser: req.user, requestId, ip: req.ip });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Card Replaced Email Error]:', e.message);
    }

    res.json({
      success: true,
      card_number_masked: result.newMasked,
      card_cvc: result.newCvc,
      same_card_preserved: result.sameCardPreserved,
      card_status: 'Pending Pickup',
      message: result.sameCardPreserved
        ? t(
            req,
            `🔄 কার্ড নম্বর (${result.newMasked}) হুবহু অপরিবর্তিত রেখে নতুন CVC (${result.newCvc}) ইস্যু করা হয়েছে ও গ্রাহককে ইমেইল পাঠানো হয়েছে! ব্রাঞ্চে পৌঁছালে Ready Email পাঠান।`,
            `🔄 Card re-issued keeping the exact same Card Number (${result.newMasked}) with updated CVC (${result.newCvc})! Send Ready Email once ready at branch.`
          )
        : t(
            req,
            `🔄 নতুন কার্ড নম্বর (${result.newMasked}) ও CVC (${result.newCvc}) জেনারেট হয়েছে ও গ্রাহককে ইমেইল পাঠানো হয়েছে!`,
            `🔄 New card (${result.newMasked}, CVC ${result.newCvc}) generated and customer notified!`
          ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Renew 5-Year Debit Card (Exact Same Card Number, New CVC, +5 Years Validity)
 */
async function renewCustomerCard(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const requestId = req.body?.requestId || null;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    const result = await performRenewCard({ client, customer, adminUser: req.user, requestId, ip: req.ip });
    await client.query('COMMIT');

    try {
      await result.afterCommit();
    } catch (e) {
      console.error('[Card Renewed Email Error]:', e.message);
    }

    res.json({
      success: true,
      card_number_masked: result.masked,
      card_cvc: result.cardCvc,
      card_expiry_date: result.newExpiry,
      renewal_count: result.renewalCount,
      card_status: 'Pending Pickup',
      message: t(
        req,
        `🔁 ৫-বছর মেয়াদী কার্ড নবায়ন সম্পন্ন! একই কার্ড নম্বর (${result.masked}) ও একই CVC (${result.cardCvc}) রেখে নতুন মেয়াদ ${result.newExpiry} সেট করা হয়েছে।`,
        `🔁 5-Year Card Renewal processed! Exact same Card Number (${result.masked}) & same CVC (${result.cardCvc}) preserved with expiry ${result.newExpiry}.`
      ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Collect Yearly Debit Card Maintenance Charge (BDT 690 / year)
 * If balance < 690, keeps account operational while putting Card Shopping/Purchases on HOLD until 690 is deposited.
 */
async function chargeCardAnnualFee(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const force = req.body?.force !== undefined ? Boolean(req.body.force) : true;

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    const result = await processAnnualCardFeeForCustomer({
      client,
      customerId: customer.id,
      triggerSource: 'ADMIN',
      forceChargeOneCycle: force,
      adminUserId: req.user.id,
      ip: req.ip,
    });

    if (result.holdApplied) {
      await client.query('COMMIT');
      return res.json({
        success: true,
        charged: false,
        hold_applied: true,
        required_fee: CARD_ANNUAL_FEE,
        available_balance: result.availableBalance,
        message: t(
          req,
          `⚠️ অ্যাকাউন্টে ৳${CARD_ANNUAL_FEE.toFixed(0)} না থাকায় (বর্তমান ব্যালেন্স: ৳${Number(result.availableBalance || 0).toFixed(2)}) বাকি সব সেবা স্বাভাবিক রেখে শুধু কার্ডে কেনাকাটা/পেমেন্ট বন্ধ (Hold) করা হয়েছে! ৳৬৯০ ডিপোজিট হলেই স্বয়ংক্রিয়ভাবে কর্তন হয়ে কেনাকাটা চালু হবে।`,
          `⚠️ Balance is below BDT ${CARD_ANNUAL_FEE.toFixed(0)} (available: BDT ${Number(result.availableBalance || 0).toFixed(2)}). Account remains normal, while debit card shopping/purchases are placed on HOLD until BDT 690 is deposited.`
        ),
      });
    }

    if (!result.charged) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: result.reason === 'NO_ACTIVE_CARD'
          ? t(req, 'গ্রাহকের এখনো কোনো ইস্যুকৃত কার্ড নেই।', 'Customer does not have an issued debit card.')
          : t(req, 'এই কার্ডের বার্ষিক চার্জ (৳৬৯০) এখনো বকেয়া হয়নি।', 'Annual card fee (BDT 690) is not due yet.'),
      });
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      charged: true,
      hold_applied: false,
      cycles_charged: result.cyclesCharged,
      total_deducted: result.totalDeducted,
      years_paid: result.yearsPaid,
      balance: result.newBalance,
      message: t(
        req,
        `💰 বার্ষিক ডেবিট কার্ড চার্জ ৳${result.totalDeducted.toFixed(2)} (${result.cyclesCharged} বছর) সফলভাবে কর্তন করা হয়েছে এবং কার্ড কেনাকাটা সচল রয়েছে!`,
        `💰 Yearly Debit Card maintenance fee BDT ${result.totalDeducted.toFixed(2)} (${result.cyclesCharged} year(s)) collected and card purchases enabled!`
      ),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Manually Activate a Blocked Card or Block a Card (e.g. following customer request comment)
 */
async function setCardStatus(req, res, next) {
  const client = await db.getClient();
  try {
    const { customerId } = req.params;
    const { status, requestId = null, remarks = '' } = req.body;

    if (!['Active', 'Blocked', 'Inactive'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'অবৈধ কার্ড স্ট্যাটাস। Active, Blocked অথবা Inactive হতে হবে।', 'Invalid card status. Must be Active, Blocked, or Inactive.')
      });
    }

    await client.query('BEGIN');
    const customer = await fetchLockedCustomerWithUser(client, customerId);
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক খুঁজে পাওয়া যায়নি।', 'Customer not found.') });
    }

    if (!customer.card_number) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: t(req, 'গ্রাহকের এখনো কোনো কার্ড ইস্যু করা হয়নি।', 'No debit card has been issued to this customer yet.') });
    }

    await client.query(
      `UPDATE customers SET card_status = $1, updated_at = NOW() WHERE id = $2`,
      [status, customer.id]
    );

    const masked = maskCardNumber(customer.card_number);

    await client.query(
      `INSERT INTO notifications (user_id, request_id, title, message, channel)
       VALUES ($1, $2, $3, $4, 'IN_APP')`,
      [
        customer.user_id,
        requestId,
        status === 'Active' ? '🟢 আপনার ডেবিট কার্ড অ্যাক্টিভ করা হয়েছে' : '🔒 আপনার ডেবিট কার্ড ব্লক করা হয়েছে',
        status === 'Active'
          ? `আপনার অনুরোধের প্রেক্ষিতে ব্যাংক অফিসার আপনার কার্ড (${masked}) পুনরায় অ্যাক্টিভ করেছেন।`
          : `ব্যাংক অফিসার আপনার কার্ড (${masked}) ব্লক করেছেন। কারণ: ${remarks || 'নিরাপত্তাজনিত কারণ'}।`
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'ADMIN_SET_CARD_STATUS', 'customers', $2, $3, $4)`,
      [
        req.user.id,
        String(customer.id),
        JSON.stringify({ status, card_masked: masked, request_id: requestId, remarks }),
        req.ip || '127.0.0.1'
      ]
    );

    // If activating from a request, resolve matching open CARD_ACTIVATE / CARD_NEW requests too
    if (status === 'Active') {
      if (requestId) {
        await client.query(
          `UPDATE service_requests SET status = 'Completed', assigned_admin_id = $1, updated_at = NOW()
           WHERE id = $2 AND status NOT IN ('Rejected', 'Cancelled', 'Completed')`,
          [req.user.admin_id || null, requestId]
        );
        await client.query(
          `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
           VALUES ($1, 'Pending Admin Review', 'Completed', $2, $3)`,
          [requestId, req.user.id, remarks || `Admin activated customer Debit Card (${masked}).`]
        );
      } else {
        await client.query(
          `UPDATE service_requests sr
           SET status = 'Completed', assigned_admin_id = $1, updated_at = NOW()
           FROM services s
           WHERE sr.service_id = s.id
             AND sr.customer_id = $2
             AND s.service_code = 'CARD_ACTIVATE'
             AND sr.status IN ('Submitted', 'Pending Admin Review', 'Approved')`,
          [req.user.admin_id || null, customer.id]
        );
      }
    }

    await client.query('COMMIT');

    try {
      if (status === 'Active') {
        await emailService.sendCardActivatedEmail(customer.email, customer.full_name, masked, customer.account_number, true);
      } else if (status === 'Blocked') {
        await emailService.sendCardBlockedAlert(customer.email, customer.full_name, masked, customer.account_number);
      }
    } catch (e) {
      console.error('[Set Card Status Email Error]:', e.message);
    }

    res.json({
      success: true,
      card_status: status,
      message: status === 'Active'
        ? t(
            req,
            `🟢 কার্ড (${masked}) সফলভাবে অ্যাক্টিভ করা হয়েছে ও গ্রাহককে ইমেইল পাঠানো হয়েছে!`,
            `🟢 Card (${masked}) activated successfully and confirmation email sent!`
          )
        : t(
            req,
            `🔒 কার্ড (${masked}) স্ট্যাটাস '${status}'-এ পরিবর্তন করা হয়েছে।`,
            `🔒 Card (${masked}) status updated to '${status}'.`
          ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Send Ready Email directly from a Service Request (Card / Cheque / Both)
 */
async function sendReadyEmailForRequest(req, res, next) {
  const client = await db.getClient();
  const afterCommitTasks = [];
  try {
    const { requestId } = req.params;
    const itemType = String(req.body?.itemType || 'auto').toLowerCase();

    await client.query('BEGIN');
    const findReq = await client.query(
      `SELECT sr.*, s.service_code
       FROM service_requests sr
       JOIN services s ON s.id = sr.service_id
       WHERE sr.id = $1 FOR UPDATE`,
      [requestId]
    );
    if (findReq.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'সার্ভিস রিকোয়েস্টটি পাওয়া যায়নি।', 'Service request not found.') });
    }
    const r = findReq.rows[0];
    const customer = await fetchLockedCustomerWithUser(client, r.customer_id);

    const doCard = itemType === 'card' || itemType === 'both' || (itemType === 'auto' && (r.includes_card || ['CARD_NEW', 'CARD_REPLACE', 'CARD_AND_CHEQUE', 'CARD_RENEW'].includes(r.service_code)));
    const doCheque = itemType === 'cheque' || itemType === 'both' || (itemType === 'auto' && (r.includes_cheque || ['CHEQUE_BOOK', 'CARD_AND_CHEQUE'].includes(r.service_code)));

    if (!doCard && !doCheque) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(req, 'এই আবেদনটি কার্ড বা চেকবই সম্পর্কিত নয়।', 'This request is not for a card or cheque book.')
      });
    }

    if (doCard) {
      const cardRes = await performCardReady({ client, customer, adminUser: req.user, requestId, ip: req.ip });
      afterCommitTasks.push(cardRes.afterCommit);
    }
    if (doCheque) {
      const chqRes = await performChequeReady({
        client,
        customer,
        leaves: parseInt(r.requested_leaves, 10) || STARTER_CHEQUE_LEAVES,
        adminUser: req.user,
        requestId,
        ip: req.ip,
      });
      afterCommitTasks.push(chqRes.afterCommit);
    }

    await client.query('COMMIT');

    for (const fn of afterCommitTasks) {
      try {
        await fn();
      } catch (e) {
        console.error('[Request Ready Email Error]:', e.message);
      }
    }

    res.json({
      success: true,
      message: t(
        req,
        `📧 শাখা থেকে সংগ্রহের রেডি নোটিশ ইমেইল সফলভাবে ${customer.email} এ পাঠানো হয়েছে!`,
        `📧 Branch pickup Ready notice email sent successfully to ${customer.email}!`
      ),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Admin: Reset / Purge all test data (Customers, Requests, Transactions, Documents)
 * Preserves Admin accounts, Services Catalog, and Fee Schedules
 */
async function resetAllTestData(req, res, next) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    // Delete customer transactions & requests
    await client.query('DELETE FROM real_transactions');
    await client.query('DELETE FROM external_bank_transactions');
    await client.query('DELETE FROM external_bank_accounts WHERE is_seed = FALSE');
    await client.query('DELETE FROM cash_withdrawals');
    await client.query('DELETE FROM deposits');
    await client.query('DELETE FROM account_closure_documents');
    await client.query('DELETE FROM account_closure_requests');
    await client.query('DELETE FROM request_status_history');
    await client.query('DELETE FROM ai_validations');
    await client.query('DELETE FROM request_documents');
    await client.query('DELETE FROM service_requests');
    await client.query('DELETE FROM kyc_documents');
    await client.query('DELETE FROM notifications');
    await client.query('DELETE FROM complaint_history');
    await client.query('DELETE FROM complaints');

    // Delete customer records and customer users
    await client.query('DELETE FROM customers');
    await client.query("DELETE FROM users WHERE role = 'CUSTOMER'");

    // Record Audit Log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'DATABASE_RESET_TEST_DATA', 'system', '0', $2)`,
      [req.user.id, JSON.stringify({ reset_by: req.user.email, timestamp: new Date().toISOString() })]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: t(
        req,
        'সকল টেস্ট কাস্টমার ও ট্রানজ্যাকশন ডেটা স্থায়ীভাবে ডিলিট করা হয়েছে। সিস্টেম এখন ফ্রেশ টেস্টের জন্য প্রস্তুত।',
        'All test customer and transaction records have been permanently purged. The system is ready for fresh testing.'
      )
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  getDashboard,
  getCustomers,
  getAdminRequests,
  getAdminRequestDetails,
  updateCustomerInfoFromRequest,
  makeDecision,
  getCardsAndChequesDesk,
  sendCardReadyNotification,
  deliverCard,
  sendChequeReadyNotification,
  deliverChequeBook,
  issueNewCardNumber,
  renewCustomerCard,
  chargeCardAnnualFee,
  setCardStatus,
  sendReadyEmailForRequest,
  resetAllTestData
};

