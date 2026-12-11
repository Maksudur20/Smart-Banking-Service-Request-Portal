const crypto = require('crypto');

const CARD_REPLACE_FEE = 345.0;
const CHEQUE_BOOK_FEE = 345.0;
const COMBO_CARD_CHEQUE_FEE = 690.0;
const CARD_ANNUAL_FEE = 690.0;
const CARD_VALIDITY_YEARS = 5;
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
 * Generate a 3-digit security CVC code guaranteed different from excludeCvc (if provided)
 */
function generateCvcCode(excludeCvc = null) {
  const prev = String(excludeCvc || '').trim();
  for (let i = 0; i < 20; i++) {
    const candidate = String(crypto.randomInt(100, 1000));
    if (!prev || candidate !== prev) {
      return candidate;
    }
  }
  return prev === '999' ? '100' : String((parseInt(prev || '100', 10) + 1) % 900 + 100);
}

/**
 * Add exact calendar years to a Date/ISO input ("proti bosor par hoile" regardless of issue year)
 */
function addCalendarYears(dateInput, years = 1) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  d.setFullYear(d.getFullYear() + years);
  return d;
}

/**
 * Compute yearly maintenance fee (BDT 690/yr) & 5-year renewal status for a debit card
 */
function computeCardLifecycleInfo(customer, now = new Date()) {
  const c = customer || {};
  const cardStatus = c.card_status || 'Not Issued';
  const hasCard = Boolean(c.card_number && !['Not Issued', 'Closed'].includes(cardStatus));

  if (!hasCard) {
    return {
      has_card: false,
      validity_years: CARD_VALIDITY_YEARS,
      annual_fee: CARD_ANNUAL_FEE,
      reissue_fee: CARD_REPLACE_FEE,
      years_paid: 0,
      years_due: 0,
      due_amount: 0,
      is_annual_fee_due: false,
      annual_fee_hold: false,
      can_make_purchases: false,
      card_issued_at: null,
      last_annual_fee_charged_at: null,
      next_annual_fee_due_at: null,
      card_expiry_date: c.card_expiry_date || null,
      is_renewal_due: false,
      is_renewal_eligible: false,
      renewal_count: parseInt(c.card_renewal_count || 0, 10),
    };
  }

  const issuedAt = c.card_issued_at || c.card_delivered_at || c.created_at || now;
  const anchorRaw = c.card_annual_fee_last_charged_at || issuedAt;
  const anchorDate = new Date(anchorRaw);

  let yearsDue = 0;
  if (!Number.isNaN(anchorDate.getTime())) {
    let cursor = new Date(anchorDate.getTime());
    while (yearsDue < 10) {
      const nextAnniversary = addCalendarYears(cursor, 1);
      if (!nextAnniversary || nextAnniversary > now) break;
      yearsDue++;
      cursor = nextAnniversary;
    }
  }

  const nextDueAt = addCalendarYears(anchorDate, 1);
  const expiryDateObj = c.card_expiry_date ? new Date(c.card_expiry_date) : null;
  const msToExpiry = expiryDateObj && !Number.isNaN(expiryDateObj.getTime())
    ? expiryDateObj.getTime() - now.getTime()
    : null;

  const isRenewalDue = msToExpiry !== null && msToExpiry <= 0;
  // Eligible within 60 days prior to 5-year expiry OR already expired
  const isRenewalEligible = msToExpiry !== null && msToExpiry <= 60 * 24 * 60 * 60 * 1000;
  const annualFeeHold = Boolean(c.card_annual_fee_hold);
  const effectiveYearsDue = yearsDue > 0 ? yearsDue : (annualFeeHold ? 1 : 0);
  const isAnnualFeeDue = yearsDue >= 1 || annualFeeHold;
  // Purchases / shopping via card remain blocked until unpaid BDT 690 yearly fee is collected
  const canMakePurchases = Boolean(hasCard && cardStatus === 'Active' && !annualFeeHold && yearsDue === 0 && !isRenewalDue);

  return {
    has_card: true,
    validity_years: CARD_VALIDITY_YEARS,
    annual_fee: CARD_ANNUAL_FEE,
    reissue_fee: CARD_REPLACE_FEE,
    years_paid: parseInt(c.card_annual_fee_years_paid || 0, 10),
    years_due: effectiveYearsDue,
    due_amount: Number((effectiveYearsDue * CARD_ANNUAL_FEE).toFixed(2)),
    is_annual_fee_due: isAnnualFeeDue,
    annual_fee_hold: annualFeeHold,
    can_make_purchases: canMakePurchases,
    card_issued_at: issuedAt,
    last_annual_fee_charged_at: anchorDate,
    next_annual_fee_due_at: nextDueAt,
    card_expiry_date: c.card_expiry_date || null,
    is_renewal_due: isRenewalDue,
    is_renewal_eligible: isRenewalEligible,
    renewal_count: parseInt(c.card_renewal_count || 0, 10),
  };
}

