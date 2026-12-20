// Creates the .env used by docker compose, with fresh random secrets: node scripts/setup-env.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const target = path.join(root, '.env');
if (fs.existsSync(target)) {
  console.log('.env already exists; left unchanged.');
  process.exit(0);
}

let env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
for (const name of ['JWT_SECRET', 'INTERNAL_API_KEY', 'MYSQL_PASSWORD', 'MYSQL_ROOT_PASSWORD']) {
  env = env.replace(new RegExp(`^${name}=[ \\t]*(?=\\r?$)`, 'm'), `${name}=${crypto.randomBytes(32).toString('hex')}`);
}
fs.writeFileSync(target, env);
console.log('Created .env. Now add your GROQ_API_KEY to it (https://console.groq.com/keys).');
