const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { uploadFileBuffer } = require('../services/cloudinaryService');
const emailService = require('../services/emailService');
const {
  CARD_ANNUAL_FEE,
  maskCardNumber,
  computeCardLifecycleInfo,
  processAnnualCardFeeForCustomer,
} = require('../utils/cardChequeHelper');
const { t } = require('../utils/i18n');

const activeAdminOTPs = new Map(); // Admin 2FA OTPs: email -> { otp, expiresAt, attempts, user }
const passwordResetOTPs = new Map(); // Password Reset OTPs: email -> { otp, expiresAt, attempts, user }
const cardPinOTPs = new Map(); // Card PIN Set / Change / Recovery OTPs: otpToken -> { otp, customerId, userId, email, maskedCard, mode, expiresAt, attempts }

function maskEmailAddress(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 1) return s;
  const local = s.slice(0, at);
  const domain = s.slice(at);
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(2, local.length - 2))}${domain}`;
}

/**
 * Verify a 6-digit OTP against an in-memory OTP store with expiry and attempt limit
 */
function verifyOTPFromStore(store, email, otp, req = null) {
  const key = String(email || '').toLowerCase().trim();
  const record = store.get(key);
  if (!record) {
    return {
      ok: false,
      status: 400,
      message: t(
        req,
        'ওটিপি সেশনের মেয়াদ শেষ হয়েছে অথবা পাওয়া যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
        'OTP session expired or not found. Please request a new code and try again.'
      )
    };
  }

  if (Date.now() > record.expiresAt) {
    store.delete(key);
    return {
      ok: false,
      status: 400,
      message: t(
        req,
        'ওটিপি কোডের মেয়াদ উত্তীর্ণ হয়েছে। অনুগ্রহ করে নতুন ওটিপি কোড নিন।',
        'OTP code has expired. Please request a new OTP code.'
      )
    };
  }

  if (record.otp !== String(otp).trim()) {
    record.attempts = (record.attempts || 0) + 1;
    const remaining = 5 - record.attempts;
    if (record.attempts >= 5) {
      store.delete(key);
      return {
        ok: false,
        status: 429,
        message: t(
          req,
          'একাধিকবার ভুল ওটিপি দেওয়ায় কোডটি বাতিল করা হয়েছে। অনুগ্রহ করে পুনরায় শুরু করুন।',
          'Too many invalid OTP attempts. This code has been invalidated; please start again.'
        )
      };
    }
    return {
      ok: false,
      status: 400,
      message: t(
        req,
        `ভুল ওটিপি কোড (${remaining} বার চেষ্টা বাকি)। আপনার ইমেইলে প্রেরিত ৬-ডিজিট কোডটি সঠিকভাবে লিখুন।`,
        `Invalid OTP code (${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining). Please enter the 6-digit code sent to your email.`
      )
    };
  }

  store.delete(key);
  return { ok: true, record };
}

/**
 * Persist hashed new password, record audit log, in-app alert & email notice
 */
async function applyPasswordChange({ user, newPassword, auditAction, req }) {
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(newPassword, salt);

  await db.query(
    'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
    [passwordHash, user.id]
  );

  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address, user_agent)
     VALUES ($1, $2, 'users', $3, $4, $5, $6)`,
    [
      user.id,
      auditAction,
      String(user.id),
      JSON.stringify({ email: user.email, role: user.role }),
      req.ip || '127.0.0.1',
      req.headers['user-agent'] || 'Unknown'
    ]
  );

  await db.query(
    `INSERT INTO notifications (user_id, title, message, channel)
     VALUES ($1, $2, $3, 'IN_APP')`,
    [
      user.id,
      'পাসওয়ার্ড পরিবর্তন সংক্রান্ত সতর্কতা',
      'আপনার Smart Banking PLC অ্যাকাউন্টের পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে। আপনি নিজে এটি না করে থাকলে অবিলম্বে ১৬২১৮ নম্বরে যোগাযোগ করুন।'
    ]
  );

  try {
    await emailService.sendPasswordChangedNotice(user.email, user.full_name);
  } catch (mailErr) {
    console.error('[Password Changed Email Warning]:', mailErr.message);
  }
}

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_banking_portal_2026_dev_mode';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';

/**
 * Register a new customer / Open a new account with KYC documents
 */
