import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownRight, ArrowUpRight, BriefcaseBusiness, CalendarDays, ChevronRight,
  CircleCheck, Clock3, LayoutGrid, ListFilter, Mail, Plus, Search, Target, TrendingUp, X,
} from 'lucide-react';
import { stages } from '../shared/stages.js';
import { ApplicationDialog } from './ApplicationDialog.jsx';
import { EmailImport } from './EmailImport.jsx';
import { PlacementQueue } from './PlacementQueue.jsx';
import { isSnoozed } from './queue.js';
import { api, dateText, dueLabel, isOverdue, sortActions, StageBadge } from './ui.jsx';
import './styles.css';

const nav = [
  ['overview', 'Overview', LayoutGrid],
  ['applications', 'Applications', BriefcaseBusiness],
  ['queue', 'Daily Queue', CalendarDays],
  ['import', 'Gmail', Mail],
];
const metricTypes = [
  ['Applications', BriefcaseBusiness, 'purple'],
  ['In progress', TrendingUp, 'blue'],
  ['Due in 7 days', Clock3, 'amber'],
  ['Offers', CircleCheck, 'green'],
];

function Sidebar({ view, navigate }) {
  return <aside className="sidebar">
    <button className="brand" onClick={() => navigate('overview')}>
      <span className="brand-icon"><Target size={22} /></span>
      <span>Placement<span className="brand-dot">.</span><small>Application tracker</small></span>
    </button>
    <nav aria-label="Main navigation">
      {nav.map(([key, label, Icon]) => <button key={key} onClick={() => navigate(key)}
        className={view === key ? 'active' : ''} aria-current={view === key ? 'page' : undefined}>
        <Icon size={18} /> <span>{label}</span>
      </button>)}
    </nav>
    <div className="sidebar-footer"><span className="workspace-dot" /> Personal workspace</div>
  </aside>;
}

function Hero({ actions, onOpen }) {
  const next = actions.find(row => !isOverdue(row.nextAction.dueAt));
  return <section className="hero" aria-labelledby="hero-heading">
    <div className="orbit-art" aria-hidden="true"><i /><i /><i /><i /><b /><span>✦</span></div>
    <div className="hero-content">
      <div className="hero-label"><span /> CAMPUS PLACEMENTS</div>
      <h1 id="hero-heading">Placement overview</h1>
      <p>Track applications, interviews, and deadlines in one place.</p>
      {next && <button className="hero-next" onClick={() => onOpen(next)}>
        <CalendarDays size={16} /> Next up: {next.company} <ArrowUpRight size={15} />
      </button>}
    </div>
  </section>;
}

function Metrics({ rows, actions, navigate, setStage }) {
  const counts = [
    rows.length,
    rows.filter(row => ['Assessment', 'Interview'].includes(row.stage)).length,
    actions.filter(row => {
      const delta = Date.parse(row.nextAction.dueAt) - Date.now();
      return delta >= 0 && delta <= 7 * 86400000;
    }).length,
    rows.filter(row => row.stage === 'Offer').length,
  ];
  return <section className="metrics" aria-label="Application counts">
    {metricTypes.map(([label, Icon, color], index) => <button className="metric" key={label}
      onClick={() => {
        setStage(['All', 'In progress', 'All', 'Offer'][index]);
        navigate(index === 2 ? 'queue' : 'applications', false);
      }}>
      <span className={`metric-icon ${color}`}><Icon size={18} /></span>
      <ArrowUpRight className="metric-link" size={15} aria-hidden="true" />
      <strong>{counts[index]}</strong><span>{label}</span>
    </button>)}
  </section>;
}

function ApplicationList({ rows, query, setQuery, stage, setStage, onOpen, onAdd }) {
  const search = query.trim().toLowerCase();
  const results = rows.filter(row =>
    (stage === 'All' || (stage === 'In progress' ? ['Assessment', 'Interview'].includes(row.stage) : row.stage === stage))
    && (!search || [row.company, row.role].some(value => value.toLowerCase().includes(search))));
  return <section className="panel applications" aria-labelledby="application-heading">
    <div className="panel-heading"><div><h2 id="application-heading">Applications</h2>
      <p>{rows.length === 1 ? '1 application' : `${rows.length} applications`} in your tracker</p></div></div>
    <div className="toolbar">
      <label className="search"><Search size={16} /><input aria-label="Search company or role"
        placeholder="Search company or role…" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button className="icon-button" type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
      </label>
      <label className="filter"><ListFilter size={16} /><select aria-label="Filter by stage" value={stage}
        onChange={event => setStage(event.target.value)}>
        {['All', 'In progress', ...stages].map(option => <option key={option} value={option}>{option === 'All' ? 'All stages' : option}</option>)}
      </select></label>
    </div>
    {results.length ? <div className="table-wrap"><table>
      <thead><tr><th scope="col">Company and role</th><th scope="col">Stage</th><th scope="col">Deadline</th></tr></thead>
      <tbody>{results.map(row => <tr key={row._id}>
        <td><button className="company" onClick={() => onOpen(row)}>
          <span className={`company-icon tone-${row.company.charCodeAt(0) % 5}`}>{row.company.slice(0, 1).toUpperCase()}</span>
          <span><strong>{row.company}</strong><small>{row.role}</small></span>
        </button></td>
        <td><StageBadge stage={row.stage} /></td>
        <td className="deadline-cell">
          {row.nextAction ? <span className={isOverdue(row.nextAction.dueAt) ? 'late' : ''}>{dueLabel(row.nextAction.dueAt)}</span> : '—'}
        </td>
      </tr>)}</tbody>
    </table></div> : <div className="empty"><BriefcaseBusiness size={25} />
      <strong>{rows.length ? 'No matching applications' : 'No applications yet'}</strong>
      {rows.length ? <button className="text-button" onClick={() => { setQuery(''); setStage('All'); }}>Clear filters</button>
        : <button className="text-button" onClick={onAdd}>Add your first application</button>}
    </div>}
  </section>;
}

