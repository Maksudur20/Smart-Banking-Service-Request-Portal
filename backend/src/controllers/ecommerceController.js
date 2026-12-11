const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../config/database');
const emailService = require('../services/emailService');
const {
  CARD_ANNUAL_FEE,
  maskCardNumber,
  computeCardLifecycleInfo,
  processAnnualCardFeeForCustomer,
} = require('../utils/cardChequeHelper');
const { t } = require('../utils/i18n');

// In-memory 3D Secure Email OTP store: otpToken -> { otp, customerId, userId, email, amount, itemsDigest, expiresAt, attempts }
const ecommercePaymentOTPs = new Map();
// In-memory Card PIN Set / Recovery OTP store for E-Commerce Checkout: otpToken -> { otp, customerId, userId, email, maskedCard, mode, expiresAt, attempts }
const ecommercePinOTPs = new Map();

const DEMO_PRODUCTS = [
  {
    id: 'prod-watch',
    name_bn: 'স্মার্টওয়াচ প্রো AMOLED',
    name_en: 'SmartWatch Pro AMOLED',
    category_bn: 'ইলেকট্রনিক্স',
    category_en: 'Electronics',
    desc_bn: 'হেলথ ট্র্যাকিং, কল অ্যালার্ট ও ৭ দিন ব্যাটারি লাইফ',
    desc_en: 'Heart-rate monitor, call alerts & 7-day battery backup',
    price: 3250,
    icon: '⌚',
    badge_bn: 'জনপ্রিয়',
    badge_en: 'Best Seller',
  },
  {
    id: 'prod-buds',
    name_bn: 'ওয়্যারলেস এয়ারবাডস ANC',
    name_en: 'Wireless Earbuds ANC',
    category_bn: 'অডিও গ্যাজেট',
    category_en: 'Audio',
    desc_bn: 'অ্যাক্টিভ নয়েজ ক্যান্সেলেশন ও ফাস্ট চার্জিং কেস',
    desc_en: 'Active noise cancellation with USB-C fast charging case',
    price: 1850,
    icon: '🎧',
    badge_bn: 'টপ রেটেড',
    badge_en: 'Top Rated',
  },
  {
    id: 'prod-coffee',
    name_bn: 'প্রিমিয়াম কফি বীন ও ফ্রেঞ্চ প্রেস',
    name_en: 'Artisan Coffee & French Press Kit',
    category_bn: 'লাইফস্টাইল',
    category_en: 'Lifestyle',
    desc_bn: '২৫০ গ্রাম রোস্টেড বীন ও গ্লাস ফ্রেঞ্চ প্রেস',
    desc_en: '250g roasted Arabica beans with stainless French press',
    price: 1200,
    icon: '☕',
    badge_bn: 'কম্বো',
    badge_en: 'Combo',
  },
  {
    id: 'prod-bag',
    name_bn: 'ওয়াটারপ্রুফ ল্যাপটপ ব্যাকপ্যাক',
    name_en: 'Waterproof Laptop Backpack',
    category_bn: 'ব্যাগ ও ফ্যাশন',
    category_en: 'Bags & Travel',
    desc_bn: '১৫.৬ ইঞ্চি ল্যাপটপ স্লট ও USB চার্জিং পোর্ট',
    desc_en: 'Fits 15.6" laptop with anti-theft pocket & USB port',
    price: 1450,
    icon: '🎒',
    badge_bn: 'নতুন',
    badge_en: 'New',
  },
  {
    id: 'prod-powerbank',
    name_bn: '২০,০০০mAh ফাস্ট পাওয়ারব্যাংক',
    name_en: '20,000mAh PD Power Bank',
    category_bn: 'মোবাইল এক্সেসরিজ',
    category_en: 'Accessories',
    desc_bn: '২২.৫ ওয়াট ফাস্ট চার্জ ও ডিজিটাল ডিসপ্লে',
    desc_en: '22.5W fast charging dual-output with LED percentage display',
    price: 1650,
    icon: '🔋',
    badge_bn: 'অফার',
    badge_en: 'Value Pick',
  },
  {
    id: 'prod-book',
    name_bn: 'ফিনটেক ও ডিজিটাল ব্যাংকিং হ্যান্ডবুক',
    name_en: 'Modern FinTech & Banking Handbook',
    category_bn: 'বই ও শিক্ষা',
    category_en: 'Books',
    desc_bn: 'হার্ডকভার সংস্করণ — পেমেন্ট সিস্টেম ও সিকিউরিটি গাইড',
    desc_en: 'Hardcover edition on digital payments & banking architecture',
    price: 480,
    icon: '📘',
    badge_bn: 'সাশ্রয়ী',
    badge_en: 'Budget Pick',
  },
  {
    id: 'prod-sneakers',
    name_bn: 'রানিং স্পোর্টস স্নিকার্স',
    name_en: 'UltraLight Running Sneakers',
    category_bn: 'ফুটওয়্যার',
    category_en: 'Footwear',
    desc_bn: 'আরামদায়ক কুশন সোল ও ব্রিদেবল মেস',
    desc_en: 'Breathable mesh upper with soft cushioning sole',
    price: 2400,
    icon: '👟',
    badge_bn: 'ট্রেন্ডিং',
    badge_en: 'Trending',
  },
  {
    id: 'prod-keyboard',
    name_bn: 'মেকানিক্যাল RGB কীবোর্ড',
    name_en: 'Compact Mechanical RGB Keyboard',
    category_bn: 'কম্পিউটিং',
    category_en: 'Computing',
    desc_bn: 'ব্লুটুথ + তারযুক্ত ডুয়াল মোড, বাংলা ও ইংরেজি কী',
    desc_en: 'Wired + Bluetooth dual mode with tactile switches',
    price: 3900,
    icon: '⌨️',
    badge_bn: 'প্রো চয়েস',
    badge_en: 'Pro Choice',
  },
];

