/**
 * Request-level bilingual language resolver (`bn` vs `en`) driven by the
 * frontend portal toggle (`X-Portal-Lang` header). Defaults to `bn` to match
 * the portal's default language setting.
 */
function getReqLang(req) {
  const raw = String(
    req?.headers?.['x-portal-lang'] ||
    req?.query?.lang ||
    req?.body?.lang ||
    ''
  ).trim().toLowerCase();

  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  if (raw === 'bn' || raw.startsWith('bn-')) return 'bn';
  return 'bn';
}

/**
 * Returns the localized message string based on active portal language.
 */
function t(req, bnText, enText) {
  return getReqLang(req) === 'en' ? enText : bnText;
}

module.exports = {
  getReqLang,
  t,
};
