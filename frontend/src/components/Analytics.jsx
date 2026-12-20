import React, { useEffect, useState } from 'react';
import { apiFetch, BACKEND_URL } from '../api';

const fmt = (v, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);
const shortDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function StatTile({ label, value, hint }) {
  return (
    <div className="metric-card">
      <h4>{label}</h4>
      <span className="metric-number">{value}</span>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}

/** Single-series column chart: questions asked to the AI per day. Hover/focus shows the breakdown. */
function DailyChart({ days }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...days.map((d) => d.questions));
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <div className="chart">
      <div className="chart-plot">
        <div className="chart-axis-y" aria-hidden="true">
          {[...ticks].reverse().map((t) => <span key={t}>{t}</span>)}
        </div>
        <div className="chart-bars" role="img" aria-label="Questions asked to the AI per day, last 14 days">
          {ticks.map((t) => (
            <div key={t} className="chart-gridline" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          {days.map((d, i) => (
            <div
              key={d.day}
              className="chart-col"
              tabIndex={0}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              <div className="chart-bar" style={{ height: `${(d.questions / max) * 100}%` }} />
              {hover === i && (
                <div className={`chart-tooltip ${i > days.length - 4 ? 'left' : ''}`} role="tooltip">
                  <strong>{shortDay(d.day)}</strong>
                  <div>{d.questions} questions</div>
                  <div>{d.questions - d.escalated} answered by AI</div>
                  <div>{d.escalated} escalated</div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="chart-axis-x" aria-hidden="true">
        {days.map((d, i) => (
          <span key={d.day}>{i % 3 === 0 || i === days.length - 1 ? shortDay(d.day) : ''}</span>
        ))}
      </div>
    </div>
  );
}

function CategoryBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.category} className="hbar-row" title={`${r.category}: ${r.count}`}>
          <span className="hbar-label">{r.category}</span>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
          <span className="hbar-value">{r.count}</span>
        </div>
      ))}
    </div>
  );
}

export default function Analytics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    apiFetch(`${BACKEND_URL}/api/analytics`).then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="error-banner">{error}</div>;
  if (!data) return <p className="muted">Loading analytics…</p>;

  const { ai, tickets } = data;
  return (
    <div className="analytics">
      <div className="metrics-row">
        <StatTile
          label="Resolved by AI"
          value={fmt(ai.deflection_rate, '%')}
          hint={`${ai.answered_by_ai} of ${ai.total_questions} questions`}
        />
        <StatTile label="Escalated to humans" value={ai.escalated} />
        <StatTile label="Open tickets" value={tickets.open + tickets.in_progress} hint={`${tickets.in_progress} in progress`} />
        <StatTile label="Avg. resolution time" value={fmt(data.avg_resolution_hours, ' h')} />
        <StatTile label="Avg. AI response" value={ai.avg_latency_ms === null ? '—' : `${(ai.avg_latency_ms / 1000).toFixed(1)} s`} />
      </div>

      <div className="chart-card">
        <div className="chart-card-header">
          <h4>Questions asked to the AI, last 14 days</h4>
          <button className="btn-link" onClick={() => setShowTable((v) => !v)}>
            {showTable ? 'Show chart' : 'Show table'}
          </button>
        </div>
        {showTable ? (
          <table className="ticket-table compact">
            <thead>
              <tr><th>Day</th><th>Questions</th><th>Answered by AI</th><th>Escalated</th></tr>
            </thead>
            <tbody>
              {data.daily.map((d) => (
                <tr key={d.day}>
                  <td>{shortDay(d.day)}</td><td>{d.questions}</td><td>{d.questions - d.escalated}</td><td>{d.escalated}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <DailyChart days={data.daily} />
        )}
      </div>

      <div className="chart-card">
        <h4>Tickets by category</h4>
        {data.by_category.length ? <CategoryBars rows={data.by_category} /> : <p className="muted">No tickets yet.</p>}
      </div>
    </div>
  );
}
