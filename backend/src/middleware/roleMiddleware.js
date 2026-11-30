const { t } = require('../utils/i18n');

function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: t(req, 'প্রমাণীকরণ আবশ্যক।', 'Authentication required.'),
      });
    }

    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: t(
          req,
          `অ্যাক্সেস অস্বীকৃত। অনুমোদিত ভূমিকা প্রয়োজন: ${roles.join(', ')}।`,
          `Access denied. Requires one of the following roles: ${roles.join(', ')}.`
        ),
      });
    }

    next();
  };
}

const requireAdmin = requireRole('ADMIN');
const requireCustomer = requireRole('CUSTOMER');

module.exports = {
  requireRole,
  requireAdmin,
  requireCustomer,
};