const PRODUCT_MAP = new Map(DEMO_PRODUCTS.map((p) => [p.id, p]));

function maskEmailAddress(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 1) return s;
  const local = s.slice(0, at);
  const domain = s.slice(at);
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(2, local.length - 2))}${domain}`;
}

function parseCardExpiryMatches(expiryInput, dbExpiryDate) {
  if (!dbExpiryDate || !expiryInput) return false;
  const raw = String(expiryInput).trim();
  const match = raw.match(/^(\d{1,2})\s*[\/\-]\s*(\d{2,4})$/);
  if (!match) return false;
  const inMonth = parseInt(match[1], 10);
  let inYear = parseInt(match[2], 10);
  if (inMonth < 1 || inMonth > 12) return false;
  if (match[2].length === 2) inYear += 2000;

  const d = new Date(dbExpiryDate);
  if (Number.isNaN(d.getTime())) return false;
  const dbMonth = d.getUTCMonth() + 1;
  const dbYear = d.getUTCFullYear();
  return inMonth === dbMonth && inYear === dbYear;
}

function resolveCartItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return null;
  }
  const resolved = [];
  let total = 0;
  for (const row of rawItems) {
    const qty = parseInt(row?.qty ?? row?.quantity ?? 1, 10);
    if (!Number.isFinite(qty) || qty < 1 || qty > 50) return null;

    const pid = row?.product_id || row?.id;
    const catalogItem = pid ? PRODUCT_MAP.get(String(pid)) : null;
    if (catalogItem) {
      resolved.push({
        product_id: catalogItem.id,
        name: catalogItem.name_en,
        name_bn: catalogItem.name_bn,
        qty,
        price: catalogItem.price,
      });
      total += catalogItem.price * qty;
    } else if (row?.name && Number(row?.price) > 0) {
      const unitPrice = Number(Number(row.price).toFixed(2));
      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 1000000) return null;
      resolved.push({
        product_id: String(pid || 'custom'),
        name: String(row.name).trim().slice(0, 100),
        name_bn: String(row.name).trim().slice(0, 100),
        qty,
        price: unitPrice,
      });
      total += unitPrice * qty;
    } else {
      return null;
    }
  }
  total = Number(total.toFixed(2));
  if (total <= 0) return null;
  const summary = resolved.map((r) => `${r.name} x${r.qty}`).join(', ');
  return { items: resolved, totalAmount: total, summary };
}

function getProducts(req, res) {
  res.json({
    success: true,
    store_name: 'SmartMart Online Store',
    currency: 'BDT',
    products: DEMO_PRODUCTS,
  });
}

/**
 * Step 1 (OTP Option): Validate Card + CVC + Expiry + Hold/Balance, then email 6-digit OTP to cardholder
 */
async function requestPaymentOTP(req, res, next) {
  const client = await db.getClient();
  try {
    const cleanCardDigits = String(req.body?.card_number || '').replace(/\D/g, '');
    const expiryMmYy = String(req.body?.expiry_mm_yy || req.body?.expiry || '').trim();
    const cvc = String(req.body?.cvc || '').trim();
    const storeName = String(req.body?.store_name || 'SmartMart Online Store').trim().slice(0, 100);
    const cart = resolveCartItems(req.body?.items);

    if (cleanCardDigits.length !== 16) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(req, 'অনুগ্রহ করে সঠিক ১৬-ডিজিটের ডেবিট কার্ড নম্বর লিখুন।', 'Please enter a valid 16-digit Debit Card number.'),
      });
    }
    if (!/^\d{3}$/.test(cvc)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CVC',
        message: t(req, 'সঠিক ৩-ডিজিটের CVC নম্বর লিখুন।', 'Please enter a valid 3-digit security CVC.'),
      });
    }
    if (!cart) {
      return res.status(400).json({
        success: false,
        message: t(req, 'কার্টে অন্তত ১টি বৈধ পণ্য যোগ করুন।', 'Your shopping cart must contain at least one valid item.'),
      });
    }

    await client.query('BEGIN');
    const custRes = await client.query(
      `SELECT c.*, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE REPLACE(COALESCE(c.card_number, ''), ' ', '') = $1
       FOR UPDATE`,
      [cleanCardDigits]
    );

    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(
          req,
          'কার্ড নম্বরটি সঠিক নয় অথবা কার্ডটি বাতিল/রিপ্লেস হয়ে গেছে। ড্যাশবোর্ড থেকে নতুন কার্ড নম্বর দেখে লিখুন।',
          'Card number not found or deactivated/replaced. Please check your active Card Number in Dashboard.'
        ),
      });
    }

    const customer = custRes.rows[0];
    if (['Closed', 'Suspended'].includes(customer.account_operational_status)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: t(req, 'অ্যাকাউন্টটি বন্ধ বা স্থগিত থাকায় কার্ড ব্যবহার করা যাবে না।', 'This bank account is closed or suspended.'),
      });
    }
    if (customer.card_status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_NOT_ACTIVE',
        message: t(
          req,
          `কার্ড দিয়ে পেমেন্ট করতে কার্ড অবশ্যই Active থাকতে হবে (বর্তমান অবস্থা: ${customer.card_status})।`,
          `Debit Card must be Active to pay (current status: ${customer.card_status}).`
        ),
      });
    }
    if (String(customer.card_cvc || '') !== cvc) {
      await client.query('ROLLBACK');
      return res.status(401).json({
        success: false,
        code: 'INVALID_CVC',
        message: t(req, '৩-ডিজিটের নিরাপত্তা CVC কোডটি মেলেনি।', 'Incorrect 3-digit security CVC.'),
      });
    }
    if (!parseCardExpiryMatches(expiryMmYy, customer.card_expiry_date)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INVALID_EXPIRY',
        message: t(req, 'কার্ডের মেয়াদ (MM/YY) সঠিক নয়।', 'Card expiry date (MM/YY) does not match.'),
      });
    }

    const feeRes = await processAnnualCardFeeForCustomer({
      client,
      customerId: customer.id,
      triggerSource: 'AUTO',
      ip: req.ip,
    });
    const refreshed = (await client.query('SELECT * FROM customers WHERE id = $1', [customer.id])).rows[0] || customer;
    const lc = computeCardLifecycleInfo(refreshed);

    if (lc.is_renewal_due) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_EXPIRED_RENEWAL_REQUIRED',
        message: t(
          req,
          'আপনার কার্ডের ৫ বছর মেয়াদ শেষ হয়েছে। অনুগ্রহ করে কার্ড রিনিউয়াল আবেদন করুন।',
          'This card has expired after 5 years. Please apply for Card Renewal.'
        ),
      });
    }
    if (feeRes.holdApplied || lc.annual_fee_hold || lc.is_annual_fee_due) {
      await client.query('COMMIT');
      return res.status(403).json({
        success: false,
        code: 'CARD_ANNUAL_FEE_HOLD',
        message: t(
          req,
          '🚫 বার্ষিক কার্ড চার্জ ৳৬৯০.০০ বকেয়া রয়েছে! অ্যাকাউন্টের বাকি সব সেবা ঠিক আছে, তবে ডিপোজিট করে ৳৬৯০ পরিশোধ না হওয়া পর্যন্ত কার্ড দিয়ে কেনাকাটা করা যাবে না।',
          '🚫 Yearly card charge of BDT 690.00 is unpaid! Card purchases remain blocked until BDT 690 is deposited.'
        ),
      });
    }

    const availBal = parseFloat(refreshed.balance || 0);
    if (availBal < cart.totalAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INSUFFICIENT_BALANCE',
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স! মোট ৳${cart.totalAmount.toFixed(2)} পেমেন্টের জন্য অ্যাকাউন্টে পর্যাপ্ত টাকা নেই (ব্যালেন্স: ৳${availBal.toFixed(2)})।`,
          `Insufficient main account balance for BDT ${cart.totalAmount.toFixed(2)} (available: BDT ${availBal.toFixed(2)}).`
        ),
      });
    }

    await client.query('COMMIT');

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpToken = crypto.randomBytes(16).toString('hex');
    const maskedCard = maskCardNumber(customer.card_number);

    ecommercePaymentOTPs.set(otpToken, {
      otp,
      customerId: customer.id,
      userId: customer.user_id,
      email: customer.email,
      amount: cart.totalAmount,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    });

    const mailRes = await emailService.sendEcommercePaymentOTP(
      customer.email,
      customer.full_name,
      otp,
      {
        amount: cart.totalAmount,
        maskedCard,
        itemsSummary: cart.summary,
        storeName,
      }
    );

    const payload = {
      success: true,
      otp_token: otpToken,
      masked_email: maskEmailAddress(customer.email),
      expires_in_seconds: 600,
      email_delivered: Boolean(mailRes?.delivered),
      message: t(
        req,
        `📧 ৬-ডিজিটের পেমেন্ট OTP আপনার নিবন্ধিত ইমেইল (${maskEmailAddress(customer.email)})-এ পাঠানো হয়েছে।`,
        `📧 A 6-digit payment OTP has been sent to ${maskEmailAddress(customer.email)}.`
      ),
    };
    if (mailRes && mailRes.dev_otp) {
      payload.dev_otp = mailRes.dev_otp;
    }

    res.json(payload);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

