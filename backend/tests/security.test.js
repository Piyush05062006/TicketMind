const { token, fakeRedis } = require('./setup');
const bcrypt = require('bcrypt');

jest.mock('../db', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../redis', () => require('./setup').fakeRedis());
jest.mock('../realtime', () => ({ toAdmins: jest.fn(), toUser: jest.fn(), toTicket: jest.fn() }));

const request = require('supertest');
const db = require('../db');
const redis = require('../redis');
const { app } = require('../app');

const CUSTOMER = { id: 1, role: 'customer' };
const OTHER = { id: 2, role: 'customer' };
const ADMIN = { id: 9, role: 'admin' };
const RIVAL_ADMIN = { id: 30, role: 'admin', company_id: 2 };
const bearer = (u) => ({
  Authorization: `Bearer ${token(u.id, u.role, u.company_id ? { company_id: u.company_id } : {})}`,
});
const TICKET = { id: 10, customer_id: CUSTOMER.id, status: 'open' };

beforeEach(() => {
  db.query.mockReset();
  redis.store.clear();
});

describe('signup', () => {
  test('always creates a customer, even if the request asks for admin', async () => {
    db.query.mockResolvedValue([{ insertId: 1, affectedRows: 1 }]);
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ company: 'acme', full_name: 'Eve', email: 'eve@x.com', password: 'Passw0rd!', role: 'admin' });
    expect(res.status).toBe(201);
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain("'customer'");
    expect(params).not.toContain('admin');
  });

  test('rejects weak passwords', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ company: 'acme', full_name: 'Eve', email: 'eve@x.com', password: '123' });
    expect(res.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  test('duplicate email returns 409', async () => {
    db.query.mockRejectedValue(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }));
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ company: 'acme', full_name: 'Eve', email: 'eve@x.com', password: 'Passw0rd!' });
    expect(res.status).toBe(409);
  });
});

describe('login', () => {
  const hash = bcrypt.hashSync('Passw0rd!', 4);

  test('unknown email and wrong password give the identical response', async () => {
    db.query.mockResolvedValueOnce([[]]);
    const a = await request(app).post('/api/auth/login').send({ company: 'acme', email: 'nobody@x.com', password: 'x' });
    db.query.mockResolvedValueOnce([[{ id: 1, company_id: 1, email: 'a@x.com', password_hash: hash, role: 'customer' }]]);
    const b = await request(app).post('/api/auth/login').send({ company: 'acme', email: 'a@x.com', password: 'wrong' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });

  test('role comes from the database, not the request', async () => {
    db.query.mockResolvedValueOnce([[{ id: 1, company_id: 1, email: 'a@x.com', password_hash: hash, role: 'customer' }]]);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ company: 'acme', email: 'a@x.com', password: 'Passw0rd!', role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('customer');
  });

  test('brute force on one email is rate limited', async () => {
    db.query.mockResolvedValue([[]]);
    const codes = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await request(app).post('/api/auth/login').send({ company: 'acme', email: 'v@x.com', password: 'guess' })).status);
    }
    expect(codes.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(codes[5]).toBe(429);
  });
});

describe('tokens', () => {
  test('missing, forged and expired tokens are rejected', async () => {
    const jwt = require('jsonwebtoken');
    const forged = jwt.sign({ id: 9, role: 'admin' }, 'not-the-secret');
    const expired = token(1, 'customer', { exp: Math.floor(Date.now() / 1000) - 10 });
    for (const h of [{}, { Authorization: `Bearer ${forged}` }, { Authorization: `Bearer ${expired}` }]) {
      expect((await request(app).get('/api/tickets').set(h)).status).toBe(401);
    }
  });

  test('a token stops working after logout', async () => {
    const h = bearer(CUSTOMER);
    expect((await request(app).post('/api/auth/logout').set(h)).status).toBe(200);
    expect((await request(app).get('/api/tickets').set(h)).status).toBe(401);
  });
});

