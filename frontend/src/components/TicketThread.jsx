import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';
import { getSocket, subscribe } from '../socket';
import { formatDate, PriorityBadge, StatusBadge } from '../format';

/** Ticket conversation shared by customers and admins. Live via Socket.IO room ticket:<id>. */
export default function TicketThread({ ticketId, role, onClose, onChanged }) {
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef(null);
  const isAdmin = role === 'admin';

  const load = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([
        apiFetch(`${BACKEND_URL}/api/tickets/${ticketId}`),
        apiFetch(`${BACKEND_URL}/api/messages/${ticketId}`),
      ]);
      setTicket(t);
      setMessages(m);
    } catch (err) {
      setError(err.message);
    }
  }, [ticketId]);

  useEffect(() => {
    load();
    getSocket()?.emit('ticket:join', ticketId);
    const off = subscribe({
      'message:new': (e) => Number(e.ticket_id) === Number(ticketId) && load(),
      'ticket:updated': (t) => t.id === ticketId && setTicket(t),
    });
    return () => {
      off();
      getSocket()?.emit('ticket:leave', ticketId);
    };
  }, [ticketId, load]);

  useEffect(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), [messages]);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    run(async () => {
      await apiFetch(`${BACKEND_URL}/api/messages/${ticketId}`, { method: 'POST', body: { message_body: text } });
      setText('');
    });
  };

  const resolve = () => {
    if (!text.trim()) return setError('Type the final reply to the customer first.');
    run(async () => {
      await apiFetch(`${BACKEND_URL}/api/tickets/${ticketId}`, { method: 'PATCH', body: { admin_reply: text } });
      setText('');
    });
  };

  const claim = () => run(() => apiFetch(`${BACKEND_URL}/api/tickets/${ticketId}/assign`, { method: 'PATCH' }));

  if (!ticket) {
    return (
      <div className="thread-panel">
        {error ? <div className="error-banner">{error}</div> : <p className="muted">Loading ticket…</p>}
        <button className="btn-secondary" onClick={onClose}>Close</button>
      </div>
    );
  }

  const resolved = ticket.status === 'resolved';

  return (
    <div className="thread-panel">
      <div className="thread-header">
        <div>
          <h3>Ticket #{ticket.id}</h3>
          <div className="thread-meta">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            {ticket.category && <span className="badge category">{ticket.category}</span>}
            <span className="muted">Opened {formatDate(ticket.created_at)}</span>
            {ticket.assigned_admin_name && <span className="muted">· Agent: {ticket.assigned_admin_name}</span>}
          </div>
        </div>
        <button className="btn-secondary" onClick={onClose} aria-label="Close ticket">✕</button>
      </div>

      <p className="thread-subject">{ticket.subject}</p>
      {isAdmin && ticket.ai_summary && (
        <div className="ai-summary">
          <strong>AI triage summary</strong>
          <p>{ticket.ai_summary}</p>
        </div>
      )}

      <div className="thread-messages">
        {messages.length === 0 && <p className="muted">No messages yet.</p>}
        {messages.map((m) => {
          const mine = isAdmin ? m.role === 'admin' : m.role === 'customer';
          return (
            <div key={m.id} className={`chat-bubble ${mine ? 'user' : 'ai'} ${m.is_ai_generated ? 'from-ai' : ''}`}>
              <div className="bubble-author">
                {m.is_ai_generated ? 'TicketMind AI' : m.full_name} · {formatDate(m.created_at)}
              </div>
              {m.message_body}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {error && <div className="error-banner">{error}</div>}

      {resolved ? (
        <div className="status-banner success">This ticket is resolved.</div>
      ) : (
        <form className="thread-reply" onSubmit={send}>
          <textarea
            rows={3}
            maxLength={5000}
            placeholder={isAdmin ? 'Reply to the customer…' : 'Add a message for the support team…'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="thread-actions">
            {isAdmin && ticket.status === 'open' && (
              <button type="button" className="btn-secondary" onClick={claim} disabled={busy}>Assign to me</button>
            )}
            <button type="submit" className="btn-secondary" disabled={busy}>Send</button>
            {isAdmin && (
              <button type="button" className="btn-resolve" onClick={resolve} disabled={busy}>Resolve with reply</button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