/**
 * Step 2: Authorize & Complete E-Commerce Card Checkout via Card PIN OR Email OTP.
 * Deducts main account balance atomically and emails a "Thanks for Shopping!" itemized receipt.
 */
async function checkoutWithCard(req, res, next) {
  const client = await db.getClient();
  try {
    const cleanCardDigits = String(req.body?.card_number || '').replace(/\D/g, '');
    const expiryMmYy = String(req.body?.expiry_mm_yy || req.body?.expiry || '').trim();
    const cvc = String(req.body?.cvc || '').trim();
    const method = String(req.body?.verification_method || '').trim().toUpperCase();
    const cardPin = String(req.body?.card_pin || '').trim();
    const otp = String(req.body?.otp || '').trim();
    const otpToken = String(req.body?.otp_token || '').trim();
    const storeName = String(req.body?.store_name || 'SmartMart Online Store').trim().slice(0, 100);
    const shippingAddress = String(req.body?.shipping_address || '').trim().slice(0, 250);
    const cart = resolveCartItems(req.body?.items);

    if (!['PIN', 'OTP'].includes(method)) {
      return res.status(400).json({
        success: false,
        message: t(req, 'ভেরিফিকেশন মাধ্যম হিসেবে Card PIN অথবা Email OTP নির্বাচন করুন।', 'Select either Card PIN or Email OTP as payment verification method.'),
      });
    }
    if (cleanCardDigits.length !== 16 || !/^\d{3}$/.test(cvc)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(req, 'সঠিক ১৬-ডিজিট কার্ড নম্বর ও ৩-ডিজিট CVC দিন।', 'Valid 16-digit card number and 3-digit CVC are required.'),
      });
    }
    if (!cart) {
      return res.status(400).json({
        success: false,
        message: t(req, 'শপিং কার্টে কোনো বৈধ পণ্য নেই।', 'Shopping cart is empty or contains invalid items.'),
      });
    }

    await client.query('BEGIN');
    const custRes = await client.query(
      `SELECT c.*, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE REPLACE(COALESCE(c.card_number, ''), ' ', '') = $1
       FOR UPDATE`,
      [cleanCardDigits]
    );

    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(
          req,
          'কার্ড নম্বর পাওয়া যায়নি বা কার্ডটি বাতিল হয়েছে। হারালে বা রিনিউ করলে ড্যাশবোর্ড থেকে নতুন কার্ড নম্বর দেখে ব্যবহার করুন।',
          'Card number not found or deactivated. After re-issue/renewal, use your new Card Number from Dashboard.'
        ),
      });
    }

    const customer = custRes.rows[0];
    if (['Closed', 'Suspended'].includes(customer.account_operational_status)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: t(req, 'অ্যাকাউন্ট বন্ধ বা স্থগিত থাকায় পেমেন্ট করা যাবে না।', 'Account is closed or suspended.'),
      });
    }
    if (customer.card_status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_NOT_ACTIVE',
        message: t(
          req,
          `কার্ড দিয়ে কেনাকাটা করতে কার্ড Active থাকা আবশ্যক (বর্তমান অবস্থা: ${customer.card_status})।`,
          `Debit Card must be Active (current status: ${customer.card_status}).`
        ),
      });
    }
    if (String(customer.card_cvc || '') !== cvc) {
      await client.query('ROLLBACK');
      return res.status(401).json({
        success: false,
        code: 'INVALID_CVC',
        message: t(req, '৩-ডিজিটের CVC নম্বর সঠিক নয় (কার্ড পরিবর্তন হলে নতুন CVC দিন)।', 'Incorrect 3-digit CVC.'),
      });
    }
    if (!parseCardExpiryMatches(expiryMmYy, customer.card_expiry_date)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INVALID_EXPIRY',
        message: t(req, 'কার্ডের মেয়াদ (MM/YY) মেলেনি।', 'Card expiry (MM/YY) does not match.'),
      });
    }

    // Verify PIN or Email OTP
    if (method === 'PIN') {
      if (!customer.card_pin_hash) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'PIN_NOT_SET',
          message: t(
            req,
            'এই কার্ডে এখনো ৪-ডিজিটের PIN সেট করা হয়নি। Customer Dashboard থেকে PIN সেট করুন অথবা Email OTP দিয়ে পেমেন্ট করুন।',
            'No 4-digit Card PIN is set yet. Set a Card PIN in your Dashboard or pay using Email OTP.'
          ),
        });
      }
      if (!/^\d{4}$/.test(cardPin)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'INVALID_PIN',
          message: t(req, 'সঠিক ৪-ডিজিটের কার্ড পিন দিন।', 'Please enter a valid 4-digit Card PIN.'),
        });
      }
      const pinOk = await bcrypt.compare(cardPin, customer.card_pin_hash);
      if (!pinOk) {
        await client.query('ROLLBACK');
        return res.status(401).json({
          success: false,
          code: 'INVALID_PIN',
          message: t(req, 'ভুল কার্ড পিন! অনুগ্রহ করে সঠিক ৪-ডিজিট PIN দিন।', 'Incorrect Debit Card PIN.'),
        });
      }
    } else {
      const otpRec = ecommercePaymentOTPs.get(otpToken);
      if (!otpRec || otpRec.customerId !== customer.id) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP',
          message: t(req, 'OTP সেশন পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় OTP পাঠান।', 'OTP session not found or expired. Please request a new OTP.'),
        });
      }
      if (Date.now() > otpRec.expiresAt) {
        ecommercePaymentOTPs.delete(otpToken);
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          message: t(req, 'OTP কোডের মেয়াদ শেষ হয়ে গেছে। নতুন OTP নিন।', 'OTP code expired. Please request a new OTP.'),
        });
      }
      if (Math.abs(otpRec.amount - cart.totalAmount) > 0.01) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          code: 'OTP_AMOUNT_MISMATCH',
          message: t(req, 'কার্টের টাকার পরিমাণ পরিবর্তিত হয়েছে। অনুগ্রহ করে নতুন করে OTP নিন।', 'Cart total changed since OTP was issued. Please request a new OTP.'),
        });
      }
      if (otpRec.otp !== otp) {
        otpRec.attempts += 1;
        const left = 5 - otpRec.attempts;
        if (otpRec.attempts >= 5) {
          ecommercePaymentOTPs.delete(otpToken);
          await client.query('ROLLBACK');
          return res.status(429).json({
            success: false,
            code: 'OTP_LOCKED',
            message: t(req, 'একাধিকবার ভুল OTP দেওয়ায় কোড বাতিল হয়েছে। নতুন OTP পাঠান।', 'Too many failed OTP attempts. Please request a new OTP.'),
          });
        }
        await client.query('ROLLBACK');
        return res.status(401).json({
          success: false,
          code: 'INVALID_OTP',
          message: t(req, `ভুল OTP কোড (${left} বার চেষ্টা বাকি)।`, `Invalid OTP code (${left} attempt(s) left).`),
        });
      }
      ecommercePaymentOTPs.delete(otpToken);
    }

    // Annual fee hold & expiry validation
    const feeRes = await processAnnualCardFeeForCustomer({
      client,
      customerId: customer.id,
      triggerSource: 'AUTO',
      ip: req.ip,
    });
    const freshCust = (await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [customer.id])).rows[0] || customer;
    const lc = computeCardLifecycleInfo(freshCust);

    if (lc.is_renewal_due) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        code: 'CARD_EXPIRED_RENEWAL_REQUIRED',
        message: t(
          req,
          'আপনার ডেবিট কার্ডের ৫ বছরের মেয়াদ উত্তীর্ণ হয়েছে। অনুগ্রহ করে কার্ড রিনিউয়াল আবেদন করুন।',
          'Your Debit Card has reached its 5-year expiry. Please submit a Card Renewal request.'
        ),
      });
    }
    if (feeRes.holdApplied || lc.annual_fee_hold || lc.is_annual_fee_due) {
      await client.query('COMMIT');
      return res.status(403).json({
        success: false,
        code: 'CARD_ANNUAL_FEE_HOLD',
        message: t(
          req,
          '🚫 বার্ষিক কার্ড চার্জ ৳৬৯০.০০ বকেয়া থাকায় কার্ড দিয়ে কেনাকাটা বন্ধ রয়েছে। অ্যাকাউন্টে ৳৬৯০ জমা হলেই পুনরায় শপিং চালু হবে।',
          '🚫 Card purchases are on HOLD due to unpaid yearly charge (BDT 690.00). Deposit BDT 690 to unlock card shopping.'
        ),
      });
    }

    const availBal = parseFloat(freshCust.balance || 0);
    if (availBal < cart.totalAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        code: 'INSUFFICIENT_BALANCE',
        message: t(
          req,
          `অপর্যাপ্ত ব্যালেন্স! মোট ৳${cart.totalAmount.toFixed(2)} পেমেন্টের জন্য আপনার অ্যাকাউন্টে পর্যাপ্ত টাকা নেই (ব্যালেন্স: ৳${availBal.toFixed(2)})।`,
          `Insufficient main account balance (required: BDT ${cart.totalAmount.toFixed(2)}, available: BDT ${availBal.toFixed(2)}).`
        ),
      });
    }

    // Deduct main balance atomically
    const updBal = await client.query(
      `UPDATE customers SET balance = balance - $1, updated_at = NOW() WHERE id = $2 RETURNING balance`,
      [cart.totalAmount, freshCust.id]
    );
    const newBalance = parseFloat(updBal.rows[0].balance);
    const maskedCard = maskCardNumber(freshCust.card_number);
    const orderId = `ORD-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
    const txnNum = `TXN-ECOM-${Date.now()}-${freshCust.id}`;
    const purchasedAt = new Date();

    await client.query(
      `INSERT INTO real_transactions (
         transaction_number, customer_id, account_number, type, amount,
         counterparty_account, counterparty_name, reference, balance_after
       )
       VALUES ($1, $2, $3, 'Card_Purchase', $4, $5, $6, $7, $8)`,
      [
        txnNum,
        freshCust.id,
        freshCust.account_number,
        cart.totalAmount,
        maskedCard,
        storeName,
        `E-Commerce (${orderId}): ${cart.summary} [${method}]`,
        newBalance,
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        freshCust.user_id,
        `🛍️ ${storeName} কেনাকাটা সফল (৳${cart.totalAmount.toFixed(2)})`,
        `আপনার ডেবিট কার্ড (${maskedCard}) দিয়ে ${storeName}-এ "${cart.summary}" কেনাকাটা সম্পন্ন হয়েছে। মূল ব্যালেন্স থেকে ৳${cart.totalAmount.toFixed(2)} কর্তন করা হয়েছে। বর্তমান ব্যালেন্স: ৳${newBalance.toFixed(2)}।`
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, 'ECOMMERCE_CARD_PURCHASE', 'customers', $2, $3, $4)`,
      [
        freshCust.user_id,
        String(freshCust.id),
        JSON.stringify({
          order_id: orderId,
          transaction_number: txnNum,
          store_name: storeName,
          verification_method: method,
          items: cart.items,
          total_amount: cart.totalAmount,
          balance_after: newBalance,
          shipping_address: shippingAddress || null,
        }),
        req.ip || '127.0.0.1',
      ]
    );

    await client.query('COMMIT');

    let mailRes = null;
    try {
      mailRes = await emailService.sendEcommerceReceiptEmail(customer.email, customer.full_name, {
        orderId,
        transactionNumber: txnNum,
        storeName,
        items: cart.items,
        totalAmount: cart.totalAmount,
        remainingBalance: newBalance,
        maskedCard,
        verificationMethod: method,
        purchasedAt,
      });
    } catch (mailErr) {
      console.error('[E-Commerce Receipt Email Error]:', mailErr.message);
    }

    res.json({
      success: true,
      order_id: orderId,
      transaction_number: txnNum,
      store_name: storeName,
      verification_method: method,
      card_masked: maskedCard,
      items: cart.items,
      total_amount: cart.totalAmount,
      remaining_balance: newBalance,
      purchased_at: purchasedAt.toISOString(),
      email_sent: Boolean(mailRes?.delivered),
      recipient_email_masked: maskEmailAddress(customer.email),
      message: t(
        req,
        `🎉 ধন্যবাদ! আপনার ৳${cart.totalAmount.toFixed(2)} পেমেন্ট সম্পন্ন হয়েছে ও বিস্তারিত রিসিট ইমেইলে (${maskEmailAddress(customer.email)}) পাঠানো হয়েছে। অবশিষ্ট ব্যালেন্স: ৳${newBalance.toFixed(2)}`,
        `🎉 Thanks for shopping! Paid BDT ${cart.totalAmount.toFixed(2)}. Itemized receipt emailed to ${maskEmailAddress(customer.email)}. Remaining balance: BDT ${newBalance.toFixed(2)}.`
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
 * Self-Service Card PIN Set / Forgotten PIN Recovery via Card Credentials + Registered Email OTP
 */
async function requestEcommerceCardPinOTP(req, res, next) {
  try {
    const cleanCardDigits = String(req.body?.card_number || '').replace(/\D/g, '');
    const expiryMmYy = String(req.body?.expiry_mm_yy || req.body?.expiry || '').trim();
    const cvc = String(req.body?.cvc || '').trim();

    if (cleanCardDigits.length !== 16 || !/^\d{3}$/.test(cvc)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(req, 'সঠিক ১৬-ডিজিট কার্ড নম্বর ও ৩-ডিজিট CVC দিন।', 'Valid 16-digit card number and 3-digit CVC are required.'),
      });
    }

    const custRes = await db.query(
      `SELECT c.*, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE REPLACE(COALESCE(c.card_number, ''), ' ', '') = $1`,
      [cleanCardDigits]
    );
    if (custRes.rows.length === 0) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CARD',
        message: t(req, 'কার্ড নম্বরটি পাওয়া যায়নি বা বাতিল হয়েছে।', 'Card number not found or deactivated.'),
      });
    }

    const customer = custRes.rows[0];
    if (['Closed', 'Suspended'].includes(customer.account_operational_status) || customer.card_status !== 'Active') {
      return res.status(403).json({
        success: false,
        code: 'CARD_NOT_ACTIVE',
        message: t(
          req,
          `পিন সেট বা রিকভার করতে কার্ড অবশ্যই Active থাকতে হবে (বর্তমান অবস্থা: ${customer.card_status})।`,
          `Card must be Active to set or recover PIN (current status: ${customer.card_status}).`
        ),
      });
    }
    if (String(customer.card_cvc || '') !== cvc) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CVC',
        message: t(req, '৩-ডিজিটের CVC সঠিক নয়।', 'Incorrect 3-digit security CVC.'),
      });
    }
    if (!parseCardExpiryMatches(expiryMmYy, customer.card_expiry_date)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_EXPIRY',
        message: t(req, 'কার্ডের মেয়াদ (MM/YY) মেলেনি।', 'Card expiry (MM/YY) does not match.'),
      });
    }

    const mode = customer.card_pin_hash ? 'RECOVERY' : 'SET';
    const maskedCard = maskCardNumber(customer.card_number);
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpToken = crypto.randomBytes(16).toString('hex');

    ecommercePinOTPs.set(otpToken, {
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
        ? t(req, `📧 পিন রিকভারি OTP আপনার ইমেইল (${maskedEmail})-এ পাঠানো হয়েছে।`, `📧 Card PIN recovery OTP sent to ${maskedEmail}.`)
        : t(req, `📧 নতুন কার্ডের পিন সেট করার OTP আপনার ইমেইল (${maskedEmail})-এ পাঠানো হয়েছে।`, `📧 Card PIN setup OTP sent to ${maskedEmail}.`),
    };
    if (mailRes && mailRes.dev_otp) {
      payload.dev_otp = mailRes.dev_otp;
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
}

async function confirmEcommerceCardPinOTP(req, res, next) {
  try {
    const cleanCardDigits = String(req.body?.card_number || '').replace(/\D/g, '');
    const rawPin = String(req.body?.pin || req.body?.new_pin || '').trim();
    const confirmPin = req.body?.confirm_pin !== undefined ? String(req.body.confirm_pin).trim() : rawPin;
    const otp = String(req.body?.otp || '').trim();
    const otpToken = String(req.body?.otp_token || '').trim();

    if (cleanCardDigits.length !== 16) {
      return res.status(400).json({ success: false, message: t(req, 'সঠিক ১৬-ডিজিট কার্ড নম্বর দিন।', 'Valid 16-digit Card Number is required.') });
    }
    if (!/^\d{4}$/.test(rawPin)) {
      return res.status(400).json({ success: false, message: t(req, 'নতুন কার্ড পিন অবশ্যই ৪ ডিজিটের সংখ্যা হতে হবে।', 'New Card PIN must be exactly 4 digits.') });
    }
    if (rawPin !== confirmPin) {
      return res.status(400).json({ success: false, message: t(req, 'নতুন পিন এবং কনফার্ম পিন মিলছে না।', 'PIN and Confirm PIN do not match.') });
    }
    if (!otpToken || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, code: 'OTP_REQUIRED', message: t(req, 'ইমেইলে প্রেরিত ৬-ডিজিট OTP লিখুন।', 'Enter the 6-digit OTP sent to your email.') });
    }

    const rec = ecommercePinOTPs.get(otpToken);
    if (!rec) {
      return res.status(400).json({ success: false, code: 'INVALID_OTP', message: t(req, 'OTP সেশন পাওয়া যায়নি বা মেয়াদ শেষ হয়েছে।', 'OTP session not found or expired.') });
    }
    if (Date.now() > rec.expiresAt) {
      ecommercePinOTPs.delete(otpToken);
      return res.status(400).json({ success: false, code: 'OTP_EXPIRED', message: t(req, 'OTP মেয়াদ উত্তীর্ণ হয়েছে। নতুন OTP পাঠান।', 'OTP expired. Request a new one.') });
    }

    const custRes = await db.query(
      `SELECT c.*, u.full_name, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE REPLACE(COALESCE(c.card_number, ''), ' ', '') = $1`,
      [cleanCardDigits]
    );
    if (custRes.rows.length === 0 || custRes.rows[0].id !== rec.customerId) {
      return res.status(400).json({ success: false, code: 'INVALID_CARD', message: t(req, 'কার্ডের সাথে OTP সেশন মেলেনি।', 'Card number does not match this OTP session.') });
    }

    if (rec.otp !== otp) {
      rec.attempts += 1;
      const left = 5 - rec.attempts;
      if (rec.attempts >= 5) {
        ecommercePinOTPs.delete(otpToken);
        return res.status(429).json({ success: false, code: 'OTP_LOCKED', message: t(req, 'ভুল OTP বারবার দেওয়ায় কোড বাতিল হয়েছে। নতুন OTP নিন।', 'Too many failed attempts; please request a new OTP.') });
      }
      return res.status(401).json({ success: false, code: 'INVALID_OTP', message: t(req, `ভুল OTP কোড (${left} বার চেষ্টা বাকি)।`, `Invalid OTP (${left} attempt(s) left).`) });
    }

    ecommercePinOTPs.delete(otpToken);
    const customer = custRes.rows[0];
    const pinHash = await bcrypt.hash(rawPin, 10);
    await db.query(`UPDATE customers SET card_pin_hash = $1, updated_at = NOW() WHERE id = $2`, [pinHash, customer.id]);

    const masked = maskCardNumber(customer.card_number);
    const isRecovery = rec.mode === 'RECOVERY';

    await db.query(
      `INSERT INTO notifications (user_id, title, message, channel)
       VALUES ($1, $2, $3, 'IN_APP')`,
      [
        customer.user_id,
        isRecovery ? '🔓 কার্ড পিন রিকভারি সম্পন্ন' : '🔢 কার্ড পিন সেট সম্পন্ন',
        `ই-কমার্স চেকআউট থেকে Email OTP যাচাইয়ের মাধ্যমে আপনার কার্ড (${masked})-এর ৪-ডিজিট পিন ${isRecovery ? 'রিকভারি' : 'সেট'} সম্পন্ন হয়েছে। এখন কেনাকাটা করতে পারবেন।`
      ]
    );

    await db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, 'customers', $3, $4, $5)`,
      [
        customer.user_id,
        isRecovery ? 'CUSTOMER_CARD_PIN_RECOVERED' : 'CUSTOMER_CARD_PIN_SET',
        String(customer.id),
        JSON.stringify({ card_masked: masked, channel: 'ECOMMERCE_CHECKOUT', mode: rec.mode }),
        req.ip || '127.0.0.1'
      ]
    );

    try {
      await emailService.sendCardPinChangedNotice(customer.email, customer.full_name, masked, rec.mode);
    } catch (mailErr) {
      console.error('[E-Commerce Card PIN Notice Error]:', mailErr.message);
    }

    res.json({
      success: true,
      has_card_pin: true,
      mode: rec.mode,
      message: isRecovery
        ? t(req, '✅ রিকভারি সফল! নতুন পিন সেট হয়েছে — এখন নিচে পিন দিয়ে পেমেন্ট করুন।', '✅ PIN recovered! Enter your new PIN below to complete payment.')
        : t(req, '✅ নতুন কার্ডের পিন সেট হয়েছে — এখন পিন দিয়ে পেমেন্ট করতে পারবেন।', '✅ Card PIN set! Enter your PIN below to complete payment.'),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getProducts,
  requestPaymentOTP,
  checkoutWithCard,
  requestEcommerceCardPinOTP,
  confirmEcommerceCardPinOTP,
};
