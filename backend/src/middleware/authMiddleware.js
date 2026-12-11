const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { t } = require('../utils/i18n');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_banking_portal_2026_dev_mode';

async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers['authorization'];
    let token = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (req.query && req.query.token) {
      token = req.query.token;
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: t(req, 'প্রমাণীকরণ টোকেন পাওয়া যায়নি। অনুগ্রহ করে আবার লগইন করুন।', 'Authentication token missing. Please log in.'),
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    // Fetch user details from database to ensure user is active and exists
    const userQuery = `
      SELECT u.id, u.full_name, u.email, u.phone, u.role, u.is_active,
             c.id AS customer_id, c.customer_reference, c.account_number, c.address,
             c.father_name, c.mother_name, c.permanent_address, c.occupation,
             c.monthly_income, c.source_of_funds, c.account_type, c.kyc_status,
             c.kyc_rejection_reason, c.account_operational_status, c.balance,
             c.nominee_name, c.nominee_relation, c.nominee_nid, c.nid_number,
             c.card_number, c.card_cvc, c.card_pin_hash, c.card_status, c.card_expiry_date,
             c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid, c.card_annual_fee_hold, c.card_renewal_count,
             c.cheque_book_leaves_remaining, c.initial_card_issued, c.initial_cheque_book_issued, c.created_at,
             a.id AS admin_id, a.staff_reference, a.department
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      LEFT JOIN admins a ON a.user_id = u.id
      WHERE u.id = $1
    `;
    const result = await db.query(userQuery, [decoded.id]);

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: t(req, 'ব্যবহারকারী অ্যাকাউন্টটি আর সক্রিয় নেই।', 'User account no longer exists.'),
      });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: t(
          req,
          'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে ব্যাংক কর্তৃপক্ষের সাথে যোগাযোগ করুন।',
          'Account has been deactivated. Please contact bank administration.'
        ),
      });
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: t(req, 'সেশনের মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে আবার লগইন করুন।', 'Session has expired. Please log in again.'),
      });
    }
    return res.status(403).json({
      success: false,
      message: t(req, 'অবৈধ বা ত্রুটিপূর্ণ প্রমাণীকরণ টোকেন।', 'Invalid or corrupted authentication token.'),
    });
  }
}

async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers['authorization'];
    let token = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    } else if (req.query && req.query.token) {
      token = req.query.token;
    }

    if (!token) {
      req.user = { full_name: 'Guest Customer', role: 'GUEST' };
      return next();
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const userQuery = `
      SELECT u.id, u.full_name, u.email, u.phone, u.role, u.is_active,
             c.id AS customer_id, c.customer_reference, c.account_number, c.address,
             c.father_name, c.mother_name, c.permanent_address, c.occupation,
             c.monthly_income, c.source_of_funds, c.account_type, c.kyc_status,
             c.kyc_rejection_reason, c.account_operational_status, c.balance,
             c.nominee_name, c.nominee_relation, c.nominee_nid, c.nid_number,
             c.card_number, c.card_cvc, c.card_pin_hash, c.card_status, c.card_expiry_date,
             c.card_issued_at, c.card_annual_fee_last_charged_at, c.card_annual_fee_years_paid, c.card_annual_fee_hold, c.card_renewal_count,
             c.cheque_book_leaves_remaining, c.initial_card_issued, c.initial_cheque_book_issued, c.created_at,
             a.id AS admin_id, a.staff_reference, a.department
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      LEFT JOIN admins a ON a.user_id = u.id
      WHERE u.id = $1
    `;
    const result = await db.query(userQuery, [decoded.id]);

    if (result.rows.length > 0 && result.rows[0].is_active) {
      req.user = result.rows[0];
    } else {
      req.user = { full_name: 'Guest Customer', role: 'GUEST' };
    }
    next();
  } catch (err) {
    req.user = { full_name: 'Guest Customer', role: 'GUEST' };
    next();
  }
}

module.exports = {
  authenticateToken,
  optionalAuth,
};

