import assert from 'node:assert/strict';
import test from 'node:test';
import { changedDetails, editableDetails } from '../client/applicationEdit.js';

test('retrying a draft preserves fields changed in another tab', () => {
  const original = editableDetails({ company: 'Campus Labs', role: 'Intern', notes: 'Original notes' });
  const draft = { ...original, notes: 'My draft' };
  const latest = { ...original, company: 'Campus Labs India' };
  const rebased = { ...latest, ...changedDetails(original, draft, true) };

  assert.equal(rebased.company, 'Campus Labs India');
  assert.deepEqual(changedDetails(latest, rebased, true), { notes: 'My draft' });
});

test('an untouched next action stays together and final stages discard draft scheduling changes', () => {
  const original = editableDetails({
    nextAction: { title: 'Interview', dueAt: '2027-01-03T10:30:00Z' },
  });
  const revisedAction = { title: 'Rescheduled interview', dueAt: '2027-01-05T11:30' };
  const latest = { ...original, nextAction: revisedAction };
  const draft = { ...original, role: 'Engineering Intern' };
  assert.deepEqual({ ...latest, ...changedDetails(original, draft, true) }.nextAction, revisedAction);
  assert.deepEqual(
    changedDetails(original, { ...draft, nextAction: { ...original.nextAction, title: 'My interview' } }, false),
    { role: 'Engineering Intern' },
  );
});