async function register(req, res, next) {
  const client = await db.getClient();
  try {
    const {
      full_name,
      email,
      phone,
      password,
      father_name,
      mother_name,
      date_of_birth,
      nid_number,
      present_address,
      permanent_address,
      occupation = 'Salaried',
      monthly_income = 0,
      source_of_funds = 'Salary',
      account_type = 'Smart Savings Account',
      nominee_name,
      nominee_relation,
      nominee_nid,
      address
    } = req.body;

    if (!full_name || !email || !password || !phone || !nid_number) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'পূর্ণ নাম, ইমেইল ঠিকানা, মোবাইল নম্বর, পাসওয়ার্ড এবং জাতীয় পরিচয়পত্র (NID) নম্বর আবশ্যক।',
          'Full Name, Email Address, Mobile Number, Password, and National ID (NID) number are all required.'
        ),
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanPhone = phone.trim().replace(/[\s-]/g, '');
    const cleanNid = nid_number.trim().replace(/[\s-]/g, '');

    if (cleanEmail === cleanPhone || cleanEmail === cleanNid || cleanPhone === cleanNid) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'ইমেইল, মোবাইল নম্বর এবং জাতীয় পরিচয়পত্র (NID) নম্বর কোনোভাবেই পরস্পর এক হতে পারবে না। প্রতিটির জন্য আলাদা তথ্য প্রদান করুন।',
          'Email, Mobile Number, and National ID (NID) cannot be identical to each other. Please provide unique information for each.'
        ),
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: t(req, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters long.'),
      });
    }

    await client.query('BEGIN');

    // 1. Strict Check: Email must be unique across all accounts
    const existingEmail = await client.query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
    if (existingEmail.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: t(
          req,
          'এই ইমেইল ঠিকানাটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। অন্য একটি ইমেইল ঠিকানা ব্যবহার করুন।',
          'An account already exists with this email address. Please use a different email.'
        ),
      });
    }

    // 2. Strict Check: Phone number must be unique across all accounts
    const existingPhone = await client.query('SELECT id FROM users WHERE phone = $1', [cleanPhone]);
    if (existingPhone.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: t(
          req,
          'এই মোবাইল নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। একই মোবাইল নম্বর দিয়ে অন্য কেউ অ্যাকাউন্ট খুলতে পারবে না।',
          'An account already exists with this mobile number. Multiple accounts cannot be opened with the same phone number.'
        ),
      });
    }

    // 3. Strict Check: NID Number must be unique across all accounts
    const existingNid = await client.query('SELECT id FROM customers WHERE nid_number = $1', [cleanNid]);
    if (existingNid.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: t(
          req,
          'এই জাতীয় পরিচয়পত্র (NID) নম্বরটি দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে। একই NID নম্বর দিয়ে একাধিক অ্যাকাউন্ট খোলা যাবে না।',
          'An account already exists with this National ID (NID) number. Multiple accounts cannot be created with the same NID.'
        ),
      });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    // Insert user record
    const userRes = await client.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, 'CUSTOMER', TRUE)
       RETURNING id, full_name, email, phone, role, created_at`,
      [full_name.trim(), cleanEmail, cleanPhone, password_hash]
    );
    const user = userRes.rows[0];

    // Generate unique 10-digit authentic account number: 2026 + 6 random digits
    const year = new Date().getFullYear();
    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const accountNumber = `${year}${randomDigits}`;
    const customerRef = `CUST-${year}-${String(user.id).padStart(4, '0')}`;

    // Insert customer profile
    const custRes = await client.query(
      `INSERT INTO customers (
         user_id, customer_reference, account_number, date_of_birth, address,
         father_name, mother_name, permanent_address, occupation, monthly_income,
         source_of_funds, account_type, kyc_status, account_operational_status, balance,
         nominee_name, nominee_relation, nominee_nid, nid_number
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'Pending', 'Restricted', 0.00, $13, $14, $15, $16)
       RETURNING *`,
      [
        user.id,
        customerRef,
        accountNumber,
        date_of_birth || null,
        present_address || address || null,
        father_name || null,
        mother_name || null,
        permanent_address || null,
        occupation || 'Salaried',
        parseFloat(monthly_income) || 0.00,
        source_of_funds || 'Salary',
        (account_type && account_type !== 'Prime Savings Account' ? account_type : 'Smart Savings Account'),
        nominee_name || null,
        nominee_relation || null,
        nominee_nid || null,
        cleanNid
      ]
    );
    const customer = custRes.rows[0];

    // Handle any uploaded KYC documents (via Multer req.files)
    const uploadedDocs = [];
    if (req.files) {
      const docTypeMapping = {
        applicant_photo: { title: "Applicant Photograph (Used for Profile & Debit Card)" },
        nid_front: { title: "NID Card Front Side (Used for Identity Proof)" },
        nid_back: { title: "NID Card Back Side (Used for Address & Barcode Verification)" },
        signature: { title: "Applicant Signature (Used for Cheque & Transaction Verification)" },
        nominee_photo: { title: "Nominee Photograph (Used for Nominee Verification)" },
        nominee_nid: { title: "Nominee Identity Document (Used for Legal Nominee Verification)" },
        utility_bill: { title: "Utility Bill (Used for Address Verification)" },
        income_proof: { title: "Proof of Income / Salary Slip / Trade License (Used for AML & KYC Eligibility)" }
      };

      for (const [fieldName, meta] of Object.entries(docTypeMapping)) {
        const fileArr = req.files[fieldName];
        if (fileArr && fileArr.length > 0) {
          const f = fileArr[0];
          try {
            const uploadRes = await uploadFileBuffer(f.buffer, f.originalname, 'Smart-Banking-Service-Request-Portal/kyc');
            const docInsert = await client.query(`
              INSERT INTO kyc_documents (
                customer_id, doc_type, title, file_url, cloudinary_public_id,
                file_name, mime_type, file_size_bytes, verification_status
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Pending')
              RETURNING *
            `, [
              customer.id,
              fieldName,
              meta.title,
              uploadRes.secure_url,
              uploadRes.public_id,
              f.originalname,
              f.mimetype,
              f.size
            ]);
            uploadedDocs.push(docInsert.rows[0]);
          } catch (uploadErr) {
            console.warn(`[KYC Upload Warning for ${fieldName}]:`, uploadErr.message);
          }
        }
      }
    }

    // Create welcome notification
    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        user.id,
        'Welcome to Smart Banking PLC',
        `Account created successfully! Your Account Number is ${accountNumber}. Your account is currently under Pending KYC verification. You can deposit money into your account, but outgoing fund transfers remain restricted until KYC documents are approved.`
      ]
    );

    // Create audit log
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'ACCOUNT_OPENING_REGISTER', 'users', $2, $3, $4)`,
      [
        user.id,
        String(user.id),
        JSON.stringify({
          email: user.email,
          customer_reference: customerRef,
          account_number: accountNumber,
          account_type: customer.account_type,
          documents_uploaded: uploadedDocs.length
        }),
        req.ip || '127.0.0.1'
      ]
    );

    await client.query('COMMIT');

    // Generate JWT
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.status(201).json({
      success: true,
      message: t(
        req,
        'অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে (KYC অনুমোদনের অপেক্ষায়)।',
        'Account created successfully with Pending KYC status.'
      ),
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        customer_id: customer.id,
        customer_reference: customer.customer_reference,
        account_number: customer.account_number,
        account_type: customer.account_type,
        balance: 0.00,
        kyc_status: 'Pending',
        account_operational_status: 'Restricted',
        address: customer.address,
        uploaded_documents_count: uploadedDocs.length
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Login user (Customer or Admin)
 */
async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: t(req, 'অনুগ্রহ করে ইমেইল এবং পাসওয়ার্ড উভয়ই লিখুন।', 'Please provide both email and password.'),
      });
    }

    const query = `
      SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.role, u.is_active,
             c.id AS customer_id, c.customer_reference, c.account_number, c.address,
             c.father_name, c.mother_name, c.permanent_address, c.occupation,
             c.monthly_income, c.source_of_funds, c.account_type, c.kyc_status,
             c.kyc_rejection_reason, c.account_operational_status, c.balance,
             c.nominee_name, c.nominee_relation, c.nominee_nid,
             a.id AS admin_id, a.staff_reference, a.department
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      LEFT JOIN admins a ON a.user_id = u.id
      WHERE u.email = $1
    `;
    const result = await db.query(query, [email.toLowerCase().trim()]);

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: t(req, 'ভুল ইমেইল বা পাসওয়ার্ড।', 'Invalid email or password.'),
      });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: t(
          req,
          'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।',
          'This account has been deactivated. Please contact support.'
        ),
      });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: t(req, 'ভুল ইমেইল বা পাসওয়ার্ড।', 'Invalid email or password.'),
      });
    }

    // Admin 2FA Requirement: Send 6-digit OTP to Admin Email
    if (user.role === 'ADMIN') {
      const otp = crypto.randomInt(100000, 1000000).toString();
      const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

      const mailRes = await emailService.sendAdminLoginOTP(user.email, otp);

      if (!mailRes.delivered && !mailRes.simulated) {
        return res.status(503).json({
          success: false,
          message: t(
            req,
            'অ্যাডমিন ইমেইলে ওটিপি পাঠানো সম্ভব হয়নি। অনুগ্রহ করে SMTP সেটিংস বা নেটওয়ার্ক পরীক্ষা করে পুনরায় চেষ্টা করুন।',
            'Unable to send OTP to admin email. Please check SMTP settings or network connectivity and try again.'
          ),
        });
      }

      activeAdminOTPs.set(user.email.toLowerCase(), {
        otp,
        expiresAt,
        attempts: 0,
        user
      });

      const responsePayload = {
        success: true,
        require_otp: true,
        email_delivered: Boolean(mailRes.delivered),
        email: user.email,
        message: mailRes.delivered
          ? t(
              req,
              `নিরাপত্তা কোড (OTP) আপনার ${user.email} ইমেইলে পাঠানো হয়েছে। ইনবক্স চেক করে ৬ ডিজিটের কোডটি প্রদান করুন।`,
              `Security code (OTP) has been sent to ${user.email}. Please check your inbox and enter the 6-digit code.`
            )
          : t(
              req,
              'নিরাপত্তা কোড (OTP) জেনারেট হয়েছে। অনুগ্রহ করে ৬ ডিজিটের কোডটি প্রদান করুন।',
              'Security code (OTP) generated. Please enter the 6-digit code.'
            ),
      };

      if (mailRes.simulated && mailRes.dev_otp) {
        responsePayload.dev_otp = mailRes.dev_otp;
      }

      return res.json(responsePayload);
    }

    // Generate JWT (For Customer Login)
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // Record login audit log
    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address, user_agent)
       VALUES ($1, 'USER_LOGIN', 'users', $2, $3, $4, $5)`,
      [
        user.id,
        String(user.id),
        JSON.stringify({ role: user.role }),
        req.ip || '127.0.0.1',
        req.headers['user-agent'] || 'Unknown'
      ]
    );

    res.json({
      success: true,
      message: t(req, 'লগইন সফল হয়েছে!', 'Login successful.'),
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        customer_id: user.customer_id,
        customer_reference: user.customer_reference,
        account_number: user.account_number,
        account_type: user.account_type,
        balance: parseFloat(user.balance || 0),
        kyc_status: user.kyc_status || 'Pending',
        kyc_rejection_reason: user.kyc_rejection_reason,
        account_operational_status: user.account_operational_status || 'Restricted',
        address: user.address,
        occupation: user.occupation,
        monthly_income: user.monthly_income,
        admin_id: user.admin_id,
        staff_reference: user.staff_reference,
        department: user.department,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Verify Admin 2FA Email OTP
 */
async function verifyAdminOTP(req, res, next) {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'অনুগ্রহ করে ইমেইল এবং ৬-ডিজিটের ওটিপি (OTP) কোড প্রদান করুন।',
          'Please provide both your email and the 6-digit OTP code.'
        )
      });
    }

    const check = verifyOTPFromStore(activeAdminOTPs, email, otp, req);
    if (!check.ok) {
      return res.status(check.status).json({
        success: false,
        message: check.message
      });
    }

    const user = check.record.user;

    // Generate JWT
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // Record audit log
    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address, user_agent)
       VALUES ($1, 'ADMIN_2FA_LOGIN_SUCCESS', 'users', $2, $3, $4, $5)`,
      [
        user.id,
        String(user.id),
        JSON.stringify({ role: user.role, email: user.email, auth_method: 'EMAIL_OTP_2FA' }),
        req.ip || '127.0.0.1',
        req.headers['user-agent'] || 'Unknown'
      ]
    );

    res.json({
      success: true,
      message: t(req, '✅ অ্যাডমিন ২-স্টেপ ভেরিফিকেশন সফল হয়েছে!', '✅ Admin 2-step verification successful!'),
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        admin_id: user.admin_id,
        staff_reference: user.staff_reference,
        department: user.department
      }
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Get current authenticated user details
 */
async function getMe(req, res) {
  let u = req.user || {};

  // Automatic annual card maintenance check (BDT 690 / year; sets purchase hold if balance < 690)
  if (u.customer_id && u.card_number && !['Not Issued', 'Closed'].includes(u.card_status) && u.account_operational_status !== 'Closed') {
    const preLifecycle = computeCardLifecycleInfo(u);
    if (preLifecycle.is_annual_fee_due) {
      const client = await db.getClient();
      try {
        await client.query('BEGIN');
        const sweepRes = await processAnnualCardFeeForCustomer({
          client,
          customerId: u.customer_id,
          triggerSource: 'AUTO',
          ip: req.ip,
        });
        await client.query('COMMIT');
        if (sweepRes.charged || sweepRes.holdApplied) {
          const fresh = await db.query(
            `SELECT balance, card_annual_fee_last_charged_at, card_annual_fee_years_paid, card_annual_fee_hold
             FROM customers WHERE id = $1`,
            [u.customer_id]
          );
          if (fresh.rows.length > 0) {
            u = { ...u, ...fresh.rows[0] };
          }
        }
      } catch (sweepErr) {
        await client.query('ROLLBACK').catch(() => {});
      } finally {
        client.release();
      }
    }
  }

  const cardDelivered = ['Inactive', 'Active', 'Blocked'].includes(u.card_status);
  const maskedCard = u.card_number ? maskCardNumber(u.card_number) : null;
  const hasCardPin = Boolean(u.card_pin_hash);
  const safeUser = { ...u };
  delete safeUser.card_pin_hash;
  const cardLifecycle = computeCardLifecycleInfo(u);

  res.json({
    success: true,
    user: {
      ...safeUser,
      card_number: cardDelivered ? u.card_number : null,
      card_number_masked: maskedCard,
      card_cvc: cardDelivered ? (u.card_cvc || null) : null,
      has_card_pin: hasCardPin,
      card_lifecycle: cardLifecycle,
      customer: {
        id: u.customer_id,
        customer_reference: u.customer_reference,
        account_number: u.account_number,
        account_type: u.account_type,
        balance: parseFloat(u.balance || 0),
        kyc_status: u.kyc_status || 'Pending',
        kyc_rejection_reason: u.kyc_rejection_reason,
        account_operational_status: u.account_operational_status || 'Restricted',
        address: u.address,
        permanent_address: u.permanent_address,
        father_name: u.father_name,
        mother_name: u.mother_name,
        nid_number: u.nid_number,
        occupation: u.occupation,
        monthly_income: u.monthly_income,
        nominee_name: u.nominee_name,
        nominee_relation: u.nominee_relation,
        nominee_nid: u.nominee_nid,
        card_number: cardDelivered ? u.card_number : null,
        card_number_masked: maskedCard,
        card_cvc: cardDelivered ? (u.card_cvc || null) : null,
        has_card_pin: hasCardPin,
        card_status: u.card_status || 'Not Issued',
        card_expiry_date: u.card_expiry_date || null,
        card_issued_at: u.card_issued_at || null,
        card_annual_fee_last_charged_at: u.card_annual_fee_last_charged_at || null,
        card_annual_fee_years_paid: parseInt(u.card_annual_fee_years_paid || 0, 10),
        card_annual_fee_hold: Boolean(u.card_annual_fee_hold),
        card_renewal_count: parseInt(u.card_renewal_count || 0, 10),
        card_lifecycle: cardLifecycle,
        card_ready_email_sent: Boolean(u.card_ready_email_sent),
        card_delivered_at: u.card_delivered_at || null,
        cheque_book_number: u.cheque_book_number || null,
        cheque_book_leaves_remaining: parseInt(u.cheque_book_leaves_remaining || 0, 10),
        cheque_book_status: u.cheque_book_status || 'Not Issued',
        cheque_ready_email_sent: Boolean(u.cheque_ready_email_sent),
        initial_card_issued: Boolean(u.initial_card_issued),
        initial_cheque_book_issued: Boolean(u.initial_cheque_book_issued),
      }
    },
  });
}

/**
 * Update authenticated user profile
 */
async function updateProfile(req, res, next) {
  try {
    const { full_name, phone, address } = req.body;
    const userId = req.user.id;

    if (full_name) {
      await db.query('UPDATE users SET full_name = $1 WHERE id = $2', [full_name.trim(), userId]);
    }
    if (phone) {
      await db.query('UPDATE users SET phone = $1 WHERE id = $2', [phone.trim(), userId]);
    }
    if (address && req.user.customer_id) {
      await db.query('UPDATE customers SET address = $1 WHERE id = $2', [address.trim(), req.user.customer_id]);
    }

    res.json({
      success: true,
      message: t(req, 'প্রোফাইল সফলভাবে হালনাগাদ হয়েছে।', 'Profile updated successfully.'),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Change password for authenticated user (Customer or Admin)
 */
async function changePassword(req, res, next) {
  try {
    const currentPassword = req.body.current_password || req.body.currentPassword;
    const newPassword = req.body.new_password || req.body.newPassword;
    const confirmPassword = req.body.confirm_password || req.body.confirmPassword;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'বর্তমান পাসওয়ার্ড এবং নতুন পাসওয়ার্ড উভয়ই প্রদান করুন।',
          'Please provide both your current password and new password.'
        )
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters long.')
      });
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।', 'New password and confirmation password do not match.')
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পাসওয়ার্ডটি বর্তমান পাসওয়ার্ডের চেয়ে ভিন্ন হতে হবে।', 'New password must be different from your current password.')
      });
    }

    const userRes = await db.query(
      'SELECT id, full_name, email, password_hash, role FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।', 'User not found.') });
    }

    const user = userRes.rows[0];
    const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: t(req, 'বর্তমান পাসওয়ার্ডটি সঠিক নয়।', 'Current password is incorrect.')
      });
    }

    await applyPasswordChange({ user, newPassword, auditAction: 'PASSWORD_CHANGED', req });

    res.json({
      success: true,
      message: t(req, '✅ আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে!', '✅ Your password has been changed successfully!')
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Request Password Reset OTP via registered Email (Customer or Admin)
 */
async function forgotPassword(req, res, next) {
  try {
    const { email, portal } = req.body;
    if (!email || !String(email).trim()) {
      return res.status(400).json({
        success: false,
        message: t(req, 'অনুগ্রহ করে আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন।', 'Please enter your registered email address.')
      });
    }

    const cleanEmail = String(email).toLowerCase().trim();
    const userRes = await db.query(
      'SELECT id, full_name, email, role, is_active FROM users WHERE email = $1',
      [cleanEmail]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: t(req, 'এই ইমেইল ঠিকানা দিয়ে কোনো নিবন্ধিত অ্যাকাউন্ট পাওয়া যায়নি।', 'No registered account found with this email address.')
      });
    }

    const user = userRes.rows[0];
    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: t(req, 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে ব্যাংকের সাথে যোগাযোগ করুন।', 'This account has been deactivated. Please contact the bank.')
      });
    }

    if (portal === 'ADMIN' && user.role !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        message: t(req, 'এই ইমেইলটি ব্যাংক অফিসার/অ্যাডমিন অ্যাকাউন্ট নয়।', 'This email is not a Bank Officer / Admin account.')
      });
    }
    if (portal === 'CUSTOMER' && user.role === 'ADMIN') {
      return res.status(403).json({
        success: false,
        message: t(req, 'অ্যাডমিন পাসওয়ার্ড রিসেট করতে ব্যাংক অফিসার লগইন পোর্টাল ব্যবহার করুন।', 'Please use the Bank Officer Portal to reset an admin password.')
      });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000;

    const mailRes = await emailService.sendPasswordResetOTP(user.email, otp, user.full_name);

    if (!mailRes.delivered && !mailRes.simulated) {
      return res.status(503).json({
        success: false,
        message: t(req, 'পাসওয়ার্ড রিসেট ওটিপি ইমেইল পাঠানো যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।', 'Failed to send password reset OTP email. Please try again later.')
      });
    }

    passwordResetOTPs.set(cleanEmail, {
      otp,
      expiresAt,
      attempts: 0,
      user
    });

    const payload = {
      success: true,
      require_otp: true,
      email_delivered: Boolean(mailRes.delivered),
      email: user.email,
      message: mailRes.delivered
        ? t(
            req,
            `পাসওয়ার্ড রিসেট ওটিপি আপনার ${user.email} ইমেইলে পাঠানো হয়েছে। ইনবক্স বা স্প্যাম চেক করুন।`,
            `Password reset OTP has been sent to ${user.email}. Please check your inbox or spam folder.`
          )
        : t(
            req,
            'পাসওয়ার্ড রিসেট ওটিপি জেনারেট হয়েছে। অনুগ্রহ করে ৬-ডিজিট কোড লিখুন।',
            'Password reset OTP generated. Please enter the 6-digit code.'
          )
    };

    if (mailRes.simulated && mailRes.dev_otp) {
      payload.dev_otp = mailRes.dev_otp;
    }

    res.json(payload);
  } catch (err) {
    next(err);
  }
}

