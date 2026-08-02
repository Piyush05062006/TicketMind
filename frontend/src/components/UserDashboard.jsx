import React, { useState, useEffect } from 'react';

const BACKEND_URL = 'http://localhost:5000';

export default function UserDashboard({ user }) {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // State for creating a new ticket
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Fetch the user's tickets securely using their JWT token
  const fetchTickets = async () => {
    try {
      const token = localStorage.getItem('tm_token');
      const res = await fetch(`${BACKEND_URL}/api/tickets`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (!res.ok) throw new Error('Failed to fetch tickets');
      
      const data = await res.json();
      setTickets(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

 // Handle submitting a new ticket to the AI first, then escalate if needed
  const handleCreateTicket = async (e) => {
    e.preventDefault();
    try {
      // 1. Send the question to Python FastAPI
      const aiRes = await fetch(`http://localhost:8000/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          question: description, 
          session_id: user.id || 'guest' 
        })
      });
      
      if (!aiRes.ok) throw new Error('Failed to reach the AI assistant');
      
      const aiData = await aiRes.json();
      
      // 2. Show the AI's exact answer to the user
      alert(`AI Support: ${aiData.answer}`);
      
      // 3. Use your Python backend's exact boolean flag to trigger ticket creation!
      if (aiData.escalate_to_human) {
        const token = localStorage.getItem('tm_token');
        
        await fetch(`${BACKEND_URL}/api/tickets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}` // React securely passes the JWT
          },
          body: JSON.stringify({ 
            title: title, 
            description: description,
            question: description 
          })
        });
      }
      
      setTitle('');
      setDescription('');
      setIsCreating(false);
      
      // Refresh the tickets list 
      fetchTickets(); 
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <h2>Welcome, {user.full_name || user.email}!</h2>
        <p>Manage your support tickets and interact with the AI assistant below.</p>
      </div>

      <div className="dashboard-actions" style={{ marginBottom: '20px' }}>
        <button 
          className="btn-primary" 
          onClick={() => setIsCreating(!isCreating)}
        >
          {isCreating ? 'Cancel' : 'Create New Ticket'}
        </button>
      </div>

      {isCreating && (
        <div className="auth-card" style={{ marginBottom: '30px' }}>
          <h3>Open a New Request</h3>
          <form onSubmit={handleCreateTicket}>
            <div className="form-group">
              <label>Issue Title</label>
              <input 
                type="text" 
                placeholder="Brief summary of the issue"
                value={title} 
                onChange={(e) => setTitle(e.target.value)} 
                required 
              />
            </div>
            <div className="form-group">
              <label>Description</label>
              <textarea 
                placeholder="Provide more details so our AI or support team can help you..."
                value={description} 
                onChange={(e) => setDescription(e.target.value)} 
                required 
                rows="4"
                style={{ width: '100%', padding: '10px', borderRadius: '4px', border: '1px solid #ccc' }}
              />
            </div>
            <button type="submit" className="btn-primary">Submit Ticket</button>
          </form>
        </div>
      )}

      <div className="tickets-list">
        <h3>Your Tickets</h3>
        {loading ? (
          <div className="status-banner">Loading tickets...</div>
        ) : error ? (
          <div className="status-banner error">{error}</div>
        ) : tickets.length === 0 ? (
          <p>You don't have any open tickets right now.</p>
        ) : (
          <div className="table-responsive">
            <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #eee' }}>
                  <th style={{ padding: '10px 0' }}>Ticket ID</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Created On</th>
                  {/* Added Header for Admin Reply */}
                  <th>Admin Reply</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map(ticket => (
                  <tr key={ticket.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '10px 0' }}>#{ticket.id}</td>
                    <td>{ticket.subject}</td>
                    <td>
                      <span className={`status-badge ${ticket.status || 'open'}`}>
                        {(ticket.status || 'open').toUpperCase()}
                      </span>
                    </td>
                    <td>{new Date(ticket.created_at).toLocaleDateString()}</td>
                    
                    {/* Added Logic for Admin Reply */}
                    <td>
                      {ticket.admin_reply ? (
                        <span style={{ color: 'green', fontWeight: 'bold' }}>{ticket.admin_reply}</span>
                      ) : (
                        <span style={{ color: 'gray', fontStyle: 'italic' }}>Awaiting response...</span>
                      )}
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}