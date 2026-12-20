import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AI_URL, apiFetch } from '../api';
import { formatDate } from '../format';

/** Admin: manage the PDFs the AI answers from (stored in the FAISS index). */
export default function KnowledgeBase() {
  const [docs, setDocs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setDocs(await apiFetch(`${AI_URL}/api/documents`));
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const upload = async (e) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return setMessage({ type: 'error', text: 'PDF must be under 10 MB.' });
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await apiFetch(`${AI_URL}/api/ingest`, { method: 'POST', body: form });
      setMessage({ type: 'success', text: `${res.message} (${res.total_chunks_added} chunks)` });
      fileRef.current.value = '';
      load();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (source) => {
    if (!window.confirm(`Remove "${source}" from the knowledge base? The AI will stop using it.`)) return;
    try {
      await apiFetch(`${AI_URL}/api/documents/${encodeURIComponent(source)}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="kb">
      <form className="chart-card kb-upload" onSubmit={upload}>
        <h4>Add a document</h4>
        <p className="muted small">PDF only, up to 10 MB. Uploading a file with the same name replaces it.</p>
        <div className="kb-upload-row">
          <input type="file" accept="application/pdf,.pdf" ref={fileRef} aria-label="PDF file" />
          <button className="btn-primary btn-inline" disabled={busy}>{busy ? 'Indexing…' : 'Upload'}</button>
        </div>
        {message.text && (
          <div className={message.type === 'error' ? 'error-banner' : 'status-banner success'}>{message.text}</div>
        )}
      </form>

      <div className="table-card">
        <table className="ticket-table">
          <thead>
            <tr><th>Document</th><th>Chunks</th><th>Uploaded</th><th /></tr>
          </thead>
          <tbody>
            {docs.length === 0 ? (
              <tr><td colSpan={4} className="muted">No documents. The AI will escalate every question.</td></tr>
            ) : (
              docs.map((d) => (
                <tr key={d.source}>
                  <td>{d.source}</td>
                  <td>{d.chunks}</td>
                  <td>{formatDate(d.uploaded_at)}</td>
                  <td><button className="btn-link danger" onClick={() => remove(d.source)}>Remove</button></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
