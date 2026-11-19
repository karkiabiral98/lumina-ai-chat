// Thin conversation use-case services (keep controllers/routes clean).
const store = require('../db/conversations');

module.exports = { ...store };
