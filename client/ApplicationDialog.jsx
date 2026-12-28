import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, BriefcaseBusiness, Check, Clock3, Pencil, Plus, Trash2, X } from 'lucide-react';
import { nextStages, stages, terminalStages } from '../shared/stages.js';
import { api, dateText, StageBadge } from './ui.jsx';
import { changedDetails, editableDetails } from './applicationEdit.js';
import { isSnoozed } from './queue.js';

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

function ApplicationForm({ creating, stage, setStage, draft, setDraft, onSubmit }) {
  const canSchedule = !terminalStages.includes(stage);
  function field(key) {
    return { value: draft[key], onChange: event => setDraft({ ...draft, [key]: event.target.value }) };
  }
  function actionField(key) {
    return {
      value: draft.nextAction[key],
      onChange: event => setDraft({ ...draft, nextAction: { ...draft.nextAction, [key]: event.target.value } }),
    };
  }
  return <form id="application-form" className="dialog-form" onSubmit={onSubmit}>
    <label>Company<input name="company" required maxLength={80} {...field('company')} placeholder="e.g. Frigga Cloud" /></label>
    <label>Role<input name="role" required maxLength={100} {...field('role')} placeholder="e.g. Software Developer Intern" /></label>
    {creating && <label>Stage<select name="stage" value={stage} onChange={event => setStage(event.target.value)}>
      {stages.map(value => <option key={value}>{value}</option>)}
    </select></label>}
    {canSchedule && <>
      <label>Next action <small>Optional</small><input name="action" maxLength={100}
        {...actionField('title')} placeholder="e.g. Submit assessment" /></label>
      <label>Deadline <small>{localZone}</small><input name="dueAt" type="datetime-local" {...actionField('dueAt')} /></label>
    </>}
    <label>Notes <small>Optional</small><textarea name="notes" maxLength={1500} {...field('notes')} rows={3} /></label>
  </form>;
}

export function ApplicationDialog({ initialRow, onClose, onSync, onSaved, onDeleted }) {
  const [row, setRow] = useState(initialRow);
  const [mode, setMode] = useState(initialRow ? 'view' : 'create');
  const [chosenStage, setChosenStage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [editBase, setEditBase] = useState(initialRow);
  const [draft, setDraft] = useState(() => editableDetails(initialRow));
  const [createStage, setCreateStage] = useState('Applied');
  const [prepTitle, setPrepTitle] = useState('');
  const prepItems = row?.prepChecklist ?? [];
  const editing = mode === 'edit' || mode === 'create';
  const base = row ? `/applications/${row._id}` : '/applications';

  function changeMode(next) {
    if (next === 'edit') {
      setEditBase(row);
      setDraft(editableDetails(row));
    }
    setMode(next);
    setError('');
    setConflict(false);
  }

  function resolveConflict(keepDraft) {
    const latest = editableDetails(row);
    const changes = keepDraft
      ? changedDetails(editableDetails(editBase), draft, !terminalStages.includes(row.stage))
      : {};
    setDraft({ ...latest, ...changes });
    setEditBase(row);
    setConflict(false);
    setError('');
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
    if (busy || conflict) return;
    const stage = row ? editBase.stage : createStage;
    const canSchedule = !terminalStages.includes(stage);
    const baseline = editableDetails(editBase);
    const details = row ? changedDetails(baseline, draft, canSchedule) : draft;
    const { nextAction, ...fields } = details;
    const body = { ...fields };
    if (nextAction) {
      const title = canSchedule ? nextAction.title.trim() : '';
      const date = canSchedule ? nextAction.dueAt : '';
      const deadline = date && (row && date === baseline.nextAction.dueAt
        ? new Date(editBase.nextAction.dueAt) : new Date(date));
      if (Boolean(title) !== Boolean(date) || (deadline && !Number.isFinite(+deadline))) {
        setError('Enter both a next action and a valid deadline, or leave both empty.');
        return;
      }
      body.nextAction = title ? { title, dueAt: deadline.toISOString() } : null;
    }
    if (row && !Object.keys(body).length) {
      changeMode('view');
      return;
    }
    if (row) body.revision = row.revision;
    else body.stage = createStage;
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

  function addPrepItem(event) {
    event.preventDefault();
    const title = prepTitle.trim();
    if (busy || !title) return;
    perform(() => api(`${base}/prep-checklist`, {
      method: 'POST', body: { revision: row.revision, title },
    }), updated => {
      setRow(updated);
      onSync(updated);
      setPrepTitle('');
    });
  }

  function togglePrepItem(item, done) {
    if (busy) return;
    perform(() => api(`${base}/prep-checklist/${item._id}`, {
      method: 'PATCH', body: { revision: row.revision, done },
    }), updated => {
      setRow(updated);
      onSync(updated);
    });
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
              <button className="secondary small" onClick={() => resolveConflict(false)}>Use latest details</button>
              <button className="text-button" onClick={() => resolveConflict(true)}>Keep my draft</button>
            </div>
          </div>}
          <ApplicationForm creating={!row} stage={editBase?.stage ?? createStage} setStage={setCreateStage}
            draft={draft} setDraft={setDraft} onSubmit={submit} />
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
            {row.nextAction && isSnoozed(row.nextAction, Date.now()) &&
              <small>Snoozed until {dateText(row.nextAction.snoozedUntil, true)}</small>}
          </div></div>
          {row.notes && <div className="notes"><h3>Notes</h3><p>{row.notes}</p></div>}
          <section className="prep-checklist" aria-labelledby="prep-heading">
            <div className="prep-heading">
              <h3 id="prep-heading">Interview prep</h3>
              <small role="status">{prepItems.filter(item => item.done).length} of {prepItems.length} done</small>
            </div>
            {prepItems.length > 0 && <ul>
              {prepItems.map(item => <li key={item._id}>
                <label className={item.done ? 'prep-done' : undefined}>
                  <input type="checkbox" checked={item.done} disabled={busy}
                    onChange={event => togglePrepItem(item, event.target.checked)} />
                  <span>{item.title}</span>
                </label>
              </li>)}
            </ul>}
            <form className="prep-add" onSubmit={addPrepItem}>
              <input aria-label="New interview prep item" placeholder="e.g. Practise SQL joins"
                value={prepTitle} onChange={event => setPrepTitle(event.target.value)} required maxLength={160} readOnly={busy} />
              <button className="secondary small" disabled={busy || !prepTitle.trim()}><Plus size={15} /> Add item</button>
            </form>
          </section>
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