describe('authorization', () => {
  test('customers cannot resolve tickets or see analytics', async () => {
    expect(
      (await request(app).patch('/api/tickets/10').set(bearer(CUSTOMER)).send({ admin_reply: 'x' })).status
    ).toBe(403);
    expect((await request(app).get('/api/analytics').set(bearer(CUSTOMER))).status).toBe(403);
  });

  test("a customer cannot read another customer's ticket or messages (IDOR)", async () => {
    db.query.mockResolvedValue([[TICKET]]);
    expect((await request(app).get('/api/tickets/10').set(bearer(OTHER))).status).toBe(404);
    expect((await request(app).get('/api/messages/10').set(bearer(OTHER))).status).toBe(404);
    expect(
      (await request(app).post('/api/messages/10').set(bearer(OTHER)).send({ message_body: 'hi' })).status
    ).toBe(404);
  });

  test('the owner and admins can read the thread', async () => {
    db.query.mockResolvedValueOnce([[TICKET]]).mockResolvedValueOnce([[{ id: 1, message_body: 'hi' }]]);
    expect((await request(app).get('/api/messages/10').set(bearer(CUSTOMER))).status).toBe(200);
    db.query.mockResolvedValueOnce([[TICKET]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/messages/10').set(bearer(ADMIN))).status).toBe(200);
  });

  test('admins cannot resolve with an empty reply', async () => {
    const res = await request(app).patch('/api/tickets/10').set(bearer(ADMIN)).send({ admin_reply: '  ' });
    expect(res.status).toBe(400);
  });

  test('non-numeric ids are rejected before hitting the database', async () => {
    const res = await request(app).get('/api/messages/1%20OR%201=1').set(bearer(ADMIN));
    expect(res.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });
});

describe('internal service API', () => {
  const body = { company_id: 1, customer_id: 1, subject: 'Refund?', priority: 'high', category: 'refunds' };

  test('requires the service key', async () => {
    expect((await request(app).post('/api/internal/tickets').send(body)).status).toBe(401);
    expect(
      (await request(app).post('/api/internal/tickets').set('X-Internal-Key', 'wrong').send(body)).status
    ).toBe(401);
    // a customer JWT is not a service key
    expect((await request(app).post('/api/internal/tickets').set(bearer(CUSTOMER)).send(body)).status).toBe(401);
  });

  test('creates the ticket and transcript in one transaction', async () => {
    const conn = {
      beginTransaction: jest.fn(),
      query: jest.fn().mockResolvedValue([{ insertId: 55 }]),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
    };
    db.getConnection.mockResolvedValue(conn);
    db.query.mockResolvedValueOnce([[{ id: 1 }]]).mockResolvedValueOnce([[{ id: 55, customer_id: 1 }]]);
    const res = await request(app)
      .post('/api/internal/tickets')
      .set('X-Internal-Key', process.env.INTERNAL_API_KEY)
      .send({ ...body, transcript: [{ role: 'user', text: 'Refund?' }, { role: 'ai', text: 'Escalating' }] });
    expect(res.status).toBe(201);
    expect(res.body.ticket_id).toBe(55);
    expect(conn.query).toHaveBeenCalledTimes(3);
    expect(conn.commit).toHaveBeenCalled();
  });
});

describe('hardening', () => {
  test('other origins are blocked by CORS', async () => {
    expect((await request(app).get('/health').set('Origin', 'https://evil.com')).status).toBe(403);
  });

  test('database errors are not leaked', async () => {
    db.query.mockRejectedValue(new Error("ER_NO_SUCH_TABLE: Table 'secret_db.users' doesn't exist"));
    const res = await request(app).post('/api/auth/login').send({ company: 'acme', email: 'a@x.com', password: 'x' });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret_db');
    expect(res.body.request_id).toBeDefined();
  });

  test('security headers are set', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('company isolation', () => {
  // Stands in for MySQL: the ticket exists only when the query is scoped to company 1
  const onlyCompany1 = async (sql, params) => {
    expect(sql).toContain('company_id');
    return [params.includes(2) ? [] : [TICKET]];
  };

  test("another company's admin cannot read, reply to or resolve a ticket", async () => {
    db.query.mockImplementation(onlyCompany1);
    const h = bearer(RIVAL_ADMIN);
    expect((await request(app).get('/api/tickets/10').set(h)).status).toBe(404);
    expect((await request(app).get('/api/messages/10').set(h)).status).toBe(404);
    expect((await request(app).post('/api/messages/10').set(h).send({ message_body: 'hi' })).status).toBe(404);
    expect((await request(app).patch('/api/tickets/10').set(h).send({ admin_reply: 'x' })).status).toBe(404);
  });

  test('cached ticket lists are not shared between companies', async () => {
    db.query.mockResolvedValueOnce([[{ id: 10 }]]).mockResolvedValueOnce([[]]);
    expect((await request(app).get('/api/tickets').set(bearer(ADMIN))).body).toHaveLength(1);
    expect((await request(app).get('/api/tickets').set(bearer(RIVAL_ADMIN))).body).toEqual([]);
  });

  test('a token without a company is rejected', async () => {
    const h = { Authorization: `Bearer ${token(9, 'admin', { company_id: undefined })}` };
    expect((await request(app).get('/api/tickets').set(h)).status).toBe(401);
  });

  test('the AI service cannot file a ticket for a customer of another company', async () => {
    db.query.mockResolvedValueOnce([[]]);
    const res = await request(app)
      .post('/api/internal/tickets')
      .set('X-Internal-Key', process.env.INTERNAL_API_KEY)
      .send({ company_id: 2, customer_id: 1, subject: 'x' });
    expect(res.status).toBe(404);
    expect(db.query.mock.calls[0][1]).toEqual([1, 2]);
  });

  test('admins add agents only to their own company; customers cannot', async () => {
    const agent = { full_name: 'New Agent', email: 'n@x.com', password: 'Passw0rd!', company_id: 1 };
    expect((await request(app).post('/api/team').set(bearer(CUSTOMER)).send(agent)).status).toBe(403);
    db.query.mockResolvedValue([{ insertId: 5 }]);
    expect((await request(app).post('/api/team').set(bearer(RIVAL_ADMIN)).send(agent)).status).toBe(201);
    expect(db.query.mock.calls[0][1][0]).toBe(2); // from the token, not the body
  });
});
