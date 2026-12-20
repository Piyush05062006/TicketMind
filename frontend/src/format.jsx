export const formatDate = (d) =>
  d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export const STATUS_LABEL = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };

export const StatusBadge = ({ status }) => (
  <span className={`badge status-${status || 'open'}`}>{STATUS_LABEL[status] || 'Open'}</span>
);

export const PriorityBadge = ({ priority }) =>
  priority ? <span className={`badge priority-${priority}`}>{priority}</span> : null;
