import React, { useState, useEffect } from 'react';

const BACKEND_URL = 'http://localhost:5000';

export default function AdminDashboard({ token }) {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  
  // FIX 1: Moved the replies state INSIDE the component
  const [replies, setReplies] = useState({});

  useEffect(() => {
    fetchTickets();
  }, []);

  const fetchTickets = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/tickets`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      
      setTickets(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load tickets', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResolve = async (ticketId) => {
    const replyText = replies[ticketId] || '';

    try {
      const res = await fetch(`${BACKEND_URL}/api/tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}` 
        },
        body: JSON.stringify({ admin_reply: replyText }) 
      });

      if (res.ok) {
        setTickets((prev) => prev.filter((t) => t.id !== ticketId));
        
        setReplies((prev) => {
          const newReplies = { ...prev };
          delete newReplies[ticketId];
          return newReplies;
        });
      } else {
        alert('Could not resolve ticket');
      }
    } catch (err) {
      console.error('Error resolving ticket', err);
    }
  };

  return (
    <div className="admin-layout">
      <div className="admin-header-bar">
        <div>
          <h2>Support Administration Queue</h2>
          <p className="subtitle">Review and resolve AI-escalated user questions</p>
        </div>
        <button onClick={fetchTickets} className="btn-secondary">🔄 Refresh Queue</button>
      </div>

      <div className="metrics-row">
        <div className="metric-card">
          <h4>Pending Tickets</h4>
          <span className="metric-number">{tickets.length}</span>
        </div>
        <div className="metric-card">
          <h4>System Status</h4>
          <span className="metric-status">Operational</span>
        </div>
      </div>

      {loading ? (
        <p>Fetching escalated tickets...</p>
      ) : tickets.length === 0 ? (
        <div className="empty-card">
           🎉 All support tickets are clear! No pending issues require intervention.
        </div>
      ) : (
        <div className="table-card">
          <table className="ticket-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Session ID</th>
                <th>Escalated Question</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <td><strong>#{t.id}</strong></td>
                  <td><code>{t.customer_id}</code></td>
                  <td>{t.subject}</td>
                  <td><span className="badge-pending">{t.status}</span></td>
                  <td>
                    {/* FIX 2: Added the textarea so you can actually type a response */}
                    <textarea 
                      placeholder="Type your response here..."
                      value={replies[t.id] || ''}
                      onChange={(e) => setReplies({ ...replies, [t.id]: e.target.value })}
                      style={{ 
                        width: '100%', 
                        minHeight: '60px', 
                        marginBottom: '10px', 
                        padding: '8px',
                        borderRadius: '4px',
                        border: '1px solid #ccc'
                      }}
                    />
                    <button onClick={() => handleResolve(t.id)} className="btn-resolve" style={{ width: '100%' }}>
                      Resolve & Send Reply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}