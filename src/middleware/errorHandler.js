// Final error handler: generic response, error message logged server-side
// (never stack traces / internals to the client).
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Log enough to debug: the message, the request method + path, and the
  // first 5 stack lines. NEVER log the request body, cookies, headers,
  // tokens or emails — those can contain secrets or PII.
  const message = err && err.message ? err.message : String(err);
  const method = req && req.method ? req.method : 'UNKNOWN';
  const requestPath = req && (req.originalUrl || req.path) ? String(req.originalUrl || req.path) : 'UNKNOWN';
  console.error('Unhandled error:', message, `| ${method} ${requestPath}`);
  const stackLines = (err && err.stack ? String(err.stack) : [message]).split('\n').slice(0, 5);
  for (const line of stackLines) console.error(line);

  if (res.headersSent) return res.end();
  // Body-parser errors carry a `status`/`type` — map them so an oversized
  // payload gets a 413 instead of a misleading 500.
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'File data exceeds the size limit.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  res.status(500).json({ error: 'Server error. Please try again later.' });
}

module.exports = errorHandler;
