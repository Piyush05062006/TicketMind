import React, { useEffect, useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { initialCompany, rememberCompany } from '../company';

export default function SignupPage({ navigateToLogin }) {
  const [fullName, setFullName] = useState(''); 
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });
  const [company, setCompany] = useState(initialCompany);
  const [companyName, setCompanyName] = useState('');

  // Show which company the customer is joining, so a mistyped code is noticed before signing up
  useEffect(() => {
    setCompanyName('');
    const code = company.trim();
    if (code.length < 3) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      apiFetch(`${BACKEND_URL}/api/auth/company/${encodeURIComponent(code)}`, { auth: false })
        .then((c) => current && setCompanyName(c.name))
        .catch(() => {});
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [company]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });

    try {
      // Public signup always creates a customer of the chosen company
      await apiFetch(`${BACKEND_URL}/api/auth/signup`, {
        method: 'POST',
        auth: false,
        body: { company, full_name: fullName, email, password },
      });

      rememberCompany(company);
      setMessage({ type: 'success', text: 'Account created successfully! Redirecting to login...' });
      
      setTimeout(() => {
        if (navigateToLogin) navigateToLogin();
      }, 1500);

    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleManualRedirect = () => {
    if (navigateToLogin) navigateToLogin();
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2>Join TicketMind</h2>
        <p className="subtitle">
          {companyName ? `Create your ${companyName} support account` : 'Create a new account to get started'}
        </p>

        {message.text && (
          <div className={`status-banner ${message.type}`}>{message.text}</div>
        )}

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
            <label>Full Name</label>
            <input
              type="text"
              placeholder="John Doe"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Email Address</label>
            <input
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              placeholder="Min 8 characters, a letter and a number"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn-primary">
            Register Account
          </button>
        </form>

        <div className="auth-footer">
          Already registered?{' '}
          <button type="button" className="btn-link" onClick={handleManualRedirect}>
            Sign In Instead
          </button>
        </div>
      </div>
    </div>
  );
}