/**
 * Reset Password using verified Email OTP
 */
async function resetPassword(req, res, next) {
  try {
    const email = req.body.email;
    const otp = req.body.otp;
    const newPassword = req.body.new_password || req.body.newPassword;
    const confirmPassword = req.body.confirm_password || req.body.confirmPassword;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ইমেইল, ৬-ডিজিট ওটিপি কোড এবং নতুন পাসওয়ার্ড প্রদান করুন।', 'Please provide email, 6-digit OTP code, and new password.')
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters long.')
      });
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।', 'New password and confirmation password do not match.')
      });
    }

    const check = verifyOTPFromStore(passwordResetOTPs, email, otp, req);
    if (!check.ok) {
      return res.status(check.status).json({
        success: false,
        message: check.message
      });
    }

    const user = check.record.user;
    await applyPasswordChange({ user, newPassword, auditAction: 'PASSWORD_RESET_VIA_OTP', req });

    res.json({
      success: true,
      message: t(
        req,
        '✅ পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
        '✅ Password reset successfully! You can now sign in with your new password.'
      )
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Customer self-service: Activate delivered Debit Card (blocked if card_status === 'Blocked')
 */
async function activateMyCard(req, res, next) {
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    const custRes = await db.query(
      `SELECT c.id, c.user_id, c.account_number, c.card_number, c.card_status, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [req.user.customer_id]
    );

    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক তথ্য পাওয়া যায়নি।', 'Customer profile not found.') });
    }

    const customer = custRes.rows[0];
    if (!customer.card_number || customer.card_status === 'Not Issued') {
      return res.status(400).json({ success: false, message: t(req, 'আপনার নামে এখনো কোনো কার্ড ইস্যু করা হয়নি।', 'No debit card has been issued for your account yet.') });
    }
    if (customer.card_status === 'Pending Pickup') {
      return res.status(400).json({
        success: false,
        message: t(
          req,
          'আপনার কার্ডটি এখনো ব্রাঞ্চ থেকে ডেলিভারি করা হয়নি। কার্ড হাতে পাওয়ার পর অ্যাক্টিভ করতে পারবেন।',
          'Your card has not been delivered from the branch yet. Please collect it first before activating.'
        )
      });
    }
    if (customer.card_status === 'Blocked') {
      return res.status(403).json({
        success: false,
        code: 'CARD_BLOCKED',
        message: t(
          req,
          'আপনার কার্ডটি বর্তমানে ব্লক অবস্থায় আছে। নিরাপত্তার কারণে সরাসরি অ্যাক্টিভ করা সম্ভব নয় — অনুগ্রহ করে সার্ভিস রিকোয়েস্ট থেকে কমেন্ট করে ব্যাংক অ্যাডমিনের মাধ্যমে অ্যাক্টিভ করুন।',
          'Your card is currently blocked. For security reasons, please submit a Service Request with a comment so a bank officer can reactivate it.'
        )
      });
    }
    if (customer.card_status === 'Active') {
      return res.status(400).json({ success: false, message: t(req, 'আপনার কার্ডটি ইতিমধ্যেই অ্যাক্টিভ রয়েছে।', 'Your debit card is already active.') });
    }

    await db.query(
      `UPDATE customers
       SET card_status = 'Active',
           updated_at = NOW()
       WHERE id = $1`,
      [customer.id]
    );

    const masked = maskCardNumber(customer.card_number);

    await db.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        'ডেবিট কার্ড সক্রিয় করা হয়েছে',
        `আপনার কার্ড (${masked}) সফলভাবে অ্যাক্টিভ করা হয়েছে। এখন এটি ব্যবহারযোগ্য। কার্ড হারিয়ে গেলে পোর্টাল থেকে সাথে সাথে ব্লক করুন।`
      ]
    );

    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'CUSTOMER_CARD_ACTIVATED', 'customers', $2, $3, $4)`,
      [
        req.user.id,
        String(customer.id),
        JSON.stringify({ card_masked: masked, account_number: customer.account_number }),
        req.ip || '127.0.0.1'
      ]
    );

    try {
      await emailService.sendCardActivatedEmail(
        customer.email,
        customer.full_name,
        masked,
        customer.account_number,
        false
      );
    } catch (mailErr) {
      console.error('[Card Activated Email Error]:', mailErr.message);
    }

    res.json({
      success: true,
      card_status: 'Active',
      message: t(req, '✅ আপনার ডেবিট কার্ড সফলভাবে অ্যাক্টিভ করা হয়েছে!', '✅ Your debit card has been activated successfully!')
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Step 1: Request 6-Digit Email OTP to Set (new card), Change, or Recover Forgotten 4-Digit Debit Card PIN
 */
async function requestMyCardPinOTP(req, res, next) {
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    const custRes = await db.query(
      `SELECT c.id, c.user_id, c.account_number, c.card_number, c.card_status, c.card_pin_hash,
              u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [req.user.customer_id]
    );

    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক তথ্য পাওয়া যায়নি।', 'Customer profile not found.') });
    }

    const customer = custRes.rows[0];
    if (!customer.card_number || ['Not Issued', 'Pending Pickup', 'Closed'].includes(customer.card_status)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'পিন সেট করতে আগে ব্রাঞ্চ থেকে ডেলিভারিকৃত একটি ডেবিট কার্ড থাকতে হবে।', 'A delivered debit card is required before setting or recovering a PIN.')
      });
    }
    if (customer.card_status === 'Blocked') {
      return res.status(403).json({
        success: false,
        message: t(req, 'ব্লককৃত কার্ডের পিন সেট বা রিকভার করা যাবে না।', 'Cannot set or recover PIN for a blocked debit card.')
      });
    }

    const requestedMode = String(req.body?.mode || '').trim().toUpperCase();
    const mode = requestedMode === 'RECOVERY'
      ? 'RECOVERY'
      : (customer.card_pin_hash ? 'CHANGE' : 'SET');
    const maskedCard = maskCardNumber(customer.card_number);

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpToken = crypto.randomBytes(16).toString('hex');

    cardPinOTPs.set(otpToken, {
      otp,
      customerId: customer.id,
      userId: customer.user_id,
      email: customer.email,
      maskedCard,
      mode,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    });

    const mailRes = await emailService.sendCardPinOTP(customer.email, customer.full_name, otp, { maskedCard, mode });
    const maskedEmail = maskEmailAddress(customer.email);

    const payload = {
      success: true,
      mode,
      otp_token: otpToken,
      masked_email: maskedEmail,
      email_delivered: Boolean(mailRes?.delivered),
      expires_in_seconds: 600,
      message: mode === 'RECOVERY'
        ? t(req, `📧 পিন রিকভারি OTP আপনার ইমেইল (${maskedEmail})-এ পাঠানো হয়েছে। OTP ও নতুন ৪-ডিজিট পিন দিন।`, `📧 Card PIN recovery OTP sent to ${maskedEmail}. Enter the OTP and your new 4-digit PIN.`)
        : t(req, `📧 ৪-ডিজিটের কার্ড পিন সেট করার OTP আপনার ইমেইল (${maskedEmail})-এ পাঠানো হয়েছে।`, `📧 Card PIN verification OTP sent to ${maskedEmail}.`),
    };
    if (mailRes && mailRes.dev_otp) {
      payload.dev_otp = mailRes.dev_otp;
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
}

/**
 * Step 2: Verify 6-Digit Email OTP and Set / Recover 4-Digit Debit Card PIN
 */
async function confirmMyCardPinWithOTP(req, res, next) {
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    const rawPin = String(req.body?.pin || req.body?.new_pin || '').trim();
    const confirmPin = req.body?.confirm_pin !== undefined ? String(req.body.confirm_pin).trim() : rawPin;
    const otp = String(req.body?.otp || '').trim();
    const otpToken = String(req.body?.otp_token || '').trim();

    if (!/^\d{4}$/.test(rawPin)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ডেবিট কার্ড পিন অবশ্যই ৪ ডিজিটের সংখ্যা হতে হবে (যেমন: 4829)।', 'Debit Card PIN must be exactly 4 digits (e.g. 4829).')
      });
    }
    if (rawPin !== confirmPin) {
      return res.status(400).json({
        success: false,
        message: t(req, 'নতুন পিন এবং কনফার্ম পিন মিলছে না।', 'PIN and Confirm PIN do not match.')
      });
    }
    if (!otpToken || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        code: 'OTP_REQUIRED',
        message: t(req, 'অনুগ্রহ করে প্রথমে ইমেইলে OTP পাঠান এবং প্রাপ্ত ৬-ডিজিটের কোডটি লিখুন।', 'Please request an Email OTP first and enter the 6-digit verification code.')
      });
    }

    const rec = cardPinOTPs.get(otpToken);
    if (!rec || rec.customerId !== req.user.customer_id) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_OTP',
        message: t(req, 'OTP সেশন পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার OTP পাঠান।', 'OTP session not found or expired. Please request a new OTP.')
      });
    }
    if (Date.now() > rec.expiresAt) {
      cardPinOTPs.delete(otpToken);
      return res.status(400).json({
        success: false,
        code: 'OTP_EXPIRED',
        message: t(req, 'OTP কোডের মেয়াদ উত্তীর্ণ হয়েছে। নতুন OTP পাঠান।', 'OTP code expired. Please request a new OTP.')
      });
    }
    if (rec.otp !== otp) {
      rec.attempts = (rec.attempts || 0) + 1;
      const left = 5 - rec.attempts;
      if (rec.attempts >= 5) {
        cardPinOTPs.delete(otpToken);
        return res.status(429).json({
          success: false,
          code: 'OTP_LOCKED',
          message: t(req, 'একাধিকবার ভুল OTP দেওয়ায় কোড বাতিল হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।', 'Too many wrong OTP attempts. Code invalidated; please request a new OTP.')
        });
      }
      return res.status(401).json({
        success: false,
        code: 'INVALID_OTP',
        message: t(req, `ভুল OTP কোড (${left} বার চেষ্টা বাকি)। আপনার ইমেইল চেক করে ৬-ডিজিট কোড লিখুন।`, `Invalid OTP code (${left} attempt(s) remaining).`)
      });
    }

    const custRes = await db.query(
      `SELECT c.id, c.user_id, c.account_number, c.card_number, c.card_status, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [req.user.customer_id]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক তথ্য পাওয়া যায়নি।', 'Customer profile not found.') });
    }
    const customer = custRes.rows[0];
    if (!customer.card_number || ['Not Issued', 'Pending Pickup', 'Closed', 'Blocked'].includes(customer.card_status)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'কার্ডটি সক্রিয় বা ডেলিভারিকৃত অবস্থায় নেই।', 'Card is not eligible for PIN update.')
      });
    }

    cardPinOTPs.delete(otpToken);

    const pinHash = await bcrypt.hash(rawPin, 10);
    await db.query(`UPDATE customers SET card_pin_hash = $1, updated_at = NOW() WHERE id = $2`, [pinHash, customer.id]);

    const masked = maskCardNumber(customer.card_number);
    const isRecovery = rec.mode === 'RECOVERY';
    const auditAction = isRecovery ? 'CUSTOMER_CARD_PIN_RECOVERED' : 'CUSTOMER_CARD_PIN_SET';

    await db.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        isRecovery ? '🔓 কার্ড পিন রিকভারি সফল — কেনাকাটা সচল' : '🔢 নতুন কার্ডের পিন সেট সফল — কেনাকাটা সচল',
        isRecovery
          ? `Email OTP যাচাইয়ের মাধ্যমে আপনার ডেবিট কার্ড (${masked})-এর নতুন ৪-ডিজিট পিন রিকভারি সম্পন্ন হয়েছে। এখন সহজেই কেনাকাটা করতে পারবেন।`
          : `Email OTP যাচাইয়ের মাধ্যমে আপনার ডেবিট কার্ড (${masked})-এর ৪-ডিজিটের পিন সেট করা হয়েছে। এখন E-Commerce বা POS কেনাকাটা করতে পারবেন।`
      ]
    );

    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, 'customers', $3, $4, $5)`,
      [
        req.user.id,
        auditAction,
        String(customer.id),
        JSON.stringify({ card_masked: masked, account_number: customer.account_number, mode: rec.mode }),
        req.ip || '127.0.0.1'
      ]
    );

    try {
      await emailService.sendCardPinChangedNotice(customer.email, customer.full_name, masked, rec.mode);
    } catch (mailErr) {
      console.error('[Card PIN Notice Email Error]:', mailErr.message);
    }

    res.json({
      success: true,
      has_card_pin: true,
      mode: rec.mode,
      message: isRecovery
        ? t(req, '✅ কার্ড পিন সফলভাবে রিকভার ও সেট হয়েছে! এখন নতুন পিন দিয়ে কেনাকাটা করতে পারবেন।', '✅ Card PIN recovered successfully! You can now shop with your new PIN.')
        : t(req, '✅ আপনার নতুন কার্ডের ৪-ডিজিট পিন সফলভাবে সেট হয়েছে! এখন কেনাকাটা করতে পারবেন।', '✅ Your new 4-digit Card PIN is set! You can now make purchases.')
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Customer self-service: Immediately Block Debit Card (e.g. if lost or stolen)
 */
async function blockMyCard(req, res, next) {
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    const custRes = await db.query(
      `SELECT c.id, c.user_id, c.account_number, c.card_number, c.card_status, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [req.user.customer_id]
    );

    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক তথ্য পাওয়া যায়নি।', 'Customer profile not found.') });
    }

    const customer = custRes.rows[0];
    if (!customer.card_number || ['Not Issued', 'Pending Pickup', 'Closed'].includes(customer.card_status)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ব্লক করার মতো কোনো ডেলিভারিকৃত কার্ড পাওয়া যায়নি।', 'No delivered debit card available to block.')
      });
    }
    if (customer.card_status === 'Blocked') {
      return res.status(400).json({ success: false, message: t(req, 'আপনার কার্ডটি ইতিমধ্যেই ব্লক করা হয়েছে।', 'Your debit card is already blocked.') });
    }

    await db.query(
      `UPDATE customers SET card_status = 'Blocked', updated_at = NOW() WHERE id = $1`,
      [customer.id]
    );

    const masked = maskCardNumber(customer.card_number);

    await db.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        '🔒 কার্ড জরুরিভাবে ব্লক করা হয়েছে',
        `আপনার কার্ড (${masked}) তাৎক্ষণিকভাবে ব্লক করা হয়েছে। কার্ডটি খুঁজে পেলে পুনরায় অ্যাক্টিভ করতে সার্ভিস রিকোয়েস্টের মাধ্যমে কমেন্ট করুন, অথবা হারিয়ে গেলে কার্ড রিপ্লেসমেন্ট (৳৩৪৫) এর আবেদন করুন।`
      ]
    );

    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'CUSTOMER_CARD_BLOCKED', 'customers', $2, $3, $4)`,
      [
        req.user.id,
        String(customer.id),
        JSON.stringify({ card_masked: masked, reason: req.body?.reason || 'Customer self-block via portal' }),
        req.ip || '127.0.0.1'
      ]
    );

    try {
      await emailService.sendCardBlockedAlert(
        customer.email,
        customer.full_name,
        masked,
        customer.account_number
      );
    } catch (mailErr) {
      console.error('[Card Blocked Email Error]:', mailErr.message);
    }

    res.json({
      success: true,
      card_status: 'Blocked',
      message: t(
        req,
        '🔒 আপনার কার্ডটি নিরাপদে ব্লক করা হয়েছে! পুনরায় অ্যাক্টিভ করতে সার্ভিস রিকোয়েস্ট থেকে আবেদন করুন।',
        '🔒 Your card has been safely blocked! Submit a Service Request if you need it reactivated.'
      )
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Customer self-service: Pay overdue BDT 690 Yearly Debit Card Maintenance Charge
 */
async function payMyCardAnnualFee(req, res, next) {
  const client = await db.getClient();
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    await client.query('BEGIN');
    const result = await processAnnualCardFeeForCustomer({
      client,
      customerId: req.user.customer_id,
      triggerSource: 'CUSTOMER',
      forceChargeOneCycle: Boolean(req.body?.force),
      ip: req.ip,
    });

    if (result.holdApplied) {
      await client.query('COMMIT');
      return res.status(400).json({
        success: false,
        code: 'INSUFFICIENT_BALANCE',
        hold_applied: true,
        required_fee: CARD_ANNUAL_FEE,
        available_balance: result.availableBalance,
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স! বার্ষিক কার্ড চার্জের জন্য ৳${CARD_ANNUAL_FEE.toFixed(2)} প্রয়োজন (বর্তমান ব্যালেন্স: ৳${Number(result.availableBalance || 0).toFixed(2)})। ৳৬৯০ ডিপোজিট না হওয়া পর্যন্ত কার্ড দিয়ে কেনাকাটা বন্ধ থাকবে।`,
          `Insufficient balance for yearly card fee (BDT ${CARD_ANNUAL_FEE.toFixed(2)} required, available: BDT ${Number(result.availableBalance || 0).toFixed(2)}). Card purchases remain blocked until BDT 690 is deposited.`
        ),
      });
    }

    if (!result.charged) {
      await client.query('ROLLBACK');
      const nextDueStr = result.nextDueAt ? new Date(result.nextDueAt).toLocaleDateString('en-GB') : 'N/A';
      return res.status(400).json({
        success: false,
        message: result.reason === 'NO_ACTIVE_CARD'
          ? t(req, 'গ্রাহকের এখনো কোনো ইস্যুকৃত ডেবিট কার্ড নেই।', 'No active issued debit card found.')
          : t(
              req,
              `এই মুহূর্তে কোনো বকেয়া বার্ষিক কার্ড চার্জ (৳৬৯০) নেই। পরবর্তী নির্ধারিত তারিখ: ${nextDueStr}।`,
              `No yearly card charge (BDT 690) is currently due. Next scheduled anniversary: ${nextDueStr}.`
            ),
      });
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      cycles_charged: result.cyclesCharged,
      total_deducted: result.totalDeducted,
      balance: result.newBalance,
      years_paid: result.yearsPaid,
      message: t(
        req,
        `✅ বাৎসরিক কার্ড চার্জ ৳${result.totalDeducted.toFixed(2)} (${result.cyclesCharged} বছর) সফলভাবে পরিশোধ হয়েছে ও কার্ড কেনাকাটা চালু হয়েছে!`,
        `✅ Yearly Debit Card maintenance fee BDT ${result.totalDeducted.toFixed(2)} (${result.cyclesCharged} year(s)) paid and card shopping enabled!`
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
 * Customer Debit Card Purchase / POS / Online Payment
 * Strictly blocks all card shopping/purchases while yearly charge BDT 690 is due/unpaid (card_annual_fee_hold),
 * even though other banking operations remain active.
 */
async function purchaseWithMyCard(req, res, next) {
  const client = await db.getClient();
  try {
    if (!req.user.customer_id) {
      return res.status(403).json({ success: false, message: t(req, 'গ্রাহক অ্যাকাউন্ট আবশ্যক।', 'Customer account required.') });
    }

    const amountNum = Number(req.body?.amount);
    const merchant = String(req.body?.merchant || 'POS / Online Shopping').trim().slice(0, 120);

    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 5000000) {
      return res.status(400).json({
        success: false,
        message: t(req, 'কেনাকাটার পরিমাণ অবশ্যই ১ থেকে ৫০,০০,০০০ টাকার মধ্যে হতে হবে।', 'Purchase amount must be between BDT 1 and BDT 5,000,000.'),
      });
    }

    await client.query('BEGIN');

    // First auto-check/settle if 1-year fee elapsed or hold already active
    const feeRes = await processAnnualCardFeeForCustomer({
      client,
      customerId: req.user.customer_id,
      triggerSource: 'AUTO',
      ip: req.ip,
    });

    const custRes = await client.query(
      `SELECT c.id, c.user_id, c.account_number, c.balance, c.account_operational_status,
              c.card_number, c.card_status, c.card_expiry_date, c.card_annual_fee_hold,
              c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid,
              c.card_renewal_count, c.created_at, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1 FOR UPDATE`,
      [req.user.customer_id]
    );
    const customer = custRes.rows[0];
    if (!customer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: t(req, 'গ্রাহক তথ্য পাওয়া যায়নি।', 'Customer profile not found.') });
    }

    if (['Closed', 'Suspended'].includes(customer.account_operational_status)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: t(req, 'অ্যাকাউন্ট বন্ধ বা স্থগিত থাকায় কার্ড ব্যবহার করা যাবে না।', 'Account is closed or suspended.'),
      });
    }

    if (!customer.card_number || customer.card_status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_NOT_ACTIVE',
        message: t(
          req,
          `কার্ড দিয়ে কেনাকাটা করতে কার্ড অবশ্যই Active থাকতে হবে (বর্তমান অবস্থা: ${customer.card_status || 'Not Issued'})।`,
          `Debit Card must be Active to make purchases (current status: ${customer.card_status || 'Not Issued'}).`
        ),
      });
    }

    const lc = computeCardLifecycleInfo(customer);
    if (lc.is_renewal_due) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_EXPIRED_RENEWAL_REQUIRED',
        message: t(
          req,
          'আপনার ডেবিট কার্ডের ৫ বছরের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে কার্ড রিনিউয়াল (Renewal) আবেদন করুন।',
          'Your Debit Card has reached its 5-year expiry. Please submit a Card Renewal request.'
        ),
      });
    }

    if (feeRes.holdApplied || lc.annual_fee_hold || lc.is_annual_fee_due) {
      // Persist card_annual_fee_hold = TRUE so user's account shows Shopping Hold cleanly
      await client.query('COMMIT');
      return res.status(403).json({
        success: false,
        code: 'CARD_ANNUAL_FEE_HOLD',
        required_fee: CARD_ANNUAL_FEE,
        available_balance: parseFloat(customer.balance || 0),
        message: t(
          req,
          `🚫 বার্ষিক কার্ড চার্জ ৳৬৯০.০০ বকেয়া রয়েছে! অ্যাকাউন্টের বাকি সব সেবা ঠিক আছে, তবে অ্যাকাউন্টে ৳৬৯০ জমা না দেওয়া পর্যন্ত এই কার্ড দিয়ে কোনো কেনাকাটা/পেমেন্ট করা যাবে না।`,
          `🚫 Yearly card maintenance fee of BDT 690.00 is unpaid! Other account services stay normal, but card purchases are blocked until BDT 690 is deposited.`
        ),
      });
    }

    const availBal = parseFloat(customer.balance || 0);
    if (availBal < amountNum) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INSUFFICIENT_BALANCE',
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স! ৳${amountNum.toFixed(2)} কেনাকাটার জন্য অ্যাকাউন্টে পর্যাপ্ত টাকা নেই (বর্তমান ব্যালেন্স: ৳${availBal.toFixed(2)})।`,
          `Insufficient balance for BDT ${amountNum.toFixed(2)} card purchase (available: BDT ${availBal.toFixed(2)}).`
        ),
      });
    }

    const updBal = await client.query(
      `UPDATE customers SET balance = balance - $1, updated_at = NOW() WHERE id = $2 RETURNING balance`,
      [amountNum, customer.id]
    );
    const newBal = parseFloat(updBal.rows[0].balance);
    const txnNum = `TXN-POS-${Date.now()}-${customer.id}`;
    const masked = maskCardNumber(customer.card_number);

    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Card_Purchase', $4, $5, $6, $7, $8)`,
      [
        txnNum,
        customer.id,
        customer.account_number,
        amountNum,
        masked,
        merchant,
        `Debit Card Purchase (${masked}) - ${merchant}`,
        newBal,
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        '🛒 ডেবিট কার্ড কেনাকাটা সম্পন্ন',
        `${merchant}-এ আপনার কার্ড (${masked}) দিয়ে ৳${amountNum.toFixed(2)} পেমেন্ট সম্পন্ন হয়েছে। বর্তমান ব্যালেন্স: ৳${newBal.toFixed(2)}।`
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'CUSTOMER_CARD_PURCHASE', 'customers', $2, $3, $4)`,
      [
        req.user.id,
        String(customer.id),
        JSON.stringify({ transaction_number: txnNum, merchant, amount: amountNum, card_masked: masked, balance_after: newBal }),
        req.ip || '127.0.0.1',
      ]
    );

    await client.query('COMMIT');

    const orderId = `POS-${Date.now().toString().slice(-6)}`;
    let mailRes = null;
    try {
      mailRes = await emailService.sendEcommerceReceiptEmail(customer.email, customer.full_name, {
        orderId,
        transactionNumber: txnNum,
        storeName: merchant,
        items: [{ name: merchant, qty: 1, price: amountNum }],
        totalAmount: amountNum,
        remainingBalance: newBal,
        maskedCard: masked,
        verificationMethod: 'PORTAL_POS',
        purchasedAt: new Date(),
      });
    } catch (mailErr) {
      console.error('[Card Purchase Receipt Email Error]:', mailErr.message);
    }

    res.json({
      success: true,
      transaction_number: txnNum,
      merchant,
      amount: amountNum,
      balance: newBal,
      email_sent: Boolean(mailRes?.delivered),
      message: t(
        req,
        `✅ ${merchant}-এ ডেবিট কার্ড দিয়ে ৳${amountNum.toFixed(2)} কেনাকাটা সফল হয়েছে! বর্তমান ব্যালেন্স: ৳${newBal.toFixed(2)}`,
        `✅ Card purchase of BDT ${amountNum.toFixed(2)} at ${merchant} succeeded! Balance: BDT ${newBal.toFixed(2)}`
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
 * Logout
 */
async function logout(req, res) {
  res.json({
    success: true,
    message: t(req, 'সফলভাবে লগআউট সম্পন্ন হয়েছে।', 'Logged out successfully.'),
  });
}

module.exports = {
  register,
  login,
  verifyAdminOTP,
  changePassword,
  forgotPassword,
  resetPassword,
  getMe,
  updateProfile,
  activateMyCard,
  requestMyCardPinOTP,
  confirmMyCardPinWithOTP,
  setMyCardPin: confirmMyCardPinWithOTP,
  blockMyCard,
  payMyCardAnnualFee,
  purchaseWithMyCard,
  logout,
};

