/**
 * Operator tool: adds an admin to an existing company. (Companies normally register in the app,
 * and their admins add teammates from the Team tab.)
 * Usage: npm run create-admin -- company-code "Full Name" admin@example.com "StrongPassw0rd"
 */
const bcrypt = require('bcrypt');
const db = require('../db');

(async () => {
  const [slug, fullName, email, password] = process.argv.slice(2);
  if (!slug || !fullName || !email || !password || password.length < 8) {
    console.error('Usage: npm run create-admin -- company-code "Full Name" email password(min 8 chars)');
    process.exit(1);
  }
  const [[company]] = await db.query('SELECT id FROM companies WHERE slug = ?', [slug.toLowerCase()]);
  if (!company) {
    console.error(`No company with code "${slug}"`);
    process.exit(1);
  }
  const hash = await bcrypt.hash(password, 12);
  await db.query(
    `INSERT INTO users (company_id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, 'admin')
     ON DUPLICATE KEY UPDATE role = 'admin', password_hash = VALUES(password_hash)`,
    [company.id, fullName, email.toLowerCase(), hash]
  );
  console.log(`Admin ready: ${email} (${slug})`);
  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
