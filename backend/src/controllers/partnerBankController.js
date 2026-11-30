const db = require('../config/database');
const { processAnnualCardFeeForCustomer } = require('../utils/cardChequeHelper');
const { t } = require('../utils/i18n');

const CHANNEL_FEES = {
  NPSB: 10.0,
  BEFTN: 0.0,
  RTGS: 100.0,
};

/**
 * Normalizes inter-bank clearing channel and returns { channel, fee }.
 * Returns null if channel is unsupported.
 */
function resolveInterbankChannel(rawChannel) {
  const normalized = String(rawChannel || 'NPSB').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(CHANNEL_FEES, normalized)) {
    return null;
  }
  return {
    channel: normalized,
    fee: CHANNEL_FEES[normalized],
  };
}

/**
 * Formats an inter-bank transaction reference code.
 */
function generateTxRef(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

/**
 * Fetches all partner banks, seeded/demo external accounts, and recent clearing transactions.
 */
async function getPartnerBanksAndAccounts(req, res, next) {
  try {
    const banksRes = await db.query(
      `SELECT id, bank_code, bank_name, routing_number, swift_code, theme_color, supported_channels
       FROM external_banks
       ORDER BY id ASC`
    );

    const accountsRes = await db.query(
      `SELECT a.id, a.bank_code, a.account_number, a.account_holder_name,
              a.branch_name, a.account_type, a.balance, a.status, a.is_seed, a.created_at,
              b.bank_name, b.routing_number, b.swift_code, b.theme_color
       FROM external_bank_accounts a
       JOIN external_banks b ON b.bank_code = a.bank_code
       ORDER BY b.id ASC, a.id ASC`
    );

    const txRes = await db.query(
      `SELECT *
       FROM external_bank_transactions
       ORDER BY created_at DESC, id DESC
       LIMIT 25`
    );

    res.json({
      success: true,
      banks: banksRes.rows,
      accounts: accountsRes.rows,
      recentTransactions: txRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Fetches statement history for a specific external bank account.
 */
async function getExternalAccountTransactions(req, res, next) {
  try {
    const accountId = parseInt(req.params.accountId, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return res.status(400).json({ success: false, message: t(req, 'অবৈধ এক্সটার্নাল অ্যাকাউন্ট আইডি।', 'Invalid external account ID.') });
    }

    const accRes = await db.query(
      `SELECT a.*, b.bank_name, b.routing_number, b.swift_code, b.theme_color
       FROM external_bank_accounts a
       JOIN external_banks b ON b.bank_code = a.bank_code
       WHERE a.id = $1`,
      [accountId]
    );

    if (accRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'এক্সটার্নাল অ্যাকাউন্ট পাওয়া যায়নি।', 'External account not found.') });
    }

    const account = accRes.rows[0];
    const txRes = await db.query(
      `SELECT *
       FROM external_bank_transactions
       WHERE (from_bank_code = $1 AND from_account_number = $2)
          OR (to_bank_code = $1 AND to_account_number = $2)
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [account.bank_code, account.account_number]
    );

    res.json({
      success: true,
      account,
      transactions: txRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Opens a new demo customer account at a selected partner bank.
 */
async function createExternalAccount(req, res, next) {
  try {
    const {
      bank_code,
      account_holder_name,
      branch_name = 'Dhaka Principal Branch',
      account_type = 'Savings Account',
      initial_balance = 25000,
    } = req.body;

    const cleanBankCode = String(bank_code || '').trim().toUpperCase();
    const cleanHolder = String(account_holder_name || '').trim();
    const cleanBranch = String(branch_name || 'Dhaka Principal Branch').trim() || 'Dhaka Principal Branch';
    const cleanType = String(account_type || 'Savings Account').trim() || 'Savings Account';
    const openingBalance = Number(initial_balance);

    if (!cleanBankCode || cleanHolder.length < 2) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'ব্যাংক নির্বাচন এবং অ্যাকাউন্ট হোল্ডারের নাম (কমপক্ষে ২ অক্ষর) আবশ্যক।',
          'Bank selection and account holder name (min 2 chars) are required.'
        ),
      });
    }

    if (!Number.isFinite(openingBalance) || openingBalance < 0 || openingBalance > 50000000) {
      return res.status(400).json({
        success: false,
        message: t(req, 'প্রারম্ভিক ব্যালেন্স ০ থেকে ৫,০০,০০,০০০ টাকার মধ্যে হতে হবে।', 'Initial balance must be between 0 and 50,000,000 BDT.'),
      });
    }

    const bankRes = await db.query(
      `SELECT bank_code, bank_name, routing_number, swift_code, theme_color
       FROM external_banks
       WHERE bank_code = $1`,
      [cleanBankCode]
    );

    if (bankRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'নির্বাচিত পার্টনার ব্যাংক পাওয়া যায়নি।', 'Selected partner bank not found.') });
    }

    const bank = bankRes.rows[0];
    const prefix = bank.routing_number.replace(/\D/g, '').slice(0, 3) || '990';

    let created = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const randPart = String(Math.floor(1000000000 + Math.random() * 9000000000));
      const accNumber = `${prefix}${randPart}`;
      try {
        const insertRes = await db.query(
          `INSERT INTO external_bank_accounts (
             bank_code, account_number, account_holder_name, branch_name,
             account_type, balance, status, is_seed
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'Active', FALSE)
           RETURNING *`,
          [cleanBankCode, accNumber, cleanHolder, cleanBranch, cleanType, openingBalance.toFixed(2)]
        );
        created = insertRes.rows[0];
        break;
      } catch (insertErr) {
        if (insertErr.code !== '23505' || attempt === 4) throw insertErr;
      }
    }

    res.status(201).json({
      success: true,
      message: t(
        req,
        `${created.account_holder_name}-এর জন্য ${bank.bank_name} ডেমো অ্যাকাউন্ট ${created.account_number} তৈরি হয়েছে।`,
        `Created ${bank.bank_name} demo account ${created.account_number} for ${created.account_holder_name}.`
      ),
      account: {
        ...created,
        bank_name: bank.bank_name,
        routing_number: bank.routing_number,
        swift_code: bank.swift_code,
        theme_color: bank.theme_color,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Performs a branch cash deposit or utility bill payment for an external partner account.
 */
async function externalAccountQuickAction(req, res, next) {
  const client = await db.getClient();
  try {
    const accountId = parseInt(req.params.accountId, 10);
    const { action, amount, note } = req.body;
    const actionNorm = String(action || '').trim().toUpperCase();
    const actionAmount = Number(amount);
    const cleanNote = String(note || '').trim();

    if (!Number.isInteger(accountId) || accountId <= 0) {
      return res.status(400).json({ success: false, message: t(req, 'অবৈধ অ্যাকাউন্ট আইডি।', 'Invalid external account ID.') });
    }
    if (!['DEPOSIT', 'BILL_PAY'].includes(actionNorm)) {
      return res.status(400).json({ success: false, message: t(req, 'কার্যক্রম DEPOSIT অথবা BILL_PAY হতে হবে।', 'Action must be DEPOSIT or BILL_PAY.') });
    }
    if (!Number.isFinite(actionAmount) || actionAmount <= 0 || actionAmount > 10000000) {
      return res.status(400).json({ success: false, message: t(req, 'পরিমাণ ১ থেকে ১,০০,০০,০০০ টাকার মধ্যে হতে হবে।', 'Amount must be between 1 and 10,000,000 BDT.') });
    }

    await client.query('BEGIN');

    const accRes = await client.query(
      `SELECT a.*, b.bank_name
       FROM external_bank_accounts a
       JOIN external_banks b ON b.bank_code = a.bank_code
       WHERE a.id = $1
       FOR UPDATE OF a`,
      [accountId]
    );

    if (accRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'অ্যাকাউন্ট পাওয়া যায়নি।', 'External account not found.') });
    }

    const acc = accRes.rows[0];
    if (acc.status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: t(req, `অ্যাকাউন্টের অবস্থা '${acc.status}'। কার্যক্রম বন্ধ আছে।`, `Account status is '${acc.status}'. Action blocked.`) });
    }

    const currentBalance = parseFloat(acc.balance);
    if (actionNorm === 'BILL_PAY' && currentBalance < actionAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          `ইউটিলিটি বিল পরিশোধের জন্য পর্যাপ্ত ব্যালেন্স (৳${currentBalance.toFixed(2)}) নেই।`,
          `Insufficient balance (BDT ${currentBalance.toFixed(2)}) for utility bill payment.`
        ),
      });
    }

    const newBalance = actionNorm === 'DEPOSIT'
      ? Number((currentBalance + actionAmount).toFixed(2))
      : Number((currentBalance - actionAmount).toFixed(2));

    await client.query(
      `UPDATE external_bank_accounts
       SET balance = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [newBalance, acc.id]
    );

    const txRef = generateTxRef(actionNorm === 'DEPOSIT' ? 'DEP' : 'BILL');
    const isDeposit = actionNorm === 'DEPOSIT';

    const txInsert = await client.query(
      `INSERT INTO external_bank_transactions (
         tx_ref, channel,
         from_bank_code, from_bank_name, from_account_number, from_holder_name,
         to_bank_code, to_bank_name, to_account_number, to_holder_name,
         amount, fee_amount, note, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0.00, $12, 'Completed')
       RETURNING *`,
      [
        txRef,
        isDeposit ? 'CASH_COUNTER' : 'UTILITY_BILL',
        isDeposit ? 'CASH' : acc.bank_code,
        isDeposit ? 'Cash Counter / Branch' : acc.bank_name,
        isDeposit ? 'CASH_COUNTER' : acc.account_number,
        isDeposit ? acc.account_holder_name : acc.account_holder_name,
        isDeposit ? acc.bank_code : 'BILLER',
        isDeposit ? acc.bank_name : 'National Utility & Bill Clearing',
        isDeposit ? acc.account_number : 'UTILITY_BILLER',
        isDeposit ? acc.account_holder_name : (cleanNote || 'Utility Bill Payment').slice(0, 140),
        actionAmount.toFixed(2),
        cleanNote || (isDeposit ? 'Branch Cash Deposit' : 'Utility / Merchant Bill Payment'),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: isDeposit
        ? t(
            req,
            `${acc.bank_name} A/C ${acc.account_number}-এ ৳${actionAmount.toLocaleString()} সফলভাবে জমা হয়েছে।`,
            `Deposited BDT ${actionAmount.toLocaleString()} into ${acc.bank_name} A/C ${acc.account_number}.`
          )
        : t(
            req,
            `${acc.bank_name} A/C ${acc.account_number} থেকে ৳${actionAmount.toLocaleString()} ইউটিলিটি বিল পরিশোধ হয়েছে।`,
            `Paid utility bill of BDT ${actionAmount.toLocaleString()} from ${acc.bank_name} A/C ${acc.account_number}.`
          ),
      new_balance: newBalance,
      transaction: txInsert.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Safely verifies a Smart Banking PLC recipient account by account number (no sensitive PII).
 */
async function lookupSmartBankAccount(req, res, next) {
  try {
    const accountNumber = String(req.query.account_number || '').trim();
    if (!accountNumber) {
      return res.status(400).json({ success: false, message: t(req, 'অ্যাকাউন্ট নম্বর আবশ্যক।', 'account_number query parameter is required.') });
    }

    const resAcc = await db.query(
      `SELECT c.account_number, c.account_type, c.account_operational_status, c.kyc_status, u.full_name
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.account_number = $1`,
      [accountNumber]
    );

    if (resAcc.rows.length === 0) {
      return res.json({
        success: true,
        found: false,
        message: t(req, 'Smart Banking অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।', 'Smart Banking account not found.'),
      });
    }

    const row = resAcc.rows[0];
    res.json({
      success: true,
      found: true,
      account: {
        account_number: row.account_number,
        holder_name: row.full_name,
        account_type: row.account_type,
        account_operational_status: row.account_operational_status,
        kyc_status: row.kyc_status,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Executes an outward transfer from a Partner Bank demo account to either
 * Smart Banking PLC (real atomic credit!) or another Partner Bank account.
 */
async function executeExternalBankTransfer(req, res, next) {
  const client = await db.getClient();
  try {
    const {
      from_account_id,
      to_bank_code,
      to_account_number,
      to_holder_name,
      channel = 'NPSB',
      amount,
      note,
    } = req.body;

    const srcAccountId = parseInt(from_account_id, 10);
    const destBankCode = String(to_bank_code || '').trim().toUpperCase();
    const destAccNumber = String(to_account_number || '').trim();
    const cleanNote = String(note || '').trim();
    const transferAmount = Number(amount);

    if (!Number.isInteger(srcAccountId) || srcAccountId <= 0) {
      return res.status(400).json({ success: false, message: t(req, 'সঠিক উৎস পার্টনার অ্যাকাউন্ট নির্বাচন করুন।', 'Valid source partner account is required.') });
    }
    if (!destBankCode || !destAccNumber) {
      return res.status(400).json({ success: false, message: t(req, 'গন্তব্য ব্যাংক ও অ্যাকাউন্ট নম্বর আবশ্যক।', 'Destination bank and account number are required.') });
    }

    const channelInfo = resolveInterbankChannel(channel);
    if (!channelInfo) {
      return res.status(400).json({ success: false, message: t(req, 'অবৈধ চ্যানেল। NPSB, BEFTN অথবা RTGS নির্বাচন করুন।', 'Unsupported clearing channel. Use NPSB, BEFTN, or RTGS.') });
    }
    if (!Number.isFinite(transferAmount) || transferAmount <= 0 || transferAmount > 10000000) {
      return res.status(400).json({ success: false, message: t(req, 'ট্রান্সফারের পরিমাণ ১ থেকে ১,০০,০০,০০০ টাকার মধ্যে হতে হবে।', 'Transfer amount must be between 1 and 10,000,000 BDT.') });
    }

    const totalDebit = Number((transferAmount + channelInfo.fee).toFixed(2));

    await client.query('BEGIN');

    // 1. Lock source external bank account
    const srcRes = await client.query(
      `SELECT a.*, b.bank_name
       FROM external_bank_accounts a
       JOIN external_banks b ON b.bank_code = a.bank_code
       WHERE a.id = $1
       FOR UPDATE OF a`,
      [srcAccountId]
    );

    if (srcRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'উৎস এক্সটার্নাল ব্যাংক অ্যাকাউন্ট পাওয়া যায়নি।', 'Source external bank account not found.') });
    }

    const src = srcRes.rows[0];
    if (src.status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: t(req, `উৎস অ্যাকাউন্টের অবস্থা '${src.status}'। ট্রান্সফার বন্ধ।`, `Source account is '${src.status}'. Transfer blocked.`) });
    }

    if (destBankCode === src.bank_code && destAccNumber === src.account_number) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: t(req, 'একই অ্যাকাউন্টে ট্রান্সফার করা যাবে না।', 'Cannot transfer to the exact same account.') });
    }

    const srcBalance = parseFloat(src.balance);
    if (srcBalance < totalDebit) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স। মোট প্রয়োজন ৳${totalDebit.toFixed(2)} (পরিমাণ + ${channelInfo.channel} ফি ৳${channelInfo.fee.toFixed(2)}), উপলব্ধ ৳${srcBalance.toFixed(2)}।`,
          `Insufficient balance. Needed BDT ${totalDebit.toFixed(2)} (Amount + ${channelInfo.channel} Fee BDT ${channelInfo.fee.toFixed(2)}), available BDT ${srcBalance.toFixed(2)}.`
        ),
      });
    }

    const srcNewBalance = Number((srcBalance - totalDebit).toFixed(2));
    await client.query(
      `UPDATE external_bank_accounts
       SET balance = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [srcNewBalance, src.id]
    );

    const txRef = generateTxRef(`IB-${channelInfo.channel}`);
    let toBankName = '';
    let resolvedDestHolder = String(to_holder_name || '').trim() || 'External Beneficiary';
    let receiverNewBalance = null;

    if (destBankCode === 'SMARTBANK') {
      // Real-time atomic credit into Smart Banking PLC customer ledger!
      const sbRes = await client.query(
        `SELECT c.id, c.user_id, c.account_number, c.balance, c.account_operational_status, u.full_name
         FROM customers c
         JOIN users u ON u.id = c.user_id
         WHERE c.account_number = $1
         FOR UPDATE OF c`,
        [destAccNumber]
      );

      if (sbRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          success: false,
          message: t(req, `Smart Banking PLC অ্যাকাউন্ট '${destAccNumber}' পাওয়া যায়নি।`, `Smart Banking PLC account '${destAccNumber}' not found.`),
        });
      }

      const receiver = sbRes.rows[0];
      if (receiver.account_operational_status === 'Closed') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: t(
            req,
            'প্রাপকের Smart Banking PLC অ্যাকাউন্টটি বন্ধ (Closed) রয়েছে এবং ফান্ড গ্রহণ করতে পারবে না।',
            'Recipient Smart Banking PLC account is Closed and cannot receive inter-bank credits.'
          ),
        });
      }

      toBankName = 'Smart Banking PLC';
      resolvedDestHolder = receiver.full_name;
      receiverNewBalance = Number((parseFloat(receiver.balance) + transferAmount).toFixed(2));

      await client.query(
        `UPDATE customers
         SET balance = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [receiverNewBalance, receiver.id]
      );

      await client.query(
        `INSERT INTO real_transactions (
           transaction_number, customer_id, account_number, type, amount,
           counterparty_account, counterparty_name, reference, balance_after
         )
         VALUES ($1, $2, $3, 'Interbank_In', $4, $5, $6, $7, $8)`,
        [
          txRef,
          receiver.id,
          receiver.account_number,
          transferAmount.toFixed(2),
          `${src.bank_code}:${src.account_number}`,
          `${src.account_holder_name} (${src.bank_name})`,
          `${channelInfo.channel}${cleanNote ? ' - ' + cleanNote : ''}`,
          receiverNewBalance,
        ]
      );

      await client.query(
        `INSERT INTO notifications (user_id, title, message, channel)
         VALUES ($1, $2, $3, 'IN_APP')`,
        [
          receiver.user_id,
          '🌐 আন্তঃব্যাংক ফান্ড প্রাপ্তি (Inter-Bank Inward)',
          `${src.bank_name} (${src.account_holder_name}, A/C: ${src.account_number}) থেকে ${channelInfo.channel} এর মাধ্যমে ৳${transferAmount.toLocaleString()} আপনার অ্যাকাউন্টে জমা হয়েছে। নতুন ব্যালেন্স: ৳${receiverNewBalance.toLocaleString()} (Ref: ${txRef})।`,
        ]
      );

      // Settle any overdue/held BDT 690 yearly Debit Card fee from received funds
      try {
        const feeRes = await processAnnualCardFeeForCustomer({
          client,
          customerId: receiver.id,
          triggerSource: 'AUTO_CREDIT_SETTLE',
          ip: req.ip,
        });
        if (feeRes.charged) receiverNewBalance = feeRes.newBalance;
      } catch (e) {}
    } else {
      // Transfer to another partner bank
      const destBankRes = await client.query(
        `SELECT bank_code, bank_name FROM external_banks WHERE bank_code = $1`,
        [destBankCode]
      );
      if (destBankRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: t(req, `গন্তব্য ব্যাংক '${destBankCode}' পাওয়া যায়নি।`, `Destination bank '${destBankCode}' not found.`) });
      }
      toBankName = destBankRes.rows[0].bank_name;

      const destAccRes = await client.query(
        `SELECT * FROM external_bank_accounts
         WHERE bank_code = $1 AND account_number = $2
         FOR UPDATE`,
        [destBankCode, destAccNumber]
      );

      if (destAccRes.rows.length > 0) {
        const destAcc = destAccRes.rows[0];
        if (destAcc.status !== 'Active') {
          await client.query('ROLLBACK');
          return res.status(400).json({
            success: false,
            message: t(req, `${toBankName}-এ গন্তব্য অ্যাকাউন্টের অবস্থা '${destAcc.status}'।`, `Destination account in ${toBankName} is '${destAcc.status}'.`),
          });
        }
        resolvedDestHolder = destAcc.account_holder_name;
        receiverNewBalance = Number((parseFloat(destAcc.balance) + transferAmount).toFixed(2));
        await client.query(
          `UPDATE external_bank_accounts
           SET balance = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2`,
          [receiverNewBalance, destAcc.id]
        );
      }
    }

    const txInsert = await client.query(
      `INSERT INTO external_bank_transactions (
         tx_ref, channel,
         from_bank_code, from_bank_name, from_account_number, from_holder_name,
         to_bank_code, to_bank_name, to_account_number, to_holder_name,
         amount, fee_amount, note, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'Completed')
       RETURNING *`,
      [
        txRef,
        channelInfo.channel,
        src.bank_code,
        src.bank_name,
        src.account_number,
        src.account_holder_name,
        destBankCode,
        toBankName,
        destAccNumber,
        resolvedDestHolder,
        transferAmount.toFixed(2),
        channelInfo.fee.toFixed(2),
        cleanNote || `${channelInfo.channel} Inter-Bank Transfer`,
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: t(
        req,
        `${src.bank_name} থেকে ${toBankName} (${resolvedDestHolder}) বরাবর ${channelInfo.channel} এর মাধ্যমে ৳${transferAmount.toLocaleString()} সফলভাবে পাঠানো হয়েছে।`,
        `Successfully sent BDT ${transferAmount.toLocaleString()} from ${src.bank_name} to ${resolvedDestHolder} (${toBankName}) via ${channelInfo.channel}.`
      ),
      tx_ref: txRef,
      channel: channelInfo.channel,
      amount: transferAmount,
      fee: channelInfo.fee,
      total_debited: totalDebit,
      from_new_balance: srcNewBalance,
      destination_credited_in_db: receiverNewBalance !== null,
      destination_new_balance: receiverNewBalance,
      transaction: txInsert.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  CHANNEL_FEES,
  resolveInterbankChannel,
  generateTxRef,
  getPartnerBanksAndAccounts,
  getExternalAccountTransactions,
  createExternalAccount,
  externalAccountQuickAction,
  lookupSmartBankAccount,
  executeExternalBankTransfer,
};
