// Thin entrypoint. All app logic lives in src/.
const app = require('./src/app');
const config = require('./src/config');

app.listen(config.port, () => {
  console.log(`Server running: http://localhost:${config.port}`);
});
