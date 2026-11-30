const rateLimit = require('express-rate-limit');
const { t } = require('../utils/i18n');

function localizedLimitHandler(bnText, enText) {
  return (req, res, next, options) => {
    res.status(options.statusCode || 429).json({
      success: false,
      message: t(req, bnText, enText),
    });
  };
}

// General API rate limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: localizedLimitHandler(
    'অতিরিক্ত রিকোয়েস্ট পাঠানো হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।',
    'Too many requests from this IP, please try again after 15 minutes.'
  ),
});

// Stricter rate limiter for Authentication (Login / Register)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 attempts per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  handler: localizedLimitHandler(
    'অতিরিক্ত লগইন/রেজিস্টার প্রচেষ্টা করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।',
    'Too many authentication attempts, please try again after 15 minutes.'
  ),
});

// Stricter rate limiter for Document Uploads
const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 20, // 20 uploads per 10 minutes
  standardHeaders: true,
  legacyHeaders: false,
  handler: localizedLimitHandler(
    'এই সেশনে আপলোড সীমা পূর্ণ হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    'Upload limit reached for this session. Please wait a few minutes.'
  ),
});

// Rate limiter for AI analysis calls
const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 15, // 15 AI reviews per 5 mins
  standardHeaders: true,
  legacyHeaders: false,
  handler: localizedLimitHandler(
    'AI যাচাইকরণের সীমা অতিক্রান্ত হয়েছে। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করুন।',
    'AI validation rate limit exceeded. Please wait a few minutes.'
  ),
});

module.exports = {
  apiLimiter,
  authLimiter,
  uploadLimiter,
  aiLimiter,
};

