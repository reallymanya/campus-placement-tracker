import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { connect } from '../server/db.js';

let store;
let server;
let endpoint;
const path = '/api/applications';

before(async () => {
  const uri = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
  store = await connect(uri, `placement_tracker_test_${randomUUID().replaceAll('-', '')}`);
  server = createApp(store).listen(0, '127.0.0.1');
  await once(server, 'listening');
  endpoint = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (store) {
    try {
      await store.db.dropDatabase();
    } finally {
      await store.client.close();
    }
  }
});

async function send(method, path, body) {
  const response = await fetch(endpoint + path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: response.status, headers: response.headers, body: response.status === 204 ? null : await response.json() };
}

async function create(overrides) {
  const result = await send('POST', path, { company: 'Campus Labs', role: 'Intern', ...overrides });
  assert.equal(result.status, 201);
  return result.body;
}

test('creates, finds, updates, clears deadlines, and deletes a persisted application', async () => {
  const nextAction = { title: 'Submit OA', dueAt: '2027-01-02T00:30:00+05:30' };
  const result = await send('POST', path, { company: 'Example [Lab]', role: 'Frontend Intern', nextAction });
  assert.equal(result.status, 201);
  const row = result.body;
  const route = `${path}/${row._id}`;
  assert.equal(result.headers.get('location'), route);
  assert.equal(row.nextAction.dueAt, '2027-01-01T19:00:00.000Z');
  const dbRow = await store.applications.findOne({ _id: new ObjectId(row._id) });
  assert.ok(dbRow.nextAction.dueAt instanceof Date);
  assert.deepEqual(dbRow.history.map(item => item.to), ['Applied']);

  assert.equal((await send('GET', route)).body.company, 'Example [Lab]');
  const results = await send('GET', `${path}?stage=Applied&q=${encodeURIComponent('[Lab]')}`);
  assert.deepEqual(results.body.map(item => item._id), [row._id]);
  assert.deepEqual((await send('GET', `${path}?stage=Offer&q=Example`)).body, []);

  const edited = await send('PATCH', route, { revision: 0, notes: 'Completed assessment', nextAction: null });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.nextAction, null);
  assert.equal(edited.body.revision, 1);
  assert.equal((await send('DELETE', route, { revision: 0 })).status, 409);
  assert.equal((await send('DELETE', route, { revision: 1 })).status, 204);
  assert.equal((await send('GET', route)).status, 404);
  assert.equal(await store.applications.findOne({ _id: new ObjectId(row._id) }), null);
});

test('allows one competing transition and persists exactly one history entry', async () => {
  const row = await create({ company: 'Concurrent Labs' });
  const route = `${path}/${row._id}/stage`;
  const responses = await Promise.all([
    send('PATCH', route, { revision: 0, stage: 'Interview' }),
    send('PATCH', route, { revision: 0, stage: 'Offer' }),
  ]);
  assert.deepEqual(responses.map(item => item.status).sort(), [200, 409]);
  const winner = responses.find(item => item.status === 200).body.stage;
  const persisted = await store.applications.findOne({ _id: new ObjectId(row._id) });
  assert.equal(persisted.stage, winner);
  assert.equal(persisted.revision, 1);
  assert.deepEqual(persisted.history.map(item => item.to), ['Applied', winner]);
  assert.equal((await send('PATCH', route, { revision: 1, stage: 'Assessment' })).status, 422);
});

