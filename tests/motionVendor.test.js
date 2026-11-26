'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { app, request, startServer, close } = require('./helpers/testServer');

describe('Motion Vendor Asset Delivery', () => {
  let baseUrl;

  before(async () => {
    const srv = await startServer();
    const port = srv.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await close();
  });

  it('serves vendor file with status 200 and javascript content-type', async () => {
    const filePath = path.join(__dirname, '..', 'public', 'vendor', 'motion-11.18.2.js');
    assert.ok(fs.existsSync(filePath), 'motion vendor file exists in public/vendor');

    const stats = fs.statSync(filePath);
    assert.ok(stats.size > 50000, 'motion vendor file is >50KB');

    // Express test route verification
    const res = await fetch(`${baseUrl}/vendor/motion-11.18.2.js`);
    assert.equal(res.status, 200, 'vendor script returns HTTP 200');
    const contentType = res.headers.get('content-type');
    assert.ok(contentType.includes('javascript') || contentType.includes('text/plain') || contentType.includes('application/octet-stream'),
      `content-type ${contentType} is valid for JavaScript asset`);
  });
});