import React, { useState } from 'react';

const BACKEND_URL = 'http://localhost:5000';

export default function SignupPage({ navigateToLogin }) {
  const [fullName, setFullName] = useState(''); 
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [message, setMessage] = useState({ type: '', text: '' });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });

    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        
        body: JSON.stringify({ full_name: fullName, email, password, role }) 
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || 'Registration failed');

      setMessage({ type: 'success', text: 'Account created successfully! Redirecting to login...' });
      
      setTimeout(() => {
        if (navigateToLogin) navigateToLogin();
      }, 1500);

    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleManualRedirect = () => {
    console.log("Redirect button clicked!");
    if (navigateToLogin) {
      navigateToLogin();
    } else {
      console.error("navigateToLogin prop is missing! Check App.jsx");
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2>Join TicketMind</h2>
        <p className="subtitle">Create a new account to get started</p>

        {message.text && (
          <div className={`status-banner ${message.type}`}>{message.text}</div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Added Full Name Field */}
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
              placeholder="Create a strong password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label>Register Account As:</label>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="user">User / Customer</option>
              <option value="admin">Support Admin</option>
            </select>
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