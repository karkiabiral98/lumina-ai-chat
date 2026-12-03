// Thin entrypoint. All app logic lives in src/.
const app = require('./src/app');
const config = require('./src/config');

// Bind to 0.0.0.0 when TRUST_PROXY is set (cloud deployment),
// otherwise localhost for local dev.
const trustProxy = Number(process.env.TRUST_PROXY || 0);
const bindAddress = trustProxy ? '0.0.0.0' : 'localhost';
app.listen(config.port, bindAddress, () => {
  console.log(`Server running: http://${bindAddress}:${config.port}`);
});
