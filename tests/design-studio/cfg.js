// Test addresses are kept out of the repository: copy sites.example.json to sites.local.json and fill it in.
const fs = require('fs'), path = require('path'), f = path.join(__dirname, 'sites.local.json');
if (!fs.existsSync(f)) { console.error('Missing tests/design-studio/sites.local.json — copy sites.example.json and fill in real addresses.'); process.exit(2); }
module.exports = JSON.parse(fs.readFileSync(f, 'utf8'));
