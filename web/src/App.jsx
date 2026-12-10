import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, API_URL } from './api.js';

const initialSession = () => {
  try { return JSON.parse(localStorage.getItem('triage-session') || 'null'); } catch { return null; }
};
const stamp = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const prettify = (value = '') => value.toLowerCase().replaceAll('_', ' ');

function Login({ onLogin }) {
  const [email, setEmail] = useState('manager@example.com');
  const [password, setPassword] = useState('Manager123!');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      if (result.user.role !== 'MANAGER') throw new Error('Use a manager account to open the triage console.');
      onLogin(result);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <main className="login-shell">
    <section className="login-card">
      <div className="brand-mark">F</div>
      <p className="eyebrow">FIELDNOTES / CONTROL ROOM</p>
      <h1>See the whole<br /><em>incident.</em></h1>
      <p className="muted intro">Review field reports, inspect the agent’s work, and make the call.</p>
      <form onSubmit={submit} className="login-form">
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="primary full" disabled={busy}>{busy ? 'Signing in…' : 'Enter triage console'} <span>↗</span></button>
      </form>
      <div className="demo-hint"><span className="status-dot" /> Local demo · manager@example.com</div>
    </section>
    <div className="login-art" aria-hidden="true"><div className="art-ring ring-one" /><div className="art-ring ring-two" /><div className="art-note">The field<br />is talking.</div><div className="art-caption">LIVE INTAKE<br />NO. 04 — 27</div></div>
  </main>;
}

function Trace({ logs }) {
  if (!logs?.length) return <div className="empty-trace">No agent actions yet. Run triage to see the investigation here.</div>;
  return <div className="trace-list">{logs.map((log, index) => <details className="trace-item" key={log.id} open={index === logs.length - 1}>
    <summary><span className="trace-index">0{index + 1}</span><span className="trace-name">{log.toolName.replaceAll('_', ' ')}</span><span className="trace-time">{stamp(log.createdAt)}</span><span className="chevron">⌄</span></summary>
    <div className="trace-body"><div><label>INPUT</label><pre>{JSON.stringify(log.toolInput, null, 2)}</pre></div><div><label>OUTPUT</label><pre>{JSON.stringify(log.toolOutput, null, 2)}</pre></div></div>
  </details>)}</div>;
}

