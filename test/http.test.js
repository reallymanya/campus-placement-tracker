import assert from 'node:assert/strict';
import http from 'node:http';
import { Duplex } from 'node:stream';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { createApp } from '../server/app.js';
import { nextStages } from '../shared/stages.js';

// Exercise Node's HTTP parser and Express middleware without opening a port.
function request(app, method, path, payload) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    const chunks = [];
    const socket = new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        chunks.push(Buffer.from(chunk));
        done();
      },
    });
    socket.once('error', reject);
    socket.once('finish', () => {
      const response = Buffer.concat(chunks).toString();
      const boundary = response.indexOf('\r\n\r\n');
      resolve({
        status: Number(response.split(' ')[1]),
        body: JSON.parse(response.slice(boundary + 4)),
      });
      socket.destroy();
    });
    const headers = [`${method} ${path} HTTP/1.1`, 'Host: localhost', 'Connection: close'];
    if (payload !== undefined) {
      headers.push('Content-Type: application/json', `Content-Length: ${Buffer.byteLength(payload)}`);
    }
    server.emit('connection', socket);
    socket.push(Buffer.from(headers.join('\r\n') + '\r\n\r\n' + (payload ?? '')));
  });
}

const path = '/api/applications';
const app = createApp({
  applications: {
    findOne() { assert.fail('Invalid requests should never query MongoDB'); },
    insertOne() { assert.fail('Invalid requests should never write to MongoDB'); },
  },
  db: { command: async () => ({ ok: 1 }) },
});

test('allowed stage changes include forward skips and terminal outcomes', () => {
  assert.deepEqual(nextStages('Applied'), ['Assessment', 'Interview', 'Offer', 'Rejected']);
  assert.deepEqual(nextStages('Interview'), ['Offer', 'Rejected']);
  assert.deepEqual(nextStages('Offer'), []);
  assert.deepEqual(nextStages('Rejected'), []);
});

test('HTTP contract returns structured validation errors before calling the database', async () => {
  const response = await request(app, 'POST', path, JSON.stringify({
    company: ' ', role: 'Intern', nextAction: { title: 'Interview', dueAt: 'yesterday' },
  }));
  assert.equal(response.status, 400);
  assert.deepEqual(response.body.error.details.map(issue => issue.field), ['company', 'nextAction.dueAt']);
});

test('HTTP rejects incomplete next actions and impossible calendar dates before database access', async () => {
  const cases = [
    { nextAction: { title: 'Interview' }, field: 'nextAction.dueAt' },
    { nextAction: { dueAt: '2027-02-28T10:30:00Z' }, field: 'nextAction.title' },
    { nextAction: { title: 'Interview', dueAt: '2027-02-30T10:30:00Z' }, field: 'nextAction.dueAt' },
  ];
  for (const { nextAction, field } of cases) {
    const responses = await Promise.all([
      request(app, 'POST', path, JSON.stringify({ company: 'Campus Labs', role: 'Intern', nextAction })),
      request(app, 'PATCH', `${path}/${new ObjectId()}`, JSON.stringify({ revision: 0, nextAction })),
    ]);
    for (const response of responses) {
      assert.equal(response.status, 400);
      assert.equal(response.body.error.details[0].field, field);
    }
  }
});

test('HTTP rejects malformed JSON, invalid IDs, unknown routes, and oversized bodies', async () => {
  assert.equal((await request(app, 'POST', path, '{')).status, 400);
  assert.equal((await request(app, 'GET', `${path}/incorrect`)).status, 400);
  assert.equal((await request(app, 'GET', '/api/unknown')).status, 404);
  assert.equal((await request(app, 'POST', path, JSON.stringify({ notes: 'x'.repeat(17000) }))).status, 413);
});

test('HTTP health route returns JSON', async () => {
  assert.deepEqual(await request(app, 'GET', '/api/health'), { status: 200, body: { status: 'ok' } });
});

test('HTTP stage change sends one revision-guarded MongoDB update', async () => {
  const row = { _id: new ObjectId(), revision: 2, stage: 'Interview' };
  let operation;
  const stageApp = createApp({ applications: {
    findOne: async () => row,
    findOneAndUpdate: async (filter, update, options) => {
      assert.deepEqual(filter, { _id: row._id, revision: 2 });
      assert.equal(options.returnDocument, 'after');
      operation = update;
      return { ...row, stage: 'Offer', revision: 3, nextAction: null };
    },
  } });

  const response = await request(stageApp, 'PATCH', `${path}/${row._id}/stage`,
    JSON.stringify({ revision: 2, stage: 'Offer' }));
  assert.equal(response.status, 200);
  assert.equal(response.body.stage, 'Offer');
  assert.equal(operation.$set.stage, 'Offer');
  assert.equal(operation.$set.nextAction, null);
  assert.deepEqual(operation.$inc, { revision: 1 });
  assert.deepEqual(operation.$push.history, {
    from: 'Interview', to: 'Offer', at: operation.$set.updatedAt,
  });
});