function NextActions({ rows, onOpen, onView }) {
  const shown = rows.slice(0, 4);
  return <section className="panel deadlines" aria-labelledby="deadline-heading">
    <div className="panel-heading"><div><h2 id="deadline-heading">Next actions</h2>
      <p>Overdue first, then earliest due</p></div><span className="panel-icon"><CalendarDays size={18} /></span></div>
    {shown.length ? <ul>{shown.map(row => <li key={row._id}>
      <button className="action" onClick={() => onOpen(row)}>
        <span className={`action-icon ${isOverdue(row.nextAction.dueAt) ? 'action-late' : ''}`}>
          <Clock3 size={17} />
        </span>
        <span><strong>{row.nextAction.title}</strong><small>{row.company}</small>
          <small className={isOverdue(row.nextAction.dueAt) ? 'late' : ''}>{dueLabel(row.nextAction.dueAt)} · {dateText(row.nextAction.dueAt, true)}</small></span>
        <ChevronRight size={15} className="action-arrow" />
      </button>
    </li>)}</ul> : <div className="empty"><CalendarDays size={25} /><strong>No deadlines to track</strong></div>}
    <button className="deadlines-link" onClick={onView}>Open daily queue <ArrowDownRight size={16} /></button>
  </section>;
}

function App() {
  const [view, setView] = useState('overview');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState('All');
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now);

  async function load(signal) {
    setError('');
    try {
      setRows(await api('/applications', { signal }));
    } catch (failure) {
      if (failure.name !== 'AbortError') setError(failure.message);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const clock = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      controller.abort();
      clearInterval(clock);
    };
  }, []);

  function navigate(target, reset = true) {
    if (reset) {
      setQuery('');
      setStage('All');
    }
    setView(target);
    window.scrollTo(0, 0);
  }

  function sync(row) {
    setRows(current => {
      const list = current ?? [];
      return list.some(item => item._id === row._id)
        ? list.map(item => item._id === row._id ? row : item)
        : [row, ...list];
    });
  }

  const actions = sortActions(rows ?? []);
  const visibleActions = actions.filter(row => !isSnoozed(row.nextAction, now));
  const title = view === 'queue' ? 'Daily Placement Queue'
    : view === 'import' ? 'Import from Gmail' : nav.find(([key]) => key === view)[1];
  return <div className="layout">
    <Sidebar view={view} navigate={navigate} />
    <div className="workspace">
      <header className="topbar">
        <span className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /> <strong>{title}</strong></span>
        <button className="primary" onClick={() => setSelected({ mode: 'create' })} disabled={rows === null}><Plus size={18} /> New application</button>
      </header>
      <main>
        {view === 'overview' ? <Hero actions={visibleActions} onOpen={row => setSelected({ row })} />
          : <div className={`page-title ${view === 'queue' ? 'queue-title' : ''}`}><h1>{title}</h1>
            {view === 'applications' && <p>Manage your campus applications and track their progress.</p>}</div>}
        {notice && <div className="notice" role="status"><CircleCheck size={18} /> {notice}
          <button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16} /></button></div>}
        {error ? <div className="panel empty" role="alert"><strong>{error}</strong>
          <button className="text-button" onClick={() => load()}>Retry</button></div>
          : rows === null ? <div className="panel empty" role="status">Loading applications…</div>
            : <>
              {view === 'overview' && <Metrics rows={rows} actions={actions} navigate={navigate} setStage={setStage} />}
              {view === 'import'
                ? <EmailImport rows={rows} onRefresh={load} onSaved={(row, message) => {
                  sync(row);
                  setNotice(message);
                  navigate('applications');
                }} />
                : view === 'queue'
                ? <PlacementQueue actions={actions} now={now} onOpen={row => setSelected({ row })}
                  onSync={sync} onRefresh={load} onNotice={setNotice} />
                : <div className={view === 'overview' ? 'dashboard-grid' : 'full-grid'}>
                  <ApplicationList rows={rows} query={query} setQuery={setQuery} stage={stage}
                    setStage={setStage} onOpen={row => setSelected({ row })} onAdd={() => setSelected({ mode: 'create' })} />
                  {view === 'overview' && <NextActions rows={visibleActions} onOpen={row => setSelected({ row })}
                    onView={() => navigate('queue')} />}
                </div>}
            </>}
      </main>
    </div>
    {selected && <ApplicationDialog initialRow={selected.row} onClose={() => setSelected(null)}
      onSync={sync} onSaved={(row, message) => { sync(row); setNotice(message); }}
      onDeleted={id => {
        setRows(current => (current ?? []).filter(row => row._id !== id));
        setSelected(null);
        setNotice('Application deleted.');
      }} />}
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