function TicketPhoto({ ticket, token }) {
  const [source, setSource] = useState('');
  useEffect(() => {
    if (!ticket.imageUrl) return undefined;
    const controller = new AbortController();
    let objectUrl = '';
    setSource('');
    fetch(`${API_URL}${ticket.imageUrl}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Could not load attachment'); return response.blob(); })
      .then((blob) => { objectUrl = URL.createObjectURL(blob); setSource(objectUrl); })
      .catch(() => {});
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [ticket.id, ticket.imageUrl, token]);
  return <button className="ticket-photo" type="button" onClick={() => source && window.open(source, '_blank', 'noopener')} disabled={!source} aria-label={`View attachment for ${ticket.title}`}>
    {source ? <><img src={source} alt={`Attachment for ${ticket.title}`} /><span>VIEW ATTACHMENT ↗</span></> : <span>LOADING PHOTO…</span>}
  </button>;
}

function TicketCard({ ticket, token, refresh, notify }) {
  const [busy, setBusy] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  async function triage() {
    setBusy(true);
    try { await api(`/api/tickets/${ticket.id}/triage`, { token, method: 'POST' }); notify('Agent investigation staged for manager review.'); await refresh(); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  }
  async function decision(status, priority) {
    setBusy(true);
    try { await api(`/api/tickets/${ticket.id}/approve`, { token, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, priority }) }); notify(status === 'RESOLVED' ? 'Incident marked resolved.' : 'Recommendation approved.'); await refresh(); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  }
  const needsDecision = ticket.status === 'TRIAGED' && !ticket.managerReviewedAt;
  const approved = ticket.status === 'TRIAGED' && Boolean(ticket.managerReviewedAt);
  return <article className="ticket-card">
    <div className="ticket-topline"><span className={`status-pill ${ticket.status.toLowerCase()}`}><i />{prettify(ticket.status)}</span><span className={`priority-pill ${ticket.priority.toLowerCase()}`}>{ticket.proposedPriority && needsDecision ? `proposed ${ticket.proposedPriority}` : ticket.priority}</span><span className="ticket-date">{stamp(ticket.createdAt)}</span></div>
    <div className="ticket-content">
      <div className="ticket-copy"><div className="ticket-byline"><span className="avatar">{(ticket.reporterName || 'R').slice(0, 1).toUpperCase()}</span><span>{ticket.reporterName || 'Field reporter'} <b>·</b> {ticket.reporterId?.slice(0, 8) || 'report'}</span></div>
        <h2>{ticket.title}</h2><p>{ticket.description}</p>
        {ticket.agentSummary && <div className="agent-summary"><span className="sparkle">✳</span><div><label>AGENT SUMMARY</label><p>{ticket.agentSummary}{ticket.isDuplicate ? <strong> · Possible duplicate</strong> : null}</p></div></div>}
      </div>
      {ticket.imageUrl && <TicketPhoto ticket={ticket} token={token} />}
    </div>
    <div className="ticket-footer"><button className="trace-toggle" onClick={() => setTraceOpen((open) => !open)}><span className="trace-icon">⌘</span>{traceOpen ? 'Hide agent trace' : `Agent trace · ${ticket.agentLogs?.length || 0} steps`}<span className="tiny-chevron">{traceOpen ? '−' : '+'}</span></button>
      <div className="ticket-actions">
        {ticket.status === 'OPEN' && <button className="primary" disabled={busy} onClick={triage}>{busy ? 'Investigating…' : 'Run AI triage'} <span>✳</span></button>}
        {needsDecision && <><button className="secondary" disabled={busy} onClick={() => decision('TRIAGED', ticket.proposedPriority || ticket.priority)}>Approve</button><button className="escalate" disabled={busy} onClick={() => decision('TRIAGED', 'HIGH')}>Approve &amp; Escalate ↑</button><button className="quiet" disabled={busy} onClick={() => decision('RESOLVED', ticket.proposedPriority || ticket.priority)}>Resolve</button></>}
        {approved && <><span className="resolved-label">✓ Manager reviewed · {ticket.priority}</span><button className="quiet" disabled={busy} onClick={() => decision('RESOLVED', ticket.priority)}>Resolve</button></>}
        {ticket.status === 'RESOLVED' && <span className="resolved-label">✓ Reviewed & resolved</span>}
      </div>
    </div>
    {traceOpen && <Trace logs={ticket.agentLogs} />}
  </article>;
}

function Dashboard({ session, onLogout }) {
  const [tickets, setTickets] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const refresh = useCallback(async () => {
    try { const result = await api('/api/tickets', { token: session.token }); setTickets(result.tickets); setError(''); }
    catch (err) { setError(err.message); }
  }, [session.token]);
  useEffect(() => { refresh(); const timer = setInterval(refresh, 5000); return () => clearInterval(timer); }, [refresh]);
  const notify = (message, isError = false) => { setToast({ message, isError }); window.setTimeout(() => setToast(null), 3400); };
  const filtered = useMemo(() => tickets.filter((ticket) => (statusFilter === 'ALL' || ticket.status === statusFilter) && `${ticket.title} ${ticket.description} ${ticket.reporterName}`.toLowerCase().includes(search.toLowerCase())), [tickets, search, statusFilter]);
  const counts = useMemo(() => ({ all: tickets.length, open: tickets.filter((t) => t.status === 'OPEN').length, review: tickets.filter((t) => t.status === 'TRIAGED').length, resolved: tickets.filter((t) => t.status === 'RESOLVED').length }), [tickets]);
  return <div className="app-shell">
    <aside className="rail"><div className="rail-logo">F</div><div className="rail-line" /><div className="rail-active">⌘</div><div className="rail-spacer" /><button className="rail-user" title="Sign out" onClick={onLogout}>{session.user.displayName?.slice(0, 1) || 'M'}</button></aside>
    <main className="main-panel">
      <header className="topbar"><div className="crumb">WORKSPACE <span>/</span> INCIDENTS</div><div className="top-actions"><span className="live-indicator"><i /> LIVE FEED</span><span className="top-divider" /><span className="manager-name">{session.user.displayName || 'Manager'}</span><button className="logout" onClick={onLogout}>Sign out ↗</button></div></header>
      <div className="content-wrap"><section className="page-heading"><div><p className="eyebrow">FIELD OPERATIONS / MANAGER REVIEW</p><h1>Incident <em>desk.</em></h1><p className="muted">A clear view of what’s happening out there.</p></div><div className="heading-stamp"><span>INCOMING SIGNALS</span><b>{String(counts.all).padStart(2, '0')}</b><small>LAST SYNC · JUST NOW</small></div></section>
        <section className="stats-row"><div className="stat-card"><span>ALL REPORTS</span><strong>{counts.all.toString().padStart(2, '0')}</strong><small>across the field</small></div><div className="stat-card"><span>NEEDS TRIAGE</span><strong className="stat-open">{counts.open.toString().padStart(2, '0')}</strong><small>waiting on agent</small></div><div className="stat-card"><span>YOUR REVIEW</span><strong className="stat-review">{counts.review.toString().padStart(2, '0')}</strong><small>awaiting a decision</small></div><div className="stat-card"><span>RESOLVED</span><strong className="stat-done">{counts.resolved.toString().padStart(2, '0')}</strong><small>closed out</small></div></section>
        <section className="queue-section"><div className="queue-heading"><div><p className="eyebrow">FIELD INBOX <span className="count-badge">{counts.all}</span></p><h2>Recent reports</h2></div><div className="queue-tools"><label className="search-box"><span>⌕</span><input placeholder="Search reports" value={search} onChange={(e) => setSearch(e.target.value)} /></label><select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="ALL">All statuses</option><option value="OPEN">Open</option><option value="TRIAGED">Needs review</option><option value="RESOLVED">Resolved</option></select></div></div>
          {error && <div className="banner-error">{error} <button onClick={refresh}>Retry</button></div>}
          {!filtered.length ? <div className="empty-state"><div className="empty-orbit">✳</div><h3>{tickets.length ? 'No reports match this view.' : 'Quiet out there.'}</h3><p>{tickets.length ? 'Try another status or search term.' : 'New field reports will show up here automatically.'}</p></div> : <div className="ticket-list">{filtered.map((ticket) => <TicketCard key={ticket.id} ticket={ticket} token={session.token} refresh={refresh} notify={notify} />)}</div>}
        </section>
      </div>
    </main>
    {toast && <div className={`toast ${toast.isError ? 'toast-error' : ''}`}>{toast.isError ? '!' : '✓'} {toast.message}</div>}
  </div>;
}

export default function App() {
  const [session, setSession] = useState(initialSession);
  function login(result) { localStorage.setItem('triage-session', JSON.stringify(result)); setSession(result); }
  function logout() { localStorage.removeItem('triage-session'); setSession(null); }
  if (!session) return <Login onLogin={login} />;
  if (session.user?.role !== 'MANAGER') { logout(); return <Login onLogin={login} />; }
  return <Dashboard session={session} onLogout={logout} />;
}
