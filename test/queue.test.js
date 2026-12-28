import assert from 'node:assert/strict';
import test from 'node:test';
import { groupTasks } from '../client/queue.js';

function task(id, dueAt, snoozedUntil) {
  return { _id: id, nextAction: { dueAt: dueAt.toISOString(), snoozedUntil: snoozedUntil?.toISOString() } };
}

test('queue groups tasks by local midnight and sorts each group by urgency', () => {
  const now = new Date(2027, 0, 9, 12);
  const endOfToday = new Date(2027, 0, 9, 23, 59);
  const tomorrow = new Date(2027, 0, 10);
  const older = task('older', new Date(2027, 0, 8, 18));
  const overdueToday = task('overdueToday', new Date(2027, 0, 9, 9));
  const dueNow = task('dueNow', now);
  const laterToday = task('laterToday', endOfToday);
  const future = task('future', tomorrow);
  assert.deepEqual(groupTasks([future, laterToday, dueNow, overdueToday, older], +now), {
    overdue: [older, overdueToday],
    today: [dueNow, laterToday],
    upcoming: [future],
  });
});

test('snoozing temporarily moves an overdue task to Upcoming without changing its deadline', () => {
  const now = new Date(2027, 0, 9, 12);
  const resumes = new Date(2027, 0, 9, 13);
  const snoozed = task('snoozed', new Date(2027, 0, 9, 9), resumes);
  assert.deepEqual(groupTasks([snoozed], +now), { overdue: [], today: [], upcoming: [snoozed] });
  assert.deepEqual(groupTasks([snoozed], +resumes), { overdue: [snoozed], today: [], upcoming: [] });
});
