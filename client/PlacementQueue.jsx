import React, { useState } from 'react';
import { Check, Clock3 } from 'lucide-react';
import { api, dateText } from './ui.jsx';
import { groupTasks, isSnoozed } from './queue.js';

const sections = [
  ['overdue', 'Overdue', 'No overdue tasks.'],
  ['today', 'Due today', 'No more tasks due today.'],
  ['upcoming', 'Upcoming', 'No upcoming tasks.'],
];

export function PlacementQueue({ actions, now, onOpen, onSync, onRefresh, onNotice }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const groups = groupTasks(actions, now);

  async function changeTask(row, body) {
    setBusyId(row._id);
    setError('');
    onNotice('');
    try {
      const updated = await api(`/applications/${row._id}/next-action`, {
        method: 'PATCH',
        body: { ...body, revision: row.revision },
      });
      onSync(updated);
      onNotice(body.action === 'complete' ? 'Task marked done.' : `Task snoozed until ${dateText(body.until, true)}.`);
    } catch (failure) {
      if (failure.status === 409 || failure.status === 404) {
        await onRefresh();
        setError('This task changed. Review the updated queue before trying again.');
      } else {
        setError(failure.message);
      }
    } finally {
      setBusyId(null);
    }
  }

  function snooze(row, option) {
    const until = new Date();
    if (option === 'hour') until.setTime(+until + 3600000);
    else until.setHours(33, 0, 0, 0);
    changeTask(row, { action: 'snooze', until: until.toISOString() });
  }

  return <>
    {error && <p className="dialog-error queue-error" role="alert">{error}</p>}
    <div className="queue-grid">
      {sections.map(([key, label, empty]) => <section key={key} className="panel queue-panel" aria-labelledby={`queue-${key}`}>
        <div className="panel-heading">
          <h2 id={`queue-${key}`}>{label}</h2>
          <span className="queue-count" aria-label={`${groups[key].length} tasks`}>{groups[key].length}</span>
        </div>
        {groups[key].length === 0 ? <p className="queue-empty">{empty}</p> : <ul>
          {groups[key].map(row => {
            const action = row.nextAction;
            const snoozed = isSnoozed(action, now);
            return <li key={row._id}>
              <button className="queue-task" type="button" onClick={() => onOpen(row)}>
                <span className={`action-icon ${key === 'overdue' ? 'action-late' : ''}`}><Clock3 size={16} /></span>
                <span>
                  <strong>{action.title}</strong>
                  <small>{row.company} · {row.role}</small>
                  <small className={key === 'overdue' ? 'late' : ''}>Deadline {dateText(action.dueAt, true)}</small>
                  {snoozed && <small className="queue-snoozed">Snoozed until {dateText(action.snoozedUntil, true)}</small>}
                </span>
              </button>
              <div className="queue-controls" aria-busy={busyId === row._id}>
                <button className="secondary small" type="button" disabled={busyId !== null}
                  aria-label={`Mark done: ${action.title} at ${row.company}`}
                  onClick={() => changeTask(row, { action: 'complete' })}><Check size={15} /> Mark done</button>
                <select disabled={busyId !== null} value="" aria-label={`Snooze: ${action.title} at ${row.company}`}
                  onChange={event => snooze(row, event.target.value)}>
                  <option value="" disabled>Snooze</option>
                  <option value="hour">For 1 hour</option>
                  <option value="tomorrow">Until tomorrow at 9 a.m.</option>
                </select>
              </div>
            </li>;
          })}
        </ul>}
      </section>)}
    </div>
  </>;
}
