const config = require('../config');

// A "safe static" request is a same-origin GET/HEAD outside /api: a browser
// always sends the page's Origin on such subresource fetches, so a dev origin
// that is not on the allowlist must not be able to block fonts/scripts/CSS.
// Everything else (any /api request, any non-GET/HEAD request anywhere) still
// enforces the allowlist and gets a 403 for an unknown origin.
function cors(req, res, next) {
  const origin = req.get('origin');
  const isApi = req.path.startsWith('/api');
  const isSafeStatic = !isApi && (req.method === 'GET' || req.method === 'HEAD');
  if (origin && !isSafeStatic) {
    if (!config.allowedOrigins.includes(origin)) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
}

module.exports = cors;
