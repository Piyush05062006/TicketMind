import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AI_URL, apiFetch, BACKEND_URL } from '../api';
import { subscribe } from '../socket';
import { formatDate, PriorityBadge, StatusBadge } from '../format';
import TicketThread from './TicketThread';

const WELCOME = {
  from: 'ai',
  text: "Hi! I'm the TicketMind assistant. Ask me about orders, payments, refunds or your account. If I can't help, I'll hand you to a human agent.",
};

export default function UserDashboard({ user }) {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chat, setChat] = useState([WELCOME]);
  const [question, setQuestion] = useState('');
  const [thinking, setThinking] = useState(false);
  const [openTicket, setOpenTicket] = useState(null);
  const bottomRef = useRef(null);

  const fetchTickets = useCallback(async () => {
    try {
      setTickets(await apiFetch(`${BACKEND_URL}/api/tickets`));
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
    // Live: an agent picks up or resolves one of my tickets
    return subscribe({ 'ticket:updated': fetchTickets, 'ticket:created': fetchTickets });
  }, [fetchTickets]);

  useEffect(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), [chat, thinking]);

  // The AI answers, or escalates: the AI service then creates the ticket server-side.
  const ask = async (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || thinking) return;
    setQuestion('');
    setChat((c) => [...c, { from: 'user', text: q }]);
    setThinking(true);
    try {
      const data = await apiFetch(`${AI_URL}/api/chat`, { method: 'POST', body: { question: q } });
      setChat((c) => [
        ...c,
        { from: 'ai', text: data.answer, sources: data.sources, ticketId: data.ticket_id, escalated: data.escalate_to_human },
      ]);
      if (data.escalate_to_human) fetchTickets();
    } catch (err) {
      setChat((c) => [...c, { from: 'ai', text: `Sorry, something went wrong: ${err.message}`, error: true }]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="user-layout">
      <section className="chat-wrapper" aria-label="AI assistant">
        <div className="chat-header">
          <div>
            <h3>Support assistant</h3>
            <span className="muted">Answers come from our help-center documents</span>
          </div>
          <span className="online-badge">● Online</span>
        </div>

        <div className="chat-messages" aria-live="polite">
          {chat.map((m, i) => (
            <div key={i} className={`chat-bubble ${m.from} ${m.escalated ? 'escalated' : ''} ${m.error ? 'errored' : ''}`}>
              {m.text}
              {m.sources?.length > 0 && (
                <div className="bubble-sources">
                  Sources: {[...new Set(m.sources.map((s) => `${s.source} p.${s.page}`))].join(', ')}
                </div>
              )}
              {m.ticketId && (
                <button className="btn-link bubble-link" onClick={() => setOpenTicket(m.ticketId)}>
                  Open ticket #{m.ticketId} →
                </button>
              )}
            </div>
          ))}
          {thinking && <div className="chat-bubble ai typing">Thinking…</div>}
          <div ref={bottomRef} />
        </div>

        <form className="chat-input-area" onSubmit={ask}>
          <input
            type="text"
            placeholder="e.g. My payment failed but money was deducted"
            value={question}
            maxLength={2000}
            onChange={(e) => setQuestion(e.target.value)}
            aria-label="Your question"
          />
          <button type="submit" className="btn-primary btn-inline" disabled={thinking || !question.trim()}>
            Send
          </button>
        </form>
      </section>

      <section className="tickets-panel" aria-label="Your tickets">
        {openTicket ? (
          <TicketThread
            ticketId={openTicket}
            role="customer"
            onClose={() => setOpenTicket(null)}
            onChanged={fetchTickets}
          />
        ) : (
          <>
            <h3>Your tickets</h3>
            <p className="muted">Hi {user.full_name || user.email}. Escalated questions appear here; agents reply in real time.</p>
            {loading ? (
              <p className="muted">Loading tickets…</p>
            ) : error ? (
              <div className="error-banner">{error}</div>
            ) : tickets.length === 0 ? (
              <div className="empty-card small">No tickets yet. Ask the assistant first.</div>
            ) : (
              <ul className="ticket-list">
                {tickets.map((t) => (
                  <li key={t.id}>
                    <button className="ticket-row" onClick={() => setOpenTicket(t.id)}>
                      <div className="ticket-row-top">
                        <strong>#{t.id}</strong>
                        <StatusBadge status={t.status} />
                        <PriorityBadge priority={t.priority} />
                      </div>
                      <div className="ticket-row-subject">{t.subject}</div>
                      <div className="muted small">{formatDate(t.created_at)}</div>
                      {t.admin_reply && <div className="ticket-row-reply">Agent: {t.admin_reply}</div>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
