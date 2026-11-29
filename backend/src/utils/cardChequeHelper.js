const crypto = require('crypto');

const CARD_REPLACE_FEE = 345.0;
const CHEQUE_BOOK_FEE = 345.0;
const COMBO_CARD_CHEQUE_FEE = 690.0;
const STARTER_CHEQUE_LEAVES = 10;

/**
 * Format 16-digit card digits as "4532 1234 5678 9012"
 */
function formatCardNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * Mask middle digits of a 16-digit card number ("4532 XXXX XXXX 9012")
 */
function maskCardNumber(cardNumber) {
  const digits = String(cardNumber || '').replace(/\D/g, '');
  if (digits.length < 8) return cardNumber || 'XXXX XXXX XXXX XXXX';
  return `${digits.slice(0, 4)} XXXX XXXX ${digits.slice(-4)}`;
}

/**
 * Generate a unique 16-digit Visa-style Debit Card number starting with 4532
 */
async function generateUniqueCardNumber(client) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let digits = '4532';
    for (let i = 0; i < 12; i++) {
      digits += String(crypto.randomInt(0, 10));
    }
    const formatted = formatCardNumber(digits);
    const dup = await client.query('SELECT id FROM customers WHERE card_number = $1', [formatted]);
    if (dup.rows.length === 0) {
      return formatted;
    }
  }
  throw new Error('Could not generate unique card number.');
}

/**
 * Generate a cheque book serial reference like CHQ-2026-481920
 */
function generateChequeBookNumber() {
  const year = new Date().getFullYear();
  return `CHQ-${year}-${crypto.randomInt(100000, 999999)}`;
}

/**
 * Calculate expiry date ISO string N years from today
 */
function generateExpiryDate(years = 4) {
  const d = new Date();
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString().split('T')[0];
}

/**
 * Generate unique SBR-YYYY-0000X request number without collision
 */
async function generateNextRequestNumber(client) {
  const year = new Date().getFullYear();
  const maxRes = await client.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM service_requests');
  let seq = parseInt(maxRes.rows[0].max_id, 10) + 1;

  for (let i = 0; i < 10; i++) {
    const candidate = `SBR-${year}-${String(seq + i).padStart(5, '0')}`;
    const exists = await client.query('SELECT id FROM service_requests WHERE request_number = $1', [candidate]);
    if (exists.rows.length === 0) return candidate;
  }
  return `SBR-${year}-${Date.now().toString().slice(-6)}`;
}

/**
 * Compute fee and included physical items for a service request submission
 */
function computeServiceRequestFee(serviceCode, body = {}) {
  const includeCardReplace = Boolean(body.include_card_replace || body.includeCardReplace);
  const includeChequeBook = Boolean(body.include_cheque_book || body.includeChequeBook);
  const requestedLeaves = Math.max(10, Math.min(100, parseInt(body.requested_leaves, 10) || STARTER_CHEQUE_LEAVES));

  if (serviceCode === 'CARD_AND_CHEQUE') {
    return {
      feeAmount: COMBO_CARD_CHEQUE_FEE,
      includesCard: true,
      includesCheque: true,
      requestedLeaves,
    };
  }

  if (serviceCode === 'CHEQUE_BOOK') {
    return {
      feeAmount: includeCardReplace ? COMBO_CARD_CHEQUE_FEE : CHEQUE_BOOK_FEE,
      includesCard: includeCardReplace,
      includesCheque: true,
      requestedLeaves,
    };
  }

  if (serviceCode === 'CARD_REPLACE') {
    return {
      feeAmount: includeChequeBook ? COMBO_CARD_CHEQUE_FEE : CARD_REPLACE_FEE,
      includesCard: true,
      includesCheque: includeChequeBook,
      requestedLeaves: includeChequeBook ? requestedLeaves : 0,
    };
  }

  if (serviceCode === 'CARD_NEW' || serviceCode === 'CARD_ACTIVATE') {
    return {
      feeAmount: 0,
      includesCard: true,
      includesCheque: false,
      requestedLeaves: 0,
    };
  }

  return {
    feeAmount: 0,
    includesCard: false,
    includesCheque: false,
    requestedLeaves: 0,
  };
}

/**
 * Provision starter 10-leaf Cheque Book & Debit Card on new/approved or reopened account.
 * Also queues free starter service requests so Admin sees pickup/delivery buttons immediately.
 */
