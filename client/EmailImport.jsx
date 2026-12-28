import React, { useEffect, useState } from 'react';
import { nextStages, stages, terminalStages } from '../shared/stages.js';
import { editableDetails } from './applicationEdit.js';
import { creationFromReview, draftFromEmail, parsePastedEmail } from './emailDraft.js';
import { gmailReadScope, loadGoogleIdentity, readGmail, searchGmail } from './gmail.js';
import { api } from './ui.jsx';

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();

export function EmailImport({ rows, onRefresh, onSaved }) {
  const [oauth, setOauth] = useState(null);
  const [token, setToken] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [pasted, setPasted] = useState('');
  const [draft, setDraft] = useState(null);
  const [mode, setMode] = useState('create');
  const [applicationId, setApplicationId] = useState('');
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const application = rows.find(row => row._id === applicationId);
  const destinations = application ? nextStages(application.stage) : [];

  useEffect(() => {
    if (!googleClientId) return;
    let active = true;
    loadGoogleIdentity().then(
      identity => { if (active) setOauth(identity); },
      failure => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, []);

  function connect() {
    setError('');
    oauth.initTokenClient({
      client_id: googleClientId,
      scope: gmailReadScope,
      include_granted_scopes: false,
      callback(response) {
        if (response.access_token && oauth.hasGrantedAllScopes(response, gmailReadScope)) setToken(response.access_token);
        else setError('Gmail read access is required to choose an email. You can paste it instead.');
      },
      error_callback() { setError('Gmail connection did not complete. Try again or paste the email.'); },
    }).requestAccessToken();
  }

  function disconnect() {
    setToken('');
    setResults(null);
  }

  async function run(operation) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (failure) {
      if (failure.expired) disconnect();
      if (failure.status === 409) await onRefresh();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function review(email) {
    const suggested = draftFromEmail(email);
    const details = editableDetails(suggested);
    const match = rows.find(row => row.company.toLowerCase() === suggested.company.toLowerCase()
      && row.role.toLowerCase() === suggested.role.toLowerCase());
    const canAdvance = match && nextStages(match.stage).includes(suggested.stage);
    setDraft({ ...suggested, ...details.nextAction, subject: email.subject, from: email.from });
    setMode(canAdvance ? 'update' : 'create');
    setApplicationId(match?._id ?? '');
    setTarget(canAdvance ? suggested.stage : '');
    setError('');
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    run(async () => {
      if (mode === 'create') {
        const row = await api('/applications', { method: 'POST', body: creationFromReview(draft) });
        onSaved(row, 'Application imported.');
      } else {
        if (!application || !destinations.includes(target)) throw new Error('Choose an application and a valid next stage.');
        const row = await api(`/applications/${application._id}/stage`, {
          method: 'PATCH', body: { revision: application.revision, stage: target },
        });
        onSaved(row, 'Application stage updated.');
      }
    });
  }

  function field(key) {
    return { value: draft[key], disabled: busy, onChange: event => setDraft({ ...draft, [key]: event.target.value }) };
  }

  return <div className="import-workspace">
    {error && <p className="dialog-error import-error" role="alert">{error}</p>}
    {draft ? <section className="panel import-panel" aria-labelledby="import-review-heading">
      <div className="panel-heading"><div><h2 id="import-review-heading">Review draft</h2>
        <p>Confirm the details from the email before saving.</p></div>
        <button className="text-button" type="button" disabled={busy} onClick={() => { setDraft(null); setError(''); }}>Back to email</button>
      </div>
      {(draft.subject || draft.from) && <div className="import-source">
        {draft.subject && <strong>{draft.subject}</strong>}{draft.from && <small>{draft.from}</small>}
      </div>}
      <form className="dialog-form" onSubmit={submit}>
        <label>Save as<select value={mode} disabled={busy} onChange={event => setMode(event.target.value)}>
          <option value="create">New application</option><option value="update" disabled={!rows.length}>Stage update</option>
        </select></label>
        {mode === 'create' ? <>
          <label>Company<input required maxLength={80} {...field('company')} /></label>
          <label>Role<input required maxLength={100} {...field('role')} /></label>
          <label>Stage<select {...field('stage')}>{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label>
          {!terminalStages.includes(draft.stage) && <>
            <label>Next action <small>Optional</small><input maxLength={100} {...field('title')} /></label>
            <label>Deadline <small>Local time</small><input type="datetime-local" {...field('dueAt')} /></label>
          </>}
        </> : <>
          <label>Application<select required value={applicationId} disabled={busy} onChange={event => {
            const id = event.target.value;
            const row = rows.find(item => item._id === id);
            setApplicationId(id);
            setTarget(row && nextStages(row.stage).includes(draft.stage) ? draft.stage : '');
          }}>
            <option value="">Choose an application</option>
            {rows.map(row => <option key={row._id} value={row._id}>{row.company} · {row.role} ({row.stage})</option>)}
          </select></label>
          <label>New stage<select required value={target} disabled={busy || !destinations.length} onChange={event => setTarget(event.target.value)}>
            <option value="">Choose a stage</option>
            {destinations.map(stage => <option key={stage}>{stage}</option>)}
          </select></label>
          {application && !destinations.length && <p className="import-hint">This application is already in a final stage.</p>}
          {application?.nextAction && terminalStages.includes(target) && <p className="import-hint">Moving to {target} clears the current next action.</p>}
        </>}
        <div className="import-submit"><button className="primary" disabled={busy || (mode === 'update' && !destinations.includes(target))}>
          {busy ? 'Saving…' : mode === 'create' ? 'Save application' : 'Save stage update'}
        </button></div>
      </form>
    </section> : <>
      {googleClientId && <section className="panel import-panel" aria-labelledby="gmail-heading">
        <div className="panel-heading"><div><h2 id="gmail-heading">Choose a Gmail message</h2>
          <p>Search by sender, company, or subject.</p></div>
          {token ? <button className="text-button" type="button" disabled={busy} onClick={disconnect}>Disconnect</button>
            : <button className="secondary" type="button" disabled={!oauth} onClick={connect}>Connect Gmail</button>}
        </div>
        {token && <>
          <form className="dialog-form" onSubmit={event => {
            event.preventDefault();
            if (!busy && query.trim()) run(async () => setResults(await searchGmail(token, query.trim())));
          }}>
            <label>Gmail search<input required value={query} onChange={event => setQuery(event.target.value)} placeholder="e.g. subject:assessment" /></label>
            <div className="import-submit"><button className="secondary" disabled={busy}>Search Gmail</button></div>
          </form>
          {results && <div className="import-results">
            {results.matches.length === 0 && <p className="import-hint">No matching emails.</p>}
            {results.matches.map(message => <button className="import-message" key={message.id} type="button" disabled={busy}
              onClick={() => run(async () => review(await readGmail(token, message.id)))}>
              <strong>{message.subject || '(No subject)'}</strong><small>{message.from}</small>
            </button>)}
            {results.more && <p className="import-hint">Showing the first 10 matches. Narrow your search to see other results.</p>}
          </div>}
        </>}
      </section>}
      <section className="panel import-panel" aria-labelledby="paste-email-heading">
        <div className="panel-heading"><div><h2 id="paste-email-heading">Paste a recruiter email</h2>
          <p>Include the subject and sender if you have them.</p></div></div>
        <form className="dialog-form" onSubmit={event => {
          event.preventDefault();
          if (pasted.trim()) review(parsePastedEmail(pasted));
        }}>
          <label>Email text<textarea required rows={8} value={pasted} onChange={event => setPasted(event.target.value)} /></label>
          <div className="import-submit"><button className="primary" disabled={busy || !pasted.trim()}>Create draft</button></div>
        </form>
      </section>
    </>}
  </div>;
}
