import assert from 'node:assert/strict';
import test from 'node:test';
import { creationFromReview, draftFromEmail, parsePastedEmail } from '../client/emailDraft.js';
import { readGmail, searchGmail } from '../client/gmail.js';

test('suggests a reviewed assessment draft from pasted email headers and a dated next action', () => {
  const draft = draftFromEmail(parsePastedEmail([
    'From: Hiring Team <recruiting@firgrove.example>',
    'Subject: Technical Assessment – Software Developer Intern | Firgrove',
    '',
    'The interview follows this assessment.',
    'Deadline: 2027-01-18T16:30:00+05:30',
  ].join('\n')));
  assert.deepEqual(draft, {
    company: 'Firgrove', role: 'Software Developer Intern', stage: 'Assessment',
    nextAction: { title: 'Submit assessment', dueAt: '2027-01-18T16:30:00+05:30' },
  });
});

test('skips ambiguous and impossible dates and does not infer a company from personal email', () => {
  const source = { from: 'Name <name@gmail.com>', subject: 'Interview' };
  for (const deadline of ['tomorrow at 5', '2027-02-30T10:00:00Z']) {
    assert.deepEqual(draftFromEmail({ ...source, text: `Deadline: ${deadline}` }), {
      company: '', role: '', stage: 'Interview', nextAction: null,
    });
  }
});

test('builds the request only from confirmed fields and rejects incomplete deadlines', () => {
  const review = { company: '  Firgrove ', role: 'Intern', stage: 'Assessment', title: 'Submit assessment', dueAt: '' };
  assert.throws(() => creationFromReview(review), /next action and a deadline/);
  assert.deepEqual(creationFromReview({ ...review, title: '', subject: 'Private context' }), {
    company: 'Firgrove', role: 'Intern', stage: 'Assessment',
  });
  assert.deepEqual(creationFromReview({ ...review, stage: 'Offer' }), {
    company: 'Firgrove', role: 'Intern', stage: 'Offer',
  });
});

test('Gmail search retrieves headers and reads the body only after choosing a result', async context => {
  const calls = [];
  const headers = [{ name: 'Subject', value: 'Technical interview' }, { name: 'From', value: 'Hiring <jobs@example.test>' }];
  context.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address);
    calls.push({ format: url.searchParams.get('format'), method: options.method, authorization: options.headers.Authorization });
    if (url.pathname.endsWith('/messages')) return Response.json({ messages: [{ id: 'message-id' }] });
    if (url.searchParams.get('format') === 'metadata') return Response.json({ payload: { headers } });
    return Response.json({ payload: { headers, mimeType: 'text/plain', body: { data: Buffer.from('Please book a slot.').toString('base64url') } } });
  });

  assert.deepEqual(await searchGmail('fixture-token', 'subject:interview'), {
    matches: [{ id: 'message-id', subject: 'Technical interview', from: 'Hiring <jobs@example.test>' }],
    more: false,
  });
  assert.deepEqual(calls.map(call => call.format), [null, 'metadata']);
  assert.equal((await readGmail('fixture-token', 'message-id')).text, 'Please book a slot.');
  assert.deepEqual(calls.map(call => call.format), [null, 'metadata', 'full']);
  assert.ok(calls.every(call => !call.method && call.authorization === 'Bearer fixture-token'));
});
