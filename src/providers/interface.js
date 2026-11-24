// Generic provider interface contract:
//   name: string
//   isConfigured(): boolean
//   chat(messages): Promise<{ reply, usage? }>
//   stream(messages, { onDelta, signal }): Promise<{ reply, usage? }>
const config = require('../config/index.js');
// Errors thrown by providers carry a `providerStatus` number when a provider
// response was received; the error text itself is generic and safe to log.

function providerUnavailableError() {
  const err = new Error('The AI service is unavailable right now. Please try again later.');
  err.code = 'PROVIDER_UNAVAILABLE';
  err.providerStatus = 502;
  return err;
}

function providerNotConfiguredError() {
  const err = new Error('The AI service is not configured on this server.');
  err.code = 'PROVIDER_NOT_CONFIGURED';
  err.providerStatus = 503;
  return err;
}

module.exports = { providerUnavailableError, providerNotConfiguredError };
