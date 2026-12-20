-- TicketMind MySQL schema (fresh install). Existing databases: run `npm run migrate` in backend/.

-- One row per business using TicketMind. Everything below belongs to exactly one company.
CREATE TABLE IF NOT EXISTS companies (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  slug       VARCHAR(40) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  company_id    INT NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('customer', 'admin') NOT NULL DEFAULT 'customer',
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  -- the same email may be a customer of two different companies
  UNIQUE KEY uq_users_company_email (company_id, email),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tickets (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  company_id        INT NOT NULL,
  customer_id       INT NOT NULL,
  subject           TEXT NOT NULL,
  category          VARCHAR(30) NULL,
  priority          ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
  ai_summary        TEXT NULL,
  status            ENUM('open', 'in_progress', 'resolved') NOT NULL DEFAULT 'open',
  assigned_admin_id INT NULL,
  admin_reply       TEXT NULL,
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  resolved_at       TIMESTAMP NULL,
  FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_admin_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_tickets_customer (customer_id, created_at),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  INDEX idx_tickets_company_status (company_id, status, created_at)
);

-- sender_id is NULL for AI-generated messages
CREATE TABLE IF NOT EXISTS messages (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id       INT NOT NULL,
  sender_id       INT NULL,
  message_body    TEXT NOT NULL,
  is_ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_messages_ticket (ticket_id, created_at)
);

-- One row per question asked to the AI: powers the "answered by AI vs escalated" metrics
CREATE TABLE IF NOT EXISTS ai_interactions (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  user_id    INT NOT NULL,
  escalated  BOOLEAN NOT NULL,
  ticket_id  INT NULL,
  latency_ms INT NOT NULL,
  top_score  FLOAT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  INDEX idx_ai_company_created (company_id, created_at)
);
