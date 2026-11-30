const db = require('../config/database');
const emailService = require('../services/emailService');
const { resolveInterbankChannel, generateTxRef } = require('./partnerBankController');
const { processAnnualCardFeeForCustomer } = require('../utils/cardChequeHelper');
const { t } = require('../utils/i18n');

/**
 * Execute an Outgoing Fund Transfer to another account
 * Strictly blocked at API-level if KYC is not Approved!
 */
async function executeTransfer(req, res, next) {
  const client = await db.getClient();
  try {
    const { receiver_account_number, recipient_account_number, recipient_account, amount, reference } = req.body;
    const cleanReceiverAcc = (receiver_account_number || recipient_account_number || recipient_account || '').trim();

    const transferAmount = parseFloat(amount);
    if (isNaN(transferAmount) || transferAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ট্রান্সফারের পরিমাণ একটি সঠিক ধনাত্মক সংখ্যা হতে হবে।', 'Transfer amount must be a valid positive number.')
      });
    }

    if (!cleanReceiverAcc) {
      return res.status(400).json({
        success: false,
        message: t(req, 'প্রাপকের অ্যাকাউন্ট নম্বর আবশ্যক।', 'Recipient account number is required.')
      });
    }

    await client.query('BEGIN');

    // Fetch and lock sender record
    const senderRes = await client.query(
      `SELECT c.*, u.full_name, u.email 
       FROM customers c 
       JOIN users u ON u.id = c.user_id 
       WHERE c.user_id = $1 FOR UPDATE`,
      [req.user.id]
    );

    if (senderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'প্রেরক অ্যাকাউন্ট পাওয়া যায়নি।', 'Sender account not found.') });
    }

    const sender = senderRes.rows[0];

    // --- STRICT BACKEND KYC RESTRICTION ---
    if (sender.kyc_status !== 'Approved') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'KYC_RESTRICTED',
        kyc_status: sender.kyc_status,
        message: t(
          req,
          `আউটগোয়িং ফান্ড ট্রান্সফার বন্ধ: আপনার KYC স্ট্যাটাস '${sender.kyc_status}'। ব্যাংক কর্মকর্তা KYC অনুমোদন না করা পর্যন্ত ট্রান্সফার করা যাবে না।`,
          `Outgoing Fund Transfer Blocked: Your KYC verification status is '${sender.kyc_status}'. Transfers to other accounts are strictly restricted until bank officers review and approve your KYC documents.`
        )
      });
    }

    // Check account operational status
    if (sender.account_operational_status === 'Closed') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_CLOSED',
        message: t(
          req,
          'এই ব্যাংক অ্যাকাউন্টটি স্থায়ীভাবে বন্ধ (Closed) করা হয়েছে। কোনো লেনদেন বা ফান্ড ট্রান্সফার সম্ভব নয়।',
          'This bank account is permanently Closed. Transfers are not permitted.'
        )
      });
    }

    if (sender.account_operational_status === 'Restricted' || sender.account_operational_status === 'Suspended') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_RESTRICTED',
        message: t(
          req,
          `অ্যাকাউন্টের বর্তমান অবস্থা '${sender.account_operational_status}'। আউটগোয়িং লেনদেন অনুমোদিত নয়।`,
          `Account operational status is '${sender.account_operational_status}'. Outgoing transactions are not permitted.`
        )
      });
    }

    // Check self-transfer
    if (sender.account_number === cleanReceiverAcc) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(req, 'নিজের অ্যাকাউন্ট নম্বরে ফান্ড ট্রান্সফার করা যাবে না।', 'Cannot transfer funds to your own account number.')
      });
    }

    // Check sender balance
    const currentBalance = parseFloat(sender.balance || 0);
    if (currentBalance < transferAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স। আপনার বর্তমান ব্যালেন্স ৳${currentBalance.toLocaleString()}, যা ৳${transferAmount.toLocaleString()} এর চেয়ে কম।`,
          `Insufficient funds. Your available balance is BDT ${currentBalance.toLocaleString()}, which is less than BDT ${transferAmount.toLocaleString()}.`
        )
      });
    }

    // Find and lock receiver record
    const receiverRes = await client.query(
      `SELECT c.*, u.full_name, u.email 
       FROM customers c 
       JOIN users u ON u.id = c.user_id 
       WHERE c.account_number = $1 FOR UPDATE`,
      [cleanReceiverAcc]
    );

    if (receiverRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: t(
          req,
          `Smart Banking PLC-তে প্রাপক অ্যাকাউন্ট নম্বর '${cleanReceiverAcc}' খুঁজে পাওয়া যায়নি।`,
          `Recipient account number '${cleanReceiverAcc}' does not exist in Smart Banking PLC.`
        )
      });
    }

    const receiver = receiverRes.rows[0];

    if (receiver.account_operational_status === 'Closed') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          `প্রাপক অ্যাকাউন্ট নম্বর '${cleanReceiverAcc}' স্থায়ীভাবে বন্ধ (Closed) রয়েছে। এই অ্যাকাউন্টে কোনো ফান্ড পাঠানো যাবে না।`,
          `Recipient account '${cleanReceiverAcc}' is permanently Closed and cannot receive funds.`
        )
      });
    }

    // Debit Sender
    const senderDebitRes = await client.query(
      `UPDATE customers 
       SET balance = balance - $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING balance`,
      [transferAmount, sender.id]
    );
    const senderNewBalance = parseFloat(senderDebitRes.rows[0].balance);

    // Credit Receiver
    const receiverCreditRes = await client.query(
      `UPDATE customers 
       SET balance = balance + $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING balance`,
      [transferAmount, receiver.id]
    );
    const receiverNewBalance = parseFloat(receiverCreditRes.rows[0].balance);

    const timestamp = Date.now();
    const senderTxnNumber = `TXN-OUT-${timestamp}-${sender.id}`;
    const receiverTxnNumber = `TXN-IN-${timestamp}-${receiver.id}`;

    // Record Sender Debit Transaction
    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Transfer_Out', $4, $5, $6, $7, $8)`,
      [
        senderTxnNumber,
        sender.id,
        sender.account_number,
        transferAmount,
        receiver.account_number,
        receiver.full_name,
        reference || 'Fund Transfer',
        senderNewBalance
      ]
    );

    // Record Receiver Credit Transaction
    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Transfer_In', $4, $5, $6, $7, $8)`,
      [
        receiverTxnNumber,
        receiver.id,
        receiver.account_number,
        transferAmount,
        sender.account_number,
        sender.full_name,
        reference || 'Fund Transfer Received',
        receiverNewBalance
      ]
    );

    // Notifications
    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        sender.user_id,
        'Fund Transfer Successful',
        `Successfully transferred BDT ${transferAmount.toLocaleString()} to ${receiver.full_name} (A/C: ${receiver.account_number}). Remaining balance: BDT ${senderNewBalance.toLocaleString()}.`
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        receiver.user_id,
        'Funds Received',
        `You have received BDT ${transferAmount.toLocaleString()} from ${sender.full_name} (A/C: ${sender.account_number}). New balance: BDT ${receiverNewBalance.toLocaleString()}.`
      ]
    );

    // Auto-settle any due/held BDT 690 yearly Debit Card fee for receiver
    try {
      await processAnnualCardFeeForCustomer({
        client,
        customerId: receiver.id,
        triggerSource: 'AUTO_CREDIT_SETTLE',
        ip: req.ip,
      });
    } catch (e) {}

    // Audit Log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'FUND_TRANSFER', 'real_transactions', $2, $3)`,
      [
        req.user.id,
        senderTxnNumber,
        JSON.stringify({
          sender_account: sender.account_number,
          receiver_account: receiver.account_number,
          amount: transferAmount,
          reference: reference || null
        })
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: t(
        req,
        `${receiver.full_name}-কে ৳${transferAmount.toLocaleString()} সফলভাবে ট্রান্সফার হয়েছে।`,
        `Successfully transferred BDT ${transferAmount.toLocaleString()} to ${receiver.full_name}.`
      ),
      transaction_number: senderTxnNumber,
      amount: transferAmount,
      remaining_balance: senderNewBalance,
      sender_balance: senderNewBalance,
      recipient: {
        account_number: receiver.account_number,
        name: receiver.full_name
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Customer: Get full real transaction history (Deposits and Transfers)
 */
async function getMyTransactions(req, res, next) {
  try {
    const custRes = await db.query('SELECT id, account_number, balance FROM customers WHERE user_id = $1', [req.user.id]);
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    const customer = custRes.rows[0];

    const result = await db.query(
      `SELECT * FROM real_transactions 
       WHERE customer_id = $1 
       ORDER BY created_at DESC 
       LIMIT 50`,
      [customer.id]
    );

    const enriched = result.rows.map(tx => {
      const normType = String(tx.type || '').trim().toUpperCase();
      const isCredit = ['CREDIT', 'DEPOSIT', 'TRANSFER_IN', 'INTERBANK_IN', 'REFUND'].includes(normType);
      return {
        ...tx,
        direction: isCredit ? 'CREDIT' : 'DEBIT',
        is_credit: isCredit
      };
    });

    res.json({
      success: true,
      account_number: customer.account_number,
      current_balance: parseFloat(customer.balance || 0),
      count: enriched.length,
      transactions: enriched
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Looks up a Partner Bank account by bank_code + account_number for Smart Bank customers.
 */
async function lookupPartnerAccount(req, res, next) {
  try {
    const bankCode = String(req.query.bank_code || '').trim().toUpperCase();
    const accountNumber = String(req.query.account_number || '').trim();

    if (!bankCode || !accountNumber) {
      return res.status(400).json({
        success: false,
        message: 'bank_code and account_number query parameters are required.',
      });
    }

    const bankRes = await db.query(
      `SELECT bank_code, bank_name, routing_number, swift_code FROM external_banks WHERE bank_code = $1`,
      [bankCode]
    );
    if (bankRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Partner bank not found.' });
    }

    const accRes = await db.query(
      `SELECT account_number, account_holder_name, branch_name, account_type, status
       FROM external_bank_accounts
       WHERE bank_code = $1 AND account_number = $2`,
      [bankCode, accountNumber]
    );

    if (accRes.rows.length === 0) {
      return res.json({
        success: true,
        found: false,
        bank: bankRes.rows[0],
        message: 'Account not pre-registered in demo portal; you may still enter recipient name manually to transfer.',
      });
    }

    const acc = accRes.rows[0];
    res.json({
      success: true,
      found: true,
      bank: bankRes.rows[0],
      account: {
        bank_code: bankCode,
        bank_name: bankRes.rows[0].bank_name,
        account_number: acc.account_number,
        holder_name: acc.account_holder_name,
        branch_name: acc.branch_name,
        account_type: acc.account_type,
        status: acc.status,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Executes an outward Inter-Bank transfer from a verified Smart Banking PLC customer
 * to a Partner Bank via NPSB / BEFTN / RTGS.
 */
async function executeInterbankTransfer(req, res, next) {
  const client = await db.getClient();
  try {
    const {
      target_bank_code,
      target_account_number,
      recipient_name,
      channel = 'NPSB',
      amount,
      reference,
    } = req.body;

    const bankCode = String(target_bank_code || '').trim().toUpperCase();
    const targetAcc = String(target_account_number || '').trim();
    const manualRecipientName = String(recipient_name || '').trim();
    const cleanRef = String(reference || '').trim();
    const transferAmount = Number(amount);

    if (!bankCode || bankCode === 'SMARTBANK' || !targetAcc) {
      return res.status(400).json({
        success: false,
        message: t(req, 'গন্তব্য পার্টনার ব্যাংক এবং অ্যাকাউন্ট নম্বর আবশ্যক।', 'Target partner bank and destination account number are required.'),
      });
    }

    const channelInfo = resolveInterbankChannel(channel);
    if (!channelInfo) {
      return res.status(400).json({
        success: false,
        message: t(req, 'অবৈধ ইন্টার-ব্যাংক চ্যানেল। NPSB, BEFTN অথবা RTGS নির্বাচন করুন।', 'Invalid inter-bank channel. Choose NPSB, BEFTN, or RTGS.'),
      });
    }

    if (!Number.isFinite(transferAmount) || transferAmount <= 0 || transferAmount > 10000000) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ট্রান্সফারের পরিমাণ ১ থেকে ১,০০,০০,০০০ টাকার মধ্যে হতে হবে।', 'Transfer amount must be between BDT 1 and BDT 10,000,000.'),
      });
    }

    const fee = channelInfo.fee;
    const totalDebit = Number((transferAmount + fee).toFixed(2));

    await client.query('BEGIN');

    const senderRes = await client.query(
      `SELECT c.*, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.user_id = $1
       FOR UPDATE OF c`,
      [req.user.id]
    );

    if (senderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'প্রেরকের Smart Banking প্রোফাইল পাওয়া যায়নি।', 'Sender Smart Banking profile not found.') });
    }

    const sender = senderRes.rows[0];

    if (sender.kyc_status !== 'Approved') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'KYC_RESTRICTED',
        kyc_status: sender.kyc_status,
        message: t(
          req,
          `আন্তঃব্যাংক ট্রান্সফার বন্ধ: আপনার KYC স্ট্যাটাস '${sender.kyc_status}'। KYC অনুমোদিত হলেই ট্রান্সফার করতে পারবেন।`,
          `Outgoing Inter-Bank Transfer Blocked: Your KYC verification status is '${sender.kyc_status}'. Transfers are permitted only after KYC approval.`
        ),
      });
    }

    if (['Closed', 'Restricted', 'Suspended'].includes(sender.account_operational_status)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_RESTRICTED',
        message: t(
          req,
          `অ্যাকাউন্টের অবস্থা '${sender.account_operational_status}'। আউটগোয়িং লেনদেন অনুমোদিত নয়।`,
          `Account operational status is '${sender.account_operational_status}'. Outgoing transactions are not permitted.`
        ),
      });
    }

    const senderBalance = parseFloat(sender.balance);
    if (senderBalance < totalDebit) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স। মোট প্রয়োজন ৳${totalDebit.toFixed(2)} (পরিমাণ ৳${transferAmount.toFixed(2)} + ${channelInfo.channel} ফি ৳${fee.toFixed(2)}), বর্তমান ব্যালেন্স ৳${senderBalance.toFixed(2)}।`,
          `Insufficient funds. Total needed is BDT ${totalDebit.toFixed(2)} (Amount BDT ${transferAmount.toFixed(2)} + ${channelInfo.channel} Fee BDT ${fee.toFixed(2)}), but available balance is BDT ${senderBalance.toFixed(2)}.`
        ),
      });
    }

    const bankRes = await client.query(
      `SELECT bank_code, bank_name, routing_number FROM external_banks WHERE bank_code = $1`,
      [bankCode]
    );
    if (bankRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, `পার্টনার ব্যাংক '${bankCode}' পাওয়া যায়নি।`, `Partner bank '${bankCode}' not found.`) });
    }
    const bank = bankRes.rows[0];

    // Check if recipient exists in Partner Bank Demo Registry (real dual-balance update!)
    const extAccRes = await client.query(
      `SELECT * FROM external_bank_accounts
       WHERE bank_code = $1 AND account_number = $2
       FOR UPDATE`,
      [bankCode, targetAcc]
    );

    let resolvedRecipientName = manualRecipientName;
    let partnerNewBalance = null;

    if (extAccRes.rows.length > 0) {
      const extAcc = extAccRes.rows[0];
      if (extAcc.status !== 'Active') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: t(req, `${bank.bank_name}-এর প্রাপক অ্যাকাউন্টটির অবস্থা '${extAcc.status}'।`, `Beneficiary account at ${bank.bank_name} is '${extAcc.status}'.`),
        });
      }
      resolvedRecipientName = extAcc.account_holder_name;
      partnerNewBalance = Number((parseFloat(extAcc.balance) + transferAmount).toFixed(2));
      await client.query(
        `UPDATE external_bank_accounts
         SET balance = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [partnerNewBalance, extAcc.id]
      );
    } else if (resolvedRecipientName.length < 2) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'অনিবন্ধিত পার্টনার অ্যাকাউন্ট নম্বরের জন্য প্রাপকের নাম (কমপক্ষে ২ অক্ষর) আবশ্যক।',
          'Recipient name (min 2 chars) is required for unregistered partner account numbers.'
        ),
      });
    }

    const balanceAfterTransfer = Number((senderBalance - transferAmount).toFixed(2));
    const senderNewBalance = Number((senderBalance - totalDebit).toFixed(2));

    await client.query(
      `UPDATE customers
       SET balance = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [senderNewBalance, sender.id]
    );

    const txRef = generateTxRef(`IB-${channelInfo.channel}`);
    const refLabel = `${channelInfo.channel}${cleanRef ? ' - ' + cleanRef : ''}`;

    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Interbank_Out', $4, $5, $6, $7, $8)`,
      [
        txRef,
        sender.id,
        sender.account_number,
        transferAmount.toFixed(2),
        `${bank.bank_code}:${targetAcc}`,
        `${resolvedRecipientName} (${bank.bank_name})`,
        refLabel,
        balanceAfterTransfer,
      ]
    );

    if (fee > 0) {
      await client.query(
        `INSERT INTO real_transactions (
           transaction_number, customer_id, account_number, type, amount,
           counterparty_account, counterparty_name, reference, balance_after
         )
         VALUES ($1, $2, $3, 'Fee', $4, $5, $6, $7, $8)`,
        [
          `${txRef}-FEE`,
          sender.id,
          sender.account_number,
          fee.toFixed(2),
          `${channelInfo.channel}_FEE`,
          `${channelInfo.channel} Clearing Charge`,
          `Charge for ${txRef} (${bank.bank_name})`,
          senderNewBalance,
        ]
      );
    }

    await client.query(
      `INSERT INTO external_bank_transactions (
         tx_ref, channel,
         from_bank_code, from_bank_name, from_account_number, from_holder_name,
         to_bank_code, to_bank_name, to_account_number, to_holder_name,
         amount, fee_amount, note, status
       )
       VALUES ($1, $2, 'SMARTBANK', 'Smart Banking PLC', $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Completed')`,
      [
        txRef,
        channelInfo.channel,
        sender.account_number,
        sender.full_name,
        bank.bank_code,
        bank.bank_name,
        targetAcc,
        resolvedRecipientName,
        transferAmount.toFixed(2),
        fee.toFixed(2),
        cleanRef || `${channelInfo.channel} Outward Transfer`,
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        sender.user_id,
        '🌐 আন্তঃব্যাংক ফান্ড ট্রান্সফার সম্পন্ন',
        `${bank.bank_name} (${resolvedRecipientName}, A/C: ${targetAcc}) এর অনুকূলে ${channelInfo.channel} এর মাধ্যমে ৳${transferAmount.toLocaleString()} সফলভাবে প্রেরণ করা হয়েছে (চার্জ: ৳${fee.toFixed(2)})। বর্তমান ব্যালেন্স: ৳${senderNewBalance.toLocaleString()} (Ref: ${txRef})।`,
      ]
    );

    await client.query('COMMIT');

    // Non-blocking confirmation email
    emailService
      .sendInterbankTransferEmail(sender.email, sender.full_name, {
        amount: transferAmount,
        fee,
        bankName: bank.bank_name,
        targetAccount: targetAcc,
        recipientName: resolvedRecipientName,
        channel: channelInfo.channel,
        txRef,
        newBalance: senderNewBalance,
      })
      .catch((mailErr) => {
        console.warn('[INTERBANK] Confirmation email skipped/failed:', mailErr.message);
      });

    res.json({
      success: true,
      message: t(
        req,
        `${bank.bank_name}-এর ${resolvedRecipientName} বরাবর ${channelInfo.channel} এর মাধ্যমে ৳${transferAmount.toLocaleString()} সফলভাবে পাঠানো হয়েছে।`,
        `Successfully sent BDT ${transferAmount.toLocaleString()} to ${resolvedRecipientName} (${bank.bank_name}) via ${channelInfo.channel}.`
      ),
      transaction_number: txRef,
      channel: channelInfo.channel,
      amount: transferAmount,
      fee,
      total_debited: totalDebit,
      remaining_balance: senderNewBalance,
      sender_balance: senderNewBalance,
      recipient: {
        bank_code: bank.bank_code,
        bank_name: bank.bank_name,
        account_number: targetAcc,
        name: resolvedRecipientName,
        credited_in_partner_portal: partnerNewBalance !== null,
        partner_new_balance: partnerNewBalance,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  executeTransfer,
  getMyTransactions,
  lookupPartnerAccount,
  executeInterbankTransfer,
};
