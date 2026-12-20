import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { signupLink } from '../company';
import { formatDate } from '../format';

const EMPTY = { full_name: '', email: '', password: '' };

/** Admin: the customer signup link, and the company's support agents. */
export default function Team({ user }) {
  const [agents, setAgents] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState({ type: '', text: '' });

  const load = useCallback(async () => {
    try {
      setAgents(await apiFetch(`${BACKEND_URL}/api/team`));
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });
    try {
      await apiFetch(`${BACKEND_URL}/api/team`, { method: 'POST', body: form });
      setForm(EMPTY);
      setMessage({ type: 'success', text: 'Agent added. Share the password with them securely.' });
      load();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const field = (key, type, placeholder) => (
    <input
      type={type}
      placeholder={placeholder}
      aria-label={placeholder}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      required
    />
  );

  return (
    <div className="kb">
      <div className="chart-card kb-upload">
        <h4>Customer signup link</h4>
        <p className="muted small">Put this on your website. Customers who use it join {user.company_name}.</p>
        <code>{signupLink(user.company_slug)}</code>
      </div>

      <form className="chart-card kb-upload" onSubmit={add}>
        <h4>Add a support agent</h4>
        <div className="kb-upload-row">
          {field('full_name', 'text', 'Full name')}
          {field('email', 'email', 'Email')}
          {field('password', 'password', 'Temporary password')}
          <button className="btn-primary btn-inline">Add</button>
        </div>
        {message.text && (
          <div className={message.type === 'error' ? 'error-banner' : 'status-banner success'}>{message.text}</div>
        )}
      </form>

      <div className="table-card">
        <table className="ticket-table">
          <thead>
            <tr><th>Agent</th><th>Email</th><th>Added</th></tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id}>
                <td>{a.full_name}</td>
                <td>{a.email}</td>
                <td>{formatDate(a.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
