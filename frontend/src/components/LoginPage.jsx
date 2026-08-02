import React, { useState } from 'react';

const BACKEND_URL = 'http://localhost:5000';

export default function LoginPage({ onLoginSuccess, navigateToSignup }) {
  const [role, setRole] = useState('user'); // 'user' or 'admin'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, role })
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || 'Login failed. Please check your credentials.');

      onLoginSuccess(data.user, data.token);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2>TicketMind Login</h2>
        <p className="subtitle">Select your account type to log in</p>

        {/* Role Switcher Tabs */}
        <div className="role-tabs">
          <button
            className={`tab-btn ${role === 'user' ? 'active' : ''}`}
            onClick={() => setRole('user')}
          >
            User Login
          </button>
          <button
            className={`tab-btn ${role === 'admin' ? 'active' : ''}`}
            onClick={() => setRole('admin')}
          >
            Admin Login
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>{role === 'admin' ? 'Admin Email' : 'User Email'}</label>
            <input
              type="email"
              placeholder={role === 'admin' ? 'admin@ticketmind.com' : 'user@example.com'}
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
            Sign In as {role === 'admin' ? 'Support Admin' : 'User'}
          </button>
        </form>

        <div className="auth-footer">
          Don't have an account?{' '}
          <button className="btn-link" onClick={navigateToSignup}>
            Create an Account
          </button>
        </div>
      </div>
    </div>
  );
}