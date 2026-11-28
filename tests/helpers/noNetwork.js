'use strict';
// Hermetic-network guard.
//
// Loaded into every test process (`node --require ./tests/helpers/noNetwork.js
// --test`, or required at the top of tests/helpers/testServer.js as a fallback).
// When NODE_ENV === 'test' it lets loopback connections (127.0.0.1 / localhost /
// ::1) through and THROWS on any request to a non-loopback host, so a test can
// never silently reach the real internet again.
//
// The check happens at CALL time (reads process.env.NODE_ENV on every call), so
// it does not matter whether this module is loaded before or after the test env
// is set up. In production / dev (NODE_ENV !== 'test') it is a no-op.
//
// It wraps: global fetch, http.request/get, https.request/get, net.connect.
// Server-side createServer/listen are intentionally NOT wrapped — the guard only
// restricts outbound connections.

const http = require('http');
const https = require('https');
const net = require('net');

globalThis.__LUMINA_NO_NETWORK__ = true; // probe marker (see .tmp-test probe)

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function inTest() {
  return process.env.NODE_ENV === 'test';
}

// Reduce a host token ("host", "host:port", "https://host/x", a URL object, or
// an http options object) to a bare lower-cased hostname, or null if unknown.
function hostnameOf(input) {
  if (input == null) return null;
  if (input instanceof URL) return input.hostname;
  if (typeof input === 'object') {
    return hostnameOf(input.hostname || input.host || input.url || null);
  }
  let s = String(input).replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  let cut = s.indexOf('/');
  if (cut >= 0) s = s.slice(0, cut);
  cut = s.indexOf('?');
  if (cut >= 0) s = s.slice(0, cut);
  cut = s.indexOf('#');
  if (cut >= 0) s = s.slice(0, cut);
  if (s.startsWith('[')) {
    const b = s.indexOf(']');
    s = b >= 0 ? s.slice(0, b + 1) : s;
  } else {
    const c = s.lastIndexOf(':');
    if (c > 0) s = s.slice(0, c);
  }
  s = s.toLowerCase();
  return s || null;
}

function blockIfReal(rawHost, where) {
  if (!inTest()) return;
  const host = hostnameOf(rawHost);
  if (host == null || LOOPBACK.has(host)) return; // unknown or loopback -> allow
  throw new Error(`REAL NETWORK BLOCKED IN TESTS: ${host} (from ${where})`);
}

// --- global fetch ---------------------------------------------------------
if (typeof globalThis.fetch === 'function') {
  const origFetch = globalThis.fetch;
  globalThis.fetch = function (input, init) {
    blockIfReal(input, 'fetch');
    return origFetch.call(this, input, init);
  };
}

// --- http / https request + get ------------------------------------------
function wrapRequesters(mod, where) {
  for (const name of ['request', 'get']) {
    const orig = mod[name];
    if (typeof orig !== 'function') continue;
    mod[name] = function () {
      const a = arguments[0];
      const b = arguments[1];
      // forms: f(options[,cb]) | f(url[,options][,cb]) | f(port,host[,cb])
      const host = (typeof a === 'string' || a instanceof URL || (a && typeof a === 'object'))
        ? a
        : b;
      blockIfReal(host, where);
      return orig.apply(this, arguments);
    };
  }
}
wrapRequesters(http, 'http');
wrapRequesters(https, 'https');

// --- net.connect ----------------------------------------------------------
if (typeof net.connect === 'function') {
  const origConnect = net.connect;
  net.connect = function () {
    const a = arguments[0];
    const b = arguments[1];
    // forms: connect(port,host[,cb]) | connect(path[,cb]) | connect(options[,cb])
    const host = (a && typeof a === 'object') ? a : (typeof a === 'number' ? b : null);
    blockIfReal(host, 'net');
    return origConnect.apply(this, arguments);
  };
}

module.exports = { inTest, hostnameOf };
