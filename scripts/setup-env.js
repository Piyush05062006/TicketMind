// Creates the three .env files with matching random secrets: node scripts/setup-env.js
// Existing .env files are never overwritten.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const secrets = {
  JWT_SECRET: crypto.randomBytes(48).toString('hex'),
  INTERNAL_API_KEY: crypto.randomBytes(48).toString('hex'),
};

// backend and ai-service must share the secrets, so reuse them if one file already exists
for (const dir of ['backend', 'ai-service']) {
  const file = path.join(root, dir, '.env');
  if (!fs.existsSync(file)) continue;
  for (const name of Object.keys(secrets)) {
    const found = fs.readFileSync(file, 'utf8').match(new RegExp(`^${name}=(\\S+)`, 'm'));
    if (found) secrets[name] = found[1];
  }
}

for (const dir of ['backend', 'ai-service', 'frontend']) {
  const target = path.join(root, dir, '.env');
  if (fs.existsSync(target)) {
    console.log(`${dir}/.env already exists; left unchanged.`);
    continue;
  }
  let env = fs.readFileSync(path.join(root, dir, '.env.example'), 'utf8');
  for (const [name, value] of Object.entries(secrets)) {
    env = env.replace(new RegExp(`^${name}=.*?(?=\\r?$)`, 'm'), `${name}=${value}`);
  }
  fs.writeFileSync(target, env);
  console.log(`Created ${dir}/.env`);
}

console.log('\nNow fill in: DB_PASSWORD in backend/.env, and GROQ_API_KEY in ai-service/.env');