test('rejects an incomplete next action without changing the stored application', async () => {
  const nextAction = { title: 'Attend interview', dueAt: '2027-01-03T10:30:00Z' };
  const row = await create({ nextAction, notes: 'Original notes' });
  const id = new ObjectId(row._id);
  const original = await store.applications.findOne({ _id: id });
  assert.ok(original);

  const result = await send('PATCH', `${path}/${row._id}`, {
    revision: row.revision,
    notes: 'These notes must not be saved',
    nextAction: { title: 'Reschedule interview' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error.details[0].field, 'nextAction.dueAt');
  assert.deepEqual(await store.applications.findOne({ _id: id }), original);
});

test('entering a final stage clears the deadline and prevents reopening', async () => {
  const nextAction = { title: 'Attend interview', dueAt: '2027-01-03T10:30:00Z' };
  const row = await create({ stage: 'Interview', nextAction });
  const route = `${path}/${row._id}`;
  const offer = await send('PATCH', `${route}/stage`, { revision: 0, stage: 'Offer' });
  assert.equal(offer.status, 200);
  assert.equal(offer.body.nextAction, null);
  assert.equal(offer.body.history.at(-1).from, 'Interview');
  assert.equal((await send('PATCH', route, { revision: 1, nextAction })).status, 422);
  assert.equal((await send('PATCH', `${route}/stage`, { revision: 1, stage: 'Interview' })).status, 422);
  assert.equal((await send('POST', path, { company: 'Example', role: 'Intern', stage: 'Offer', nextAction })).status, 400);
});

test('snoozes and completes an active task without changing its deadline or application stage', async () => {
  const nextAction = { title: 'Prepare for interview', dueAt: new Date(Date.now() + 7200000).toISOString() };
  const row = await create({ stage: 'Interview', nextAction });
  const id = new ObjectId(row._id);
  const path = `/api/applications/${row._id}/next-action`;

  const invalid = await send('PATCH', path, {
    revision: 0, action: 'snooze', until: new Date(Date.now() - 60000).toISOString(),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await store.applications.findOne({ _id: id })).revision, 0);

  const until = new Date(Date.now() + 3600000).toISOString();
  const snoozed = await send('PATCH', path, { revision: 0, action: 'snooze', until });
  assert.equal(snoozed.status, 200);
  assert.deepEqual(snoozed.body.nextAction, { ...nextAction, snoozedUntil: until });
  const persisted = await store.applications.findOne({ _id: id });
  assert.equal(persisted.nextAction.snoozedUntil.toISOString(), until);
  assert.equal(persisted.nextAction.dueAt.toISOString(), nextAction.dueAt);

  assert.equal((await send('PATCH', path, { revision: 0, action: 'complete' })).status, 409);
  const done = await send('PATCH', path, { revision: 1, action: 'complete' });
  assert.equal(done.status, 200);
  assert.equal(done.body.nextAction, null);
  assert.equal(done.body.stage, row.stage);
  assert.deepEqual(done.body.history, row.history);
  const completed = await store.applications.findOne({ _id: id });
  assert.equal(completed.nextAction, null);
  assert.equal(completed.stage, row.stage);
  assert.equal(completed.revision, 2);
  assert.equal((await send('PATCH', path, { revision: 2, action: 'complete' })).status, 422);
});

test('adds and checks off prep items independently for each application', async () => {
  const deadline = { title: 'Attend interview', dueAt: '2027-01-08T09:00:00.000Z' };
  const row = await create({ stage: 'Interview', nextAction: deadline });
  const other = await create({ company: 'Another Campus Lab' });
  const route = `${path}/${row._id}/prep-checklist`;
  assert.equal((await send('POST', route, { revision: 0, title: '   ' })).status, 400);

  const first = await send('POST', route, { revision: 0, title: '  Practise SQL joins  ' });
  assert.equal(first.status, 201);
  const [item] = first.body.prepChecklist;
  assert.equal(item.title, 'Practise SQL joins');
  assert.equal(item.done, false);
  const second = await send('POST', route, { revision: 1, title: 'Review project walkthrough' });
  assert.equal(second.status, 201);
  assert.equal((await send('PATCH', `${path}/${other._id}/prep-checklist/${item._id}`, { revision: 0, done: true })).status, 404);
  assert.equal((await send('PATCH', `${route}/${item._id}`, { revision: 1, done: true })).status, 409);

  const checked = await send('PATCH', `${route}/${item._id}`, { revision: 2, done: true });
  assert.equal(checked.status, 200);
  assert.deepEqual(checked.body.prepChecklist.map(entry => entry.done), [true, false]);
  const persisted = (await send('GET', `${path}/${row._id}`)).body;
  assert.equal(persisted.stage, row.stage);
  assert.deepEqual(persisted.history, row.history);
  assert.deepEqual(persisted.nextAction, deadline);
  assert.deepEqual(persisted.prepChecklist, checked.body.prepChecklist);

  const reopened = await send('PATCH', `${route}/${item._id}`, { revision: 3, done: false });
  assert.equal(reopened.status, 200);
  assert.deepEqual(reopened.body.prepChecklist.map(entry => entry.done), [false, false]);
});
