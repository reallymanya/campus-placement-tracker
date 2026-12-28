import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, BriefcaseBusiness, Check, Clock3, Pencil, Trash2, X } from 'lucide-react';
import { nextStages, stages, terminalStages } from '../shared/stages.js';
import { api, dateText, StageBadge } from './ui.jsx';

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

function localInput(date) {
  if (!date) return '';
  const input = new Date(date);
  return new Date(+input - input.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function ApplicationForm({ row, onSubmit }) {
  const [stage, setStage] = useState(row?.stage ?? 'Applied');
  const canSchedule = !terminalStages.includes(stage);
  return <form id="application-form" className="dialog-form" onSubmit={onSubmit}>
    <label>Company<input name="company" required maxLength={80} defaultValue={row?.company} placeholder="e.g. Frigga Cloud" /></label>
    <label>Role<input name="role" required maxLength={100} defaultValue={row?.role} placeholder="e.g. Software Developer Intern" /></label>
    {!row && <label>Stage<select name="stage" value={stage} onChange={event => setStage(event.target.value)}>
      {stages.map(value => <option key={value}>{value}</option>)}
    </select></label>}
    {canSchedule && <>
      <label>Next action <small>Optional</small><input name="action" maxLength={100}
        defaultValue={row?.nextAction?.title} placeholder="e.g. Submit assessment" /></label>
      <label>Deadline <small>{localZone}</small><input name="dueAt" type="datetime-local" defaultValue={localInput(row?.nextAction?.dueAt)} /></label>
    </>}
    <label>Notes <small>Optional</small><textarea name="notes" maxLength={1500} defaultValue={row?.notes} rows={3} /></label>
  </form>;
}

export function ApplicationDialog({ initialRow, onClose, onSync, onSaved, onDeleted }) {
  const [row, setRow] = useState(initialRow);
  const [mode, setMode] = useState(initialRow ? 'view' : 'create');
  const [chosenStage, setChosenStage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const editing = mode === 'edit' || mode === 'create';
  const base = row ? `/applications/${row._id}` : '/applications';

  function changeMode(next) {
    setMode(next);
    setError('');
    setConflict(false);
  }

  async function perform(operation, onSuccess) {
    setError('');
    setBusy(true);
    try {
      onSuccess(await operation());
    } catch (failure) {
      const fieldDetail = failure.details?.[0];
      setError(fieldDetail
        ? `${failure.message} ${fieldDetail.field ? `${fieldDetail.field}: ` : ''}${fieldDetail.message}`
        : failure.message);
      if (failure.status === 409) {
        try {
          const latest = await api(base);
          setRow(latest);
          setChosenStage('');
          onSync(latest);
          if (mode === 'edit') setConflict(true);
          if (mode === 'delete') setMode('view');
        } catch (refreshError) {
          if (refreshError.status === 404) {
            setError('This application was deleted. Close this window and reload the tracker.');
          } else {
            setError('Could not load the latest version. Close and reopen this application before retrying.');
          }
        }
      }
    } finally {
      setBusy(false);
    }
  }

  function saved(updated, message) {
    setRow(updated);
    setChosenStage('');
    setMode('view');
    setConflict(false);
    onSaved(updated, message);
  }

  function submit(event) {
    event.preventDefault();
    if (conflict) return;
    const values = new FormData(event.currentTarget);
    const title = values.get('action')?.trim();
    const date = values.get('dueAt');
    if (Boolean(title) !== Boolean(date)) {
      setError('Enter both a next action and a deadline, or leave both empty.');
      return;
    }
    const body = {
      company: values.get('company'), role: values.get('role'), notes: values.get('notes'),
      nextAction: title ? { title, dueAt: new Date(date).toISOString() } : null,
    };
    if (row) body.revision = row.revision;
    else body.stage = values.get('stage');
    perform(() => api(base, { method: row ? 'PATCH' : 'POST', body }),
      next => saved(next, row ? 'Application updated.' : 'Application added.'));
  }

  function updateStage(event) {
    event.preventDefault();
    if (!chosenStage) return;
    perform(() => api(`${base}/stage`, {
      method: 'PATCH', body: { revision: row.revision, stage: chosenStage },
    }), next => saved(next, `Moved to ${next.stage}.`));
  }

  function remove() {
    perform(() => api(base, { method: 'DELETE', body: { revision: row.revision } }), () => onDeleted(row._id));
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="overlay" />
      <Dialog.Content className="dialog" onCloseAutoFocus={event => {
        const active = document.querySelector('.topbar .primary');
        if (!document.contains(document.activeElement) || document.activeElement === document.body) {
          event.preventDefault();
          active?.focus();
        }
      }}>
        <div className="dialog-heading">
          <span className="metric-icon purple"><BriefcaseBusiness size={20} /></span>
          <Dialog.Close asChild><button className="icon-button" aria-label="Close application" disabled={busy}><X size={20} /></button></Dialog.Close>
          <Dialog.Title>{mode === 'create' ? 'New application' : mode === 'edit' ? 'Edit application' : row.company}</Dialog.Title>
          <Dialog.Description>{mode === 'create' ? 'Add a company and role to your placement tracker.' : row.role}</Dialog.Description>
        </div>

        {error && <div className="dialog-error" role="alert">{error}</div>}

        {editing ? <>
          {conflict && <div className="conflict-review">
            <strong>Latest saved version</strong>
            <p>{row.company} · {row.role} · {row.stage}</p>
            {row.nextAction && <p>{row.nextAction.title} · {dateText(row.nextAction.dueAt, true)}</p>}
            {row.notes && <p>{row.notes}</p>}
            <div className="inline-actions">
              <button className="secondary small" onClick={() => {
                setFormVersion(value => value + 1);
                setConflict(false);
                setError('');
              }}>Use latest details</button>
              <button className="text-button" onClick={() => { setConflict(false); setError(''); }}>Keep my draft</button>
            </div>
          </div>}
          <ApplicationForm key={formVersion} row={row} onSubmit={submit} />
          <div className="dialog-footer">
            {row ? <button className="secondary" disabled={busy} onClick={() => changeMode('view')}>Cancel</button>
              : <Dialog.Close asChild><button className="secondary" disabled={busy}>Cancel</button></Dialog.Close>}
            <button className="primary" type="submit" form="application-form" disabled={busy || conflict}><Check size={17} />
              {busy ? 'Saving…' : row ? 'Save changes' : 'Add application'}
            </button>
          </div>
        </> : mode === 'delete' ? <div className="dialog-body">
          <p>Delete this application and its stage history?</p>
          <div className="inline-actions"><button className="secondary" disabled={busy} onClick={() => changeMode('view')}>Cancel</button>
            <button className="danger" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete application'}</button></div>
        </div> : <div className="dialog-body">
          <div className="detail-top"><StageBadge stage={row.stage} />
            <button className="secondary small" onClick={() => changeMode('edit')} disabled={busy}><Pencil size={14} /> Edit details</button></div>
          <div className="detail-action"><Clock3 size={18} /><div>
            <strong>{row.nextAction?.title ?? 'No next action scheduled'}</strong>
            {row.nextAction && <small>{dateText(row.nextAction.dueAt, true)}</small>}
          </div></div>
          {row.notes && <div className="notes"><h3>Notes</h3><p>{row.notes}</p></div>}
          {nextStages(row.stage).length > 0 && <form className="advance" onSubmit={updateStage}>
            <label>Move to stage<select value={chosenStage} onChange={event => setChosenStage(event.target.value)} required>
              <option value="">Select stage</option>
              {nextStages(row.stage).map(value => <option key={value}>{value}</option>)}
            </select></label>
            <button className="primary" disabled={busy || !chosenStage}>Update <ArrowRight size={16} /></button>
          </form>}
          <section className="history"><h3>Stage history</h3><ol>
            {[...row.history].reverse().map((entry, index) => <li key={`${entry.at}-${index}`}>
              <span className="history-marker" /><div><strong>{entry.from ? `${entry.from} → ${entry.to}` : `Added as ${entry.to}`}</strong>
                <small>{dateText(entry.at, true)}</small></div>
            </li>)}
          </ol></section>
          <button className="text-button remove" onClick={() => changeMode('delete')} disabled={busy}><Trash2 size={15} /> Delete application</button>
        </div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
