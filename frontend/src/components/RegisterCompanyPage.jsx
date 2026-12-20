import React, { useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { rememberCompany } from '../company';

const FIELDS = [
  ['company_name', 'Company name', 'text', 'Acme Inc.'],
  ['company', 'Company code (used in your signup link)', 'text', 'acme'],
  ['full_name', 'Your name', 'text', 'Jane Doe'],
  ['email', 'Work email', 'email', 'jane@acme.com'],
  ['password', 'Password', 'password', 'Min 8 characters, a letter and a number'],
];

export default function RegisterCompanyPage({ navigateToLogin }) {
  const [form, setForm] = useState({ company_name: '', company: '', full_name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiFetch(`${BACKEND_URL}/api/auth/register-company`, {
        method: 'POST',
        auth: false,
        body: form,
      });
      rememberCompany(data.company);
      navigateToLogin();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2>Register your company</h2>
        <p className="subtitle">You become its first support admin</p>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          {FIELDS.map(([key, label, type, placeholder]) => (
            <div className="form-group" key={key}>
              <label htmlFor={key}>{label}</label>
              <input
                id={key}
                type={type}
                placeholder={placeholder}
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                required
              />
            </div>
          ))}
          <button type="submit" className="btn-primary" disabled={busy}>
            Register company
          </button>
        </form>

        <div className="auth-footer">
          <button type="button" className="btn-link" onClick={navigateToLogin}>
            Back to sign in
          </button>
        </div>
      </div>
    </div>
  );
}
