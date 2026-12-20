import React, { useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { initialCompany, rememberCompany } from '../company';

export default function LoginPage({ onLoginSuccess, navigateToSignup, navigateToRegister }) {
  const [company, setCompany] = useState(initialCompany);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    try {
      // Role comes from the server, never from the client
      const data = await apiFetch(`${BACKEND_URL}/api/auth/login`, {
        method: 'POST',
        auth: false,
        body: { company, email, password },
      });
      rememberCompany(company);
      onLoginSuccess(data.user, data.token);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2>TicketMind Login</h2>
        <p className="subtitle">Customers and support admins sign in here</p>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Company code</label>
            <input
              type="text"
              placeholder="acme"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Email</label>
            <input
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn-primary">
            Sign In
          </button>
        </form>

        <div className="auth-footer">
          Don't have an account?{' '}
          <button className="btn-link" onClick={navigateToSignup}>
            Create an Account
          </button>
          <div>
            A business?{' '}
            <button type="button" className="btn-link" onClick={navigateToRegister}>
              Register your company
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}