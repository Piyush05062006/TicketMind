import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { getSocket, subscribe } from '../socket';
import { formatDate, PriorityBadge, StatusBadge } from '../format';
import TicketThread from './TicketThread';
import Analytics from './Analytics';
import KnowledgeBase from './KnowledgeBase';
import Team from './Team';

const FILTERS = [
  ['active', 'Active'],
  ['open', 'Unassigned'],
  ['in_progress', 'In progress'],
  ['resolved', 'Resolved'],
  ['all', 'All'],
];

function Queue() {
  const [tickets, setTickets] = useState([]);
  const [filter, setFilter] = useState('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openTicket, setOpenTicket] = useState(null);
  const [live, setLive] = useState(() => Boolean(getSocket()?.connected));

  const fetchTickets = useCallback(async () => {
    try {
      setTickets(await apiFetch(`${BACKEND_URL}/api/tickets?status=${filter}&limit=100`));
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    setLoading(true);
    fetchTickets();
  }, [fetchTickets]);

  // Live queue: new escalations and status changes arrive over Socket.IO
  useEffect(
    () =>
      subscribe({
        connect: () => setLive(true),
        disconnect: () => setLive(false),
        'ticket:created': fetchTickets,
        'ticket:updated': fetchTickets,
      }),
    [fetchTickets]
  );

  if (openTicket) {
    return (
      <TicketThread ticketId={openTicket} role="admin" onClose={() => setOpenTicket(null)} onChanged={fetchTickets} />
    );
  }

  return (
    <>
      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Filter tickets">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              role="tab"
              aria-selected={filter === value}
              className={filter === value ? 'active' : ''}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className={`live-dot ${live ? 'on' : ''}`}>{live ? 'Live' : 'Connecting…'}</span>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {loading ? (
        <p className="muted">Loading tickets…</p>
      ) : tickets.length === 0 ? (
        <div className="empty-card">No tickets in this view.</div>
      ) : (
        <div className="table-card">
          <table className="ticket-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Priority</th>
                <th>Question / AI summary</th>
                <th>Customer</th>
                <th>Status</th>
                <th>Agent</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => setOpenTicket(t.id)}>
                  <td><strong>#{t.id}</strong></td>
                  <td><PriorityBadge priority={t.priority} /></td>
                  <td>
                    <div className="cell-subject">{t.subject}</div>
                    {t.ai_summary && <div className="cell-summary">{t.ai_summary}</div>}
                    {t.category && <span className="badge category">{t.category}</span>}
                  </td>
                  <td>{t.customer_name}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td>{t.assigned_admin_name || <span className="muted">Unassigned</span>}</td>
                  <td className="small">{formatDate(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const TABS = { queue: 'Ticket queue', analytics: 'Analytics', kb: 'Knowledge base', team: 'Team' };

export default function AdminDashboard({ user }) {
  const [tab, setTab] = useState('queue');
  return (
    <div className="admin-layout">
      <div className="admin-header-bar">
        <div>
          <h2>Support administration</h2>
          <p className="subtitle">AI-escalated tickets, performance and the knowledge the AI answers from</p>
        </div>
      </div>
      <nav className="tabs" aria-label="Admin sections">
        {Object.entries(TABS).map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'queue' && <Queue />}
      {tab === 'analytics' && <Analytics />}
      {tab === 'kb' && <KnowledgeBase />}
      {tab === 'team' && <Team user={user} />}
    </div>
  );
}
