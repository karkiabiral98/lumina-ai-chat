const helmet = require('helmet');
const config = require('../config');

// Our CSP, verbatim — kept here deliberately. Helmet must NOT set its own
// (two CSP headers intersect and would break Google Fonts / cdnjs / inline
// styles). script-src allows cdnjs for marked/DOMPurify/highlight.js.
const CSP =
  "default-src 'self'; " +
  "script-src 'self' https://cdnjs.cloudflare.com; " +
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; " +
  "font-src https://fonts.gstatic.com; " +
  "img-src 'self' data:; " +
  "connect-src 'self'";

// Helmet provides the standard, battle-tested header set (X-Content-Type-
// Options, COOP, CORP, Origin-Agent-Cluster, X-DNS-Prefetch-Control,
// X-Download-Options, X-Permitted-Cross-Domain-Policies, X-XSS-Protection,
// and removes X-Powered-By). Disabled here because we set our own:
//   contentSecurityPolicy     -> our CSP above (never Helmet's default)
//   strictTransportSecurity   -> only when HTTPS_VERIFIED=true (below)
//   referrerPolicy            -> strict-origin-when-cross-origin (below)
//   xFrameOptions             -> DENY (below)
const helmetMiddleware = helmet({
  contentSecurityPolicy: false,
  strictTransportSecurity: false,
  referrerPolicy: false,
  xFrameOptions: false,
});

function securityHeaders(req, res, next) {
  helmetMiddleware(req, res, () => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CSP);
    // HSTS only after TLS is verified at the proxy/platform (HTTPS_VERIFIED=true).
    if (config.httpsVerified) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
}

function httpsRedirect(req, res, next) {
  if (config.isProd && req.get('x-forwarded-proto') === 'http') {
    return res.redirect(301, 'https://' + req.get('host') + req.originalUrl);
  }
  next();
}

module.exports = { securityHeaders, httpsRedirect, CSP };
