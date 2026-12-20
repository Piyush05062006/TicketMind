const fs = require('fs');
const mysql = require('mysql2');
require('dotenv').config();

// Off by default (local and Docker MySQL). For a hosted database set DB_SSL=true,
// or DB_SSL_CA=/path/ca.pem if the provider gives you its own certificate.
function sslConfig() {
  if (process.env.DB_SSL_CA) return { ca: fs.readFileSync(process.env.DB_SSL_CA), rejectUnauthorized: true };
  if (process.env.DB_SSL === 'true') return { rejectUnauthorized: true };
  return undefined;
}

const db = mysql
  .createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    ssl: sslConfig(),
    waitForConnections: true,
    connectionLimit: 10,
  })
  .promise();

db.getConnection()
  .then((connection) => {
    console.log('Database connected successfully');
    connection.release();
  })
  .catch((err) => console.error('Error connecting to database:', err.message));

module.exports = db;
