/**
 * Idempotent migration: safe to run on a fresh or an existing database, any number of times.
 *   0. creates the database if it does not exist
 *   1. creates missing tables from db/schema.sql
 *   2. adds columns / widens enums introduced after the first version
 *   3. moves single-company data into one company (MIGRATION_COMPANY_NAME / _SLUG)
 * Usage: npm run migrate
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
let db;

const columnInfo = async (table, column) => {
  const [rows] = await db.query(
    `SELECT COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows[0];
};

async function step(label, fn) {
  try {
    const changed = await fn();
    console.log(`${changed ? 'applied' : 'ok     '}  ${label}`);
  } catch (err) {
    console.error(`FAILED   ${label}: ${err.message}`);
    process.exitCode = 1;
  }
}

const addColumn = (table, column, ddl) =>
  step(`${table}.${column}`, async () => {
    if (await columnInfo(table, column)) return false;
    await db.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    return true;
  });

(async () => {
  // A hosted database already exists and may not allow this, so a refusal is not fatal
  try {
    const server = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });
    await server.query('CREATE DATABASE IF NOT EXISTS ??', [process.env.DB_NAME]);
    await server.end();
  } catch (err) {
    console.warn(`Could not create the database: ${err.message}`);
  }
  db = require('../db');

  const schemaPath = path.join(__dirname, '..', '..', 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  const statements = schema
    .split(';')
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean);
  for (const sql of statements) {
    await step(sql.match(/TABLE IF NOT EXISTS (\w+)/)?.[1] || sql.slice(0, 40), async () => {
      await db.query(sql);
      return false;
    });
  }

  await addColumn('tickets', 'category', 'VARCHAR(30) NULL');
  await addColumn('tickets', 'priority', `ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium'`);
  await addColumn('tickets', 'ai_summary', 'TEXT NULL');
  await addColumn('tickets', 'assigned_admin_id', 'INT NULL');
  await addColumn('tickets', 'updated_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
  await addColumn('tickets', 'resolved_at', 'TIMESTAMP NULL');
  await addColumn('tickets', 'admin_reply', 'TEXT NULL');

  await step('tickets.status supports in_progress', async () => {
    const col = await columnInfo('tickets', 'status');
    if (col && col.COLUMN_TYPE.includes('in_progress')) return false;
    await db.query(
      `ALTER TABLE tickets MODIFY status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open'`
    );
    return true;
  });

  await step('messages.sender_id nullable (AI messages)', async () => {
    const col = await columnInfo('messages', 'sender_id');
    if (!col || col.IS_NULLABLE === 'YES') return false;
    await db.query('ALTER TABLE messages MODIFY sender_id INT NULL');
    return true;
  });

  await step('users.role is customer/admin', async () => {
    const col = await columnInfo('users', 'role');
    if (col && col.COLUMN_TYPE === "enum('customer','admin')") return false;
    const [bad] = await db.query(`SELECT COUNT(*) AS n FROM users WHERE role NOT IN ('customer','admin')`);
    if (bad[0].n > 0) throw new Error(`${bad[0].n} users have a role other than customer/admin; fix them first`);
    await db.query(`ALTER TABLE users MODIFY role ENUM('customer','admin') NOT NULL DEFAULT 'customer'`);
    return true;
  });

  // ---- multi-company: rows created before companies existed go into one company
  for (const table of ['users', 'tickets', 'ai_interactions']) {
    await addColumn(table, 'company_id', 'INT NULL AFTER id');
  }

  await step('existing data assigned to a company', async () => {
    const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM users WHERE company_id IS NULL');
    if (n === 0) return false;
    const slug = process.env.MIGRATION_COMPANY_SLUG || 'default';
    const name = process.env.MIGRATION_COMPANY_NAME || 'Default Company';
    await db.query('INSERT IGNORE INTO companies (name, slug) VALUES (?, ?)', [name, slug]);
    const [[company]] = await db.query('SELECT id FROM companies WHERE slug = ?', [slug]);
    await db.query('UPDATE users SET company_id = ? WHERE company_id IS NULL', [company.id]);
    console.log(`         existing users moved to company code "${slug}" (id ${company.id})`);
    return true;
  });

  await step('tickets and AI events inherit their user\'s company', async () => {
    const [t] = await db.query(
      `UPDATE tickets t JOIN users u ON u.id = t.customer_id SET t.company_id = u.company_id
       WHERE t.company_id IS NULL`
    );
    const [a] = await db.query(
      `UPDATE ai_interactions a JOIN users u ON u.id = a.user_id SET a.company_id = u.company_id
       WHERE a.company_id IS NULL`
    );
    return t.affectedRows + a.affectedRows > 0;
  });

  const indexes = async (table) => {
    const [rows] = await db.query(
      `SELECT INDEX_NAME AS name, NON_UNIQUE AS non_unique,
              GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
       FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
       GROUP BY INDEX_NAME, NON_UNIQUE`,
      [table]
    );
    return rows;
  };

  await step('users.email is unique per company', async () => {
    let changed = false;
    if (!(await indexes('users')).some((i) => i.name === 'uq_users_company_email')) {
      await db.query('ALTER TABLE users ADD UNIQUE KEY uq_users_company_email (company_id, email)');
      changed = true;
    }
    for (const i of await indexes('users')) {
      if (i.cols === 'email' && Number(i.non_unique) === 0) {
        await db.query(`ALTER TABLE users DROP INDEX \`${i.name}\``);
        changed = true;
      }
    }
    return changed;
  });

  for (const table of ['users', 'tickets', 'ai_interactions']) {
    await step(`${table}.company_id required + foreign key`, async () => {
      let changed = false;
      const col = await columnInfo(table, 'company_id');
      if (col.IS_NULLABLE === 'YES') {
        await db.query(`ALTER TABLE ${table} MODIFY company_id INT NOT NULL`);
        changed = true;
      }
      const [fks] = await db.query(
        `SELECT 1 FROM information_schema.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'company_id'
           AND REFERENCED_TABLE_NAME = 'companies'`,
        [table]
      );
      if (!fks.length) {
        await db.query(
          `ALTER TABLE ${table} ADD FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE`
        );
        changed = true;
      }
      return changed;
    });
  }

  console.log(process.exitCode ? 'Migration finished with errors' : 'Migration complete');
  process.exit();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