/**
 * Generate a unique 16-digit Visa-style Debit Card number starting with 4532
 * Optionally excludes a specific previous card number so replacement/renewal is guaranteed distinct.
 */
async function generateUniqueCardNumber(client, excludeCardNumber = null) {
  const cleanExclude = String(excludeCardNumber || '').replace(/\D/g, '');
  for (let attempt = 0; attempt < 30; attempt++) {
    let digits = '4532';
    for (let i = 0; i < 12; i++) {
      digits += String(crypto.randomInt(0, 10));
    }
    if (cleanExclude && digits === cleanExclude) {
      continue;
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
 * Calculate expiry date ISO string N years from today (default 5-year Debit Card validity)
 */
function generateExpiryDate(years = CARD_VALIDITY_YEARS) {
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

  if (serviceCode === 'CARD_NEW' || serviceCode === 'CARD_ACTIVATE' || serviceCode === 'CARD_RENEW') {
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
  const cardCvc = generateCvcCode();
  const expiryDate = generateExpiryDate(CARD_VALIDITY_YEARS);
  const chequeBookNumber = generateChequeBookNumber();

  await client.query(
    `UPDATE customers
     SET card_number = $1,
         card_cvc = $2,
         card_pin_hash = NULL,
         card_status = 'Pending Pickup',
         card_expiry_date = $3,
         card_issued_at = NOW(),
         card_annual_fee_last_charged_at = NOW(),
         card_annual_fee_years_paid = 0,
         card_annual_fee_hold = FALSE,
         card_renewal_count = 0,
         card_ready_email_sent = FALSE,
         card_delivered_at = NULL,
         cheque_book_number = $4,
         cheque_book_leaves_remaining = $5,
         cheque_book_status = 'Pending Pickup',
         cheque_ready_email_sent = FALSE,
         cheque_book_delivered_at = NULL,
         initial_card_issued = FALSE,
         initial_cheque_book_issued = FALSE,
         updated_at = NOW()
     WHERE id = $6`,
    [cardNumber, cardCvc, expiryDate, chequeBookNumber, STARTER_CHEQUE_LEAVES, customerId]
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
    card_cvc: cardCvc,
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
          ? ['CARD_NEW', 'CARD_REPLACE', 'CARD_AND_CHEQUE', 'CARD_RENEW']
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

/**
 * Atomically deduct BDT 690 yearly Debit Card maintenance charge whenever 1+ year has elapsed
 * (or 1 annual billing cycle when triggered manually via admin/billing action).
 */
async function processAnnualCardFeeForCustomer({
  client,
  customerId,
  triggerSource = 'AUTO', // 'AUTO' | 'ADMIN' | 'CUSTOMER'
  forceChargeOneCycle = false,
  adminUserId = null,
  ip = '127.0.0.1',
}) {
  const custRes = await client.query(
    `SELECT id, user_id, account_number, balance, account_operational_status,
            card_number, card_status, card_expiry_date, card_issued_at,
            card_annual_fee_last_charged_at, card_annual_fee_years_paid, card_annual_fee_hold,
            card_renewal_count, created_at
     FROM customers
     WHERE id = $1 FOR UPDATE`,
    [customerId]
  );

  if (custRes.rows.length === 0) {
    return { charged: false, holdApplied: false, cyclesCharged: 0, totalDeducted: 0, reason: 'CUSTOMER_NOT_FOUND' };
  }

  const customer = custRes.rows[0];
  if (!customer.card_number || ['Not Issued', 'Closed'].includes(customer.card_status)) {
    return { charged: false, holdApplied: false, cyclesCharged: 0, totalDeducted: 0, reason: 'NO_ACTIVE_CARD' };
  }
  if (customer.account_operational_status === 'Closed') {
    return { charged: false, holdApplied: false, cyclesCharged: 0, totalDeducted: 0, reason: 'ACCOUNT_CLOSED' };
  }

  const now = new Date();
  const lifecycle = computeCardLifecycleInfo(customer, now);
  const cyclesRequested = lifecycle.years_due > 0
    ? lifecycle.years_due
    : ((customer.card_annual_fee_hold || forceChargeOneCycle) ? 1 : 0);

  if (cyclesRequested === 0) {
    return {
      charged: false,
      holdApplied: Boolean(customer.card_annual_fee_hold),
      cyclesCharged: 0,
      totalDeducted: 0,
      reason: 'NOT_DUE',
      nextDueAt: lifecycle.next_annual_fee_due_at,
    };
  }

  let currentBalance = parseFloat(customer.balance || 0);
  let cursorDate = new Date(lifecycle.last_annual_fee_charged_at || now);
  let yearsPaid = parseInt(customer.card_annual_fee_years_paid || 0, 10);
  let cyclesCharged = 0;
  let totalDeducted = 0;
  let holdApplied = false;
  const masked = maskCardNumber(customer.card_number);
  const hadHoldBefore = Boolean(customer.card_annual_fee_hold);

  for (let i = 0; i < cyclesRequested; i++) {
    if (currentBalance < CARD_ANNUAL_FEE) {
      // Account balance < BDT 690: keep all account features intact, place HOLD strictly on Debit Card purchases
      await client.query(
        `UPDATE customers
         SET card_annual_fee_hold = TRUE,
             updated_at = NOW()
         WHERE id = $1`,
        [customer.id]
      );
      holdApplied = true;

      if (!hadHoldBefore) {
        await client.query(
          `INSERT INTO notifications (user_id, title, message, channel)
           VALUES ($1, $2, $3, 'IN_APP')`,
          [
            customer.user_id,
            '🚫 কার্ড কেনাকাটা সাময়িক স্থগিত (বার্ষিক চার্জ ৳৬৯০ বকেয়া)',
            `আপনার ডেবিট কার্ড (${masked})-এর বাৎসরিক চার্জ ৳৬৯০.০০ পরিশোধের জন্য অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই। অ্যাকাউন্টের বাকি সব সেবা স্বাভাবিক থাকবে, তবে ৳৬৯০ জমা না দেওয়া পর্যন্ত এই কার্ড দিয়ে কোনো কেনাকাটা/পেমেন্ট করা যাবে না।`
          ]
        );
        await client.query(
          `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
           VALUES ($1, 'CARD_ANNUAL_FEE_HOLD_SET', 'customers', $2, $3, $4)`,
          [
            adminUserId || customer.user_id,
            String(customer.id),
            JSON.stringify({ trigger: triggerSource, card_masked: masked, available_balance: currentBalance, required_fee: CARD_ANNUAL_FEE }),
            ip || '127.0.0.1',
          ]
        );
      }
      break;
    }

    const isLastRequestedCycle = i === cyclesRequested - 1;
    const balRes = await client.query(
      `UPDATE customers
       SET balance = balance - $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING balance`,
      [CARD_ANNUAL_FEE, customer.id]
    );
    currentBalance = parseFloat(balRes.rows[0].balance);
    yearsPaid += 1;
    cyclesCharged += 1;
    totalDeducted = Number((totalDeducted + CARD_ANNUAL_FEE).toFixed(2));

    const advanced = addCalendarYears(cursorDate, 1);
    cursorDate = advanced && !Number.isNaN(advanced.getTime()) ? advanced : now;

    await client.query(
      `UPDATE customers
       SET card_annual_fee_last_charged_at = $1,
           card_annual_fee_years_paid = $2,
           card_annual_fee_hold = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [cursorDate.toISOString(), yearsPaid, !isLastRequestedCycle && hadHoldBefore, customer.id]
    );

    const txnNum = `TXN-YFEE-${Date.now()}-${customer.id}-${yearsPaid}`;
    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Fee', $4, 'SMART_BANK_FEES', 'Smart Banking PLC Card Annual Fee', $5, $6)`,
      [
        txnNum,
        customer.id,
        customer.account_number,
        CARD_ANNUAL_FEE,
        `Yearly Debit Card Charge - Year #${yearsPaid} (${masked})`,
        currentBalance,
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        hadHoldBefore ? '✅ বার্ষিক চার্জ ৳৬৯০ পরিশোধিত — কার্ড কেনাকাটা পুনরায় সচল!' : '💳 বার্ষিক ডেবিট কার্ড চার্জ (৳৬৯০) কর্তন',
        hadHoldBefore
          ? `আপনার ডিপোজিট/ব্যালেন্স থেকে বকেয়া বার্ষিক কার্ড চার্জ (বছর #${yearsPaid}) ৳৬৯০.০০ কর্তন করা হয়েছে। এখন আপনার কার্ড (${masked}) দিয়ে পুনরায় কেনাকাটা ও পেমেন্ট করা যাবে! বর্তমান ব্যালেন্স: ৳${currentBalance.toFixed(2)}।`
          : `আপনার ডেবিট কার্ড (${masked})-এর বাৎসরিক রক্ষণাবেক্ষণ চার্জ (বছর #${yearsPaid}) বাবদ ৳৬৯০.০০ আপনার অ্যাকাউন্ট থেকে কর্তন করা হয়েছে। বর্তমান ব্যালেন্স: ৳${currentBalance.toFixed(2)}।`
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'CARD_ANNUAL_FEE_CHARGED', 'customers', $2, $3, $4)`,
      [
        adminUserId || customer.user_id,
        String(customer.id),
        JSON.stringify({
          trigger: triggerSource,
          year_number: yearsPaid,
          fee: CARD_ANNUAL_FEE,
          card_masked: masked,
          hold_cleared: hadHoldBefore && isLastRequestedCycle,
          balance_after: currentBalance,
        }),
        ip || '127.0.0.1',
      ]
    );
  }

  return {
    charged: cyclesCharged > 0,
    holdApplied,
    holdCleared: hadHoldBefore && !holdApplied && cyclesCharged > 0,
    cyclesCharged,
    totalDeducted,
    yearsPaid,
    newBalance: currentBalance,
    availableBalance: currentBalance,
    nextDueAt: addCalendarYears(cursorDate, 1),
    reason: holdApplied ? 'INSUFFICIENT_BALANCE_HOLD_SET' : (cyclesCharged > 0 ? 'CHARGED' : 'NOT_DUE'),
  };
}

/**
 * Background / startup sweep: checks 1-year card anniversaries and settles pending BDT 690 holds.
 */
async function collectAllDueAnnualCardFees(db) {
  let processed = 0;
  let chargedCustomers = 0;
  try {
    const dueRes = await db.query(
      `SELECT id
       FROM customers
       WHERE card_number IS NOT NULL
         AND card_status NOT IN ('Not Issued', 'Closed')
         AND COALESCE(account_operational_status, 'Active') != 'Closed'
         AND (
           COALESCE(card_annual_fee_hold, FALSE) = TRUE
           OR COALESCE(card_annual_fee_last_charged_at, card_issued_at, card_delivered_at, created_at) + INTERVAL '1 year' <= NOW()
         )`
    );

    for (const row of dueRes.rows) {
      const client = await db.getClient();
      try {
        await client.query('BEGIN');
        const res = await processAnnualCardFeeForCustomer({
          client,
          customerId: row.id,
          triggerSource: 'AUTO',
        });
        await client.query('COMMIT');
        processed++;
        if (res.charged) chargedCustomers++;
      } catch (innerErr) {
        await client.query('ROLLBACK').catch(() => {});
        console.warn(`[Annual Card Fee Sweep] Skipped customer ${row.id}:`, innerErr.message);
      } finally {
        client.release();
      }
    }
  } catch (err) {
    console.warn('[Annual Card Fee Sweep] Query warning:', err.message);
  }
  return { processed, chargedCustomers };
}

module.exports = {
  CARD_REPLACE_FEE,
  CHEQUE_BOOK_FEE,
  COMBO_CARD_CHEQUE_FEE,
  CARD_ANNUAL_FEE,
  CARD_VALIDITY_YEARS,
  STARTER_CHEQUE_LEAVES,
  formatCardNumber,
  maskCardNumber,
  generateCvcCode,
  addCalendarYears,
  computeCardLifecycleInfo,
  generateUniqueCardNumber,
  generateChequeBookNumber,
  generateExpiryDate,
  generateNextRequestNumber,
  computeServiceRequestFee,
  provisionStarterKit,
  processAnnualCardFeeForCustomer,
  collectAllDueAnnualCardFees,
  syncOpenRequestsStatus,
};