async function provisionStarterKit({ client, customerId, userId, accountNumber, force = false }) {
  const custRes = await client.query(
    `SELECT id, card_number, card_status, cheque_book_number, cheque_book_status,
            cheque_book_leaves_remaining, initial_card_issued, initial_cheque_book_issued
     FROM customers WHERE id = $1 FOR UPDATE`,
    [customerId]
  );

  if (custRes.rows.length === 0) return null;
  const cust = custRes.rows[0];

  const alreadyProvisioned =
    !force &&
    cust.card_number &&
    cust.card_status &&
    !['Not Issued', 'Closed'].includes(cust.card_status) &&
    cust.cheque_book_number;

  if (alreadyProvisioned) {
    return {
      alreadyProvisioned: true,
      card_number: cust.card_number,
      cheque_book_number: cust.cheque_book_number,
      leaves: cust.cheque_book_leaves_remaining || STARTER_CHEQUE_LEAVES,
    };
  }

  const cardNumber = await generateUniqueCardNumber(client);
  const expiryDate = generateExpiryDate(4);
  const chequeBookNumber = generateChequeBookNumber();

  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_status = 'Pending Pickup',
         card_expiry_date = $2,
         card_ready_email_sent = FALSE,
         card_delivered_at = NULL,
         cheque_book_number = $3,
         cheque_book_leaves_remaining = $4,
         cheque_book_status = 'Pending Pickup',
         cheque_ready_email_sent = FALSE,
         cheque_book_delivered_at = NULL,
         initial_card_issued = FALSE,
         initial_cheque_book_issued = FALSE,
         updated_at = NOW()
     WHERE id = $5`,
    [cardNumber, expiryDate, chequeBookNumber, STARTER_CHEQUE_LEAVES, customerId]
  );

  // Queue initial CARD_NEW & CHEQUE_BOOK starter requests if services exist
  const svcRes = await client.query(
    `SELECT id, service_code FROM services WHERE service_code IN ('CARD_NEW', 'CHEQUE_BOOK')`
  );
  const svcMap = {};
  svcRes.rows.forEach((s) => {
    svcMap[s.service_code] = s.id;
  });

  if (svcMap.CARD_NEW) {
    const reqNumCard = await generateNextRequestNumber(client);
    const insCard = await client.query(
      `INSERT INTO service_requests (
         request_number, customer_id, service_id, subject, details, status,
         fee_amount, includes_card, includes_cheque, submitted_at
       )
       VALUES ($1, $2, $3, $4, $5, 'Pending Admin Review', 0.00, TRUE, FALSE, CURRENT_TIMESTAMP)
       RETURNING id`,
      [
        reqNumCard,
        customerId,
        svcMap.CARD_NEW,
        'New Account Starter Debit Card Issuance',
        `Auto-provisioned Debit Card (${maskCardNumber(cardNumber)}) for A/C ${accountNumber} upon KYC approval. Send ready email when card arrives at branch and mark Delivered after customer collection.`,
      ]
    );
    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, NULL, 'Pending Admin Review', $2, 'Starter Debit Card queued automatically after KYC verification.')`,
      [insCard.rows[0].id, userId]
    );
  }

  if (svcMap.CHEQUE_BOOK) {
    const reqNumCheque = await generateNextRequestNumber(client);
    const insCheque = await client.query(
      `INSERT INTO service_requests (
         request_number, customer_id, service_id, subject, details, status,
         fee_amount, requested_leaves, includes_card, includes_cheque, submitted_at
       )
       VALUES ($1, $2, $3, $4, $5, 'Pending Admin Review', 0.00, $6, FALSE, TRUE, CURRENT_TIMESTAMP)
       RETURNING id`,
      [
        reqNumCheque,
        customerId,
        svcMap.CHEQUE_BOOK,
        `New Account Starter Cheque Book (${STARTER_CHEQUE_LEAVES} Leaves)`,
        `Auto-provisioned ${STARTER_CHEQUE_LEAVES}-leaf starter Cheque Book (${chequeBookNumber}) for A/C ${accountNumber}. Send ready email when printed cheque book arrives at branch and mark Delivered after customer collection.`,
        STARTER_CHEQUE_LEAVES,
      ]
    );
    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, NULL, 'Pending Admin Review', $2, 'Starter 10-leaf Cheque Book queued automatically after KYC verification.')`,
      [insCheque.rows[0].id, userId]
    );
  }

  return {
    alreadyProvisioned: false,
    card_number: cardNumber,
    card_expiry_date: expiryDate,
    cheque_book_number: chequeBookNumber,
    leaves: STARTER_CHEQUE_LEAVES,
  };
}

/**
 * Sync status of open card/cheque service requests when admin processes card/cheque actions.
 * For combo requests (both card & cheque), waits until both items reach the target stage before transitioning the request.
 */
async function syncOpenRequestsStatus({
  client,
  customerId,
  itemType, // 'CARD' | 'CHEQUE'
  targetStatus, // 'Ready for Pickup' | 'Delivered' | 'Approved'
  adminId,
  adminUserId,
  remarks,
  specificRequestId = null,
}) {
  const openStatuses = "('Submitted', 'Document Review', 'AI Validation', 'Pending Admin Review', 'Approved', 'Ready for Pickup')";

  let reqsRes;
  if (specificRequestId) {
    reqsRes = await client.query(
      `SELECT sr.*, c.card_ready_email_sent, c.card_status, c.cheque_ready_email_sent, c.cheque_book_status
       FROM service_requests sr
       JOIN customers c ON c.id = sr.customer_id
       WHERE sr.id = $1 AND sr.customer_id = $2`,
      [specificRequestId, customerId]
    );
  } else {
    const colCondition = itemType === 'CARD' ? 'sr.includes_card = TRUE' : 'sr.includes_cheque = TRUE';
    reqsRes = await client.query(
      `SELECT sr.*, c.card_ready_email_sent, c.card_status, c.cheque_ready_email_sent, c.cheque_book_status
       FROM service_requests sr
       JOIN services s ON s.id = sr.service_id
       JOIN customers c ON c.id = sr.customer_id
       WHERE sr.customer_id = $1
         AND sr.status IN ${openStatuses}
         AND (${colCondition} OR s.service_code = ANY($2))
       ORDER BY sr.created_at DESC`,
      [
        customerId,
        itemType === 'CARD'
          ? ['CARD_NEW', 'CARD_REPLACE', 'CARD_AND_CHEQUE']
          : ['CHEQUE_BOOK', 'CARD_AND_CHEQUE'],
      ]
    );
  }

  for (const r of reqsRes.rows) {
    const isCombo = Boolean(r.includes_card && r.includes_cheque);

    if (isCombo) {
      if (targetStatus === 'Ready for Pickup') {
        const bothReady = Boolean(r.card_ready_email_sent && r.cheque_ready_email_sent);
        if (!bothReady) {
          await client.query(
            `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
             VALUES ($1, $2, $2, $3, $4)`,
            [r.id, r.status, adminUserId, remarks]
          );
          continue;
        }
      } else if (targetStatus === 'Delivered') {
        const cardDone = ['Inactive', 'Active'].includes(r.card_status);
        const chequeDone = r.cheque_book_status === 'Delivered';
        if (!cardDone || !chequeDone) {
          await client.query(
            `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
             VALUES ($1, $2, $2, $3, $4)`,
            [r.id, r.status, adminUserId, remarks]
          );
          continue;
        }
      }
    }

    if (r.status === 'Delivered' || r.status === 'Rejected' || r.status === 'Cancelled') continue;
    if (r.status === 'Ready for Pickup' && targetStatus === 'Approved') continue;

    await client.query(
      `UPDATE service_requests
       SET status = $1, assigned_admin_id = COALESCE($2, assigned_admin_id), updated_at = NOW()
       WHERE id = $3`,
      [targetStatus, adminId || null, r.id]
    );

    await client.query(
      `INSERT INTO request_status_history (request_id, old_status, new_status, changed_by_user_id, remarks)
       VALUES ($1, $2, $3, $4, $5)`,
      [r.id, r.status, targetStatus, adminUserId, remarks]
    );
  }
}

module.exports = {
  CARD_REPLACE_FEE,
  CHEQUE_BOOK_FEE,
  COMBO_CARD_CHEQUE_FEE,
  STARTER_CHEQUE_LEAVES,
  formatCardNumber,
  maskCardNumber,
  generateUniqueCardNumber,
  generateChequeBookNumber,
  generateExpiryDate,
  generateNextRequestNumber,
  computeServiceRequestFee,
  provisionStarterKit,
  syncOpenRequestsStatus,
};
