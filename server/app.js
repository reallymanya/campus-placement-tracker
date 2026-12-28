import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { nextStages, stages, terminalStages } from '../shared/stages.js';

const stage = z.enum(stages);
const revision = z.number().int().nonnegative();
const nextAction = z.strictObject({
  title: z.string().trim().min(1).max(100),
  dueAt: z.iso.datetime({ offset: true }).transform(value => new Date(value)),
}).nullable();
const fields = {
  company: z.string().trim().min(1).max(80),
  role: z.string().trim().min(1).max(100),
  nextAction,
  notes: z.string().trim().max(1500),
};
const create = z.strictObject({
  ...fields,
  stage: stage.default('Applied'),
  notes: fields.notes.default(''),
  nextAction: nextAction.default(null),
}).refine(value => !terminalStages.includes(value.stage) || !value.nextAction,
  'Final-stage applications cannot have a next action.');
const edit = z.strictObject(fields).partial().extend({ revision }).refine(
  value => Object.keys(value).length > 1, 'Provide at least one field to update.');
const advance = z.strictObject({ revision, stage });
const addPrepItem = z.strictObject({ revision, title: z.string().trim().min(1).max(160) });
const updatePrepItem = z.strictObject({ revision, done: z.boolean() });
const taskChange = z.discriminatedUnion('action', [
  z.strictObject({ revision, action: z.literal('complete') }),
  z.strictObject({
    revision,
    action: z.literal('snooze'),
    until: z.iso.datetime({ offset: true }).transform(value => new Date(value)),
  }),
]);
const filters = z.strictObject({ stage: stage.optional(), q: z.string().trim().max(80).optional() });

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, 'Please check your input.', result.error.issues.map(issue => ({
      field: issue.path.join('.'),
      message: issue.message,
    })));
  }
  return result.data;
}

function idFrom(value) {
  if (!/^[a-f\d]{24}$/i.test(value)) throw new HttpError(400, 'Invalid application ID.');
  return new ObjectId(value);
}

export function createApp({ applications, db, staticDir }) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '16kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  async function get(id) {
    const row = await applications.findOne({ _id: id }, { projection: { demoKey: 0 } });
    if (!row) throw new HttpError(404, 'Application not found.');
    return row;
  }

  async function update(id, expected, operation) {
    const row = await applications.findOneAndUpdate({ _id: id, revision: expected }, {
      ...operation,
      $inc: { revision: 1 },
    }, { returnDocument: 'after', projection: { demoKey: 0 } });
    if (!row) {
      await get(id);
      throw new HttpError(409, 'This application changed. Review the latest version and try again.');
    }
    return row;
  }

  app.get('/api/health', async (_req, res) => {
    await db.command({ ping: 1 });
    res.json({ status: 'ok' });
  });

  app.get('/api/applications', async (req, res) => {
    const { q, stage: filterStage } = parse(filters, req.query);
    const filter = filterStage ? { stage: filterStage } : {};
    if (q) {
      const literal = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [{ company: new RegExp(literal, 'i') }, { role: new RegExp(literal, 'i') }];
    }
    const rows = await applications.find(filter, { projection: { demoKey: 0 } })
      .sort({ createdAt: -1, _id: -1 }).toArray();
    res.json(rows);
  });

  app.post('/api/applications', async (req, res) => {
    const data = parse(create, req.body);
    const now = new Date();
    const row = {
      ...data, revision: 0, createdAt: now, updatedAt: now,
      history: [{ from: null, to: data.stage, at: now }],
    };
    const { insertedId } = await applications.insertOne(row);
    res.location(`/api/applications/${insertedId}`).status(201).json({ ...row, _id: insertedId });
  });

  app.get('/api/applications/:id', async (req, res) => res.json(await get(idFrom(req.params.id))));

  app.patch('/api/applications/:id', async (req, res) => {
    const id = idFrom(req.params.id);
    const { revision: expected, ...changes } = parse(edit, req.body);
    if (changes.nextAction) {
      const row = await get(id);
      if (row.revision !== expected) {
        throw new HttpError(409, 'This application changed. Review the latest version and try again.');
      }
      if (terminalStages.includes(row.stage)) throw new HttpError(422, 'Final stages cannot have a next action.');
    }
    res.json(await update(id, expected, { $set: { ...changes, updatedAt: new Date() } }));
  });

  app.patch('/api/applications/:id/stage', async (req, res) => {
    const id = idFrom(req.params.id);
    const { revision: expected, stage: target } = parse(advance, req.body);
    const row = await get(id);
    if (row.revision !== expected) {
      throw new HttpError(409, 'This application changed. Review the latest version and try again.');
    }
    if (!nextStages(row.stage).includes(target)) {
      throw new HttpError(422, `Cannot move from ${row.stage} to ${target}.`);
    }
    const now = new Date();
    const changes = { stage: target, updatedAt: now };
    if (terminalStages.includes(target)) changes.nextAction = null;
    res.json(await update(id, expected, {
      $set: changes,
      $push: { history: { from: row.stage, to: target, at: now } },
    }));
  });

  app.patch('/api/applications/:id/next-action', async (req, res) => {
    const id = idFrom(req.params.id);
    const task = parse(taskChange, req.body);
    const row = await get(id);
    if (row.revision !== task.revision) {
      throw new HttpError(409, 'This application changed. Review the latest version and try again.');
    }
    if (!row.nextAction || terminalStages.includes(row.stage)) {
      throw new HttpError(422, 'This application has no active task.');
    }
    const now = new Date();
    if (task.action === 'snooze' && task.until <= now) {
      throw new HttpError(400, 'Choose a snooze time in the future.');
    }
    const changes = task.action === 'complete' ? { nextAction: null } : { 'nextAction.snoozedUntil': task.until };
    res.json(await update(id, task.revision, { $set: { ...changes, updatedAt: now } }));
  });

  app.post('/api/applications/:id/prep-checklist', async (req, res) => {
    const id = idFrom(req.params.id);
    const { revision: expected, title } = parse(addPrepItem, req.body);
    res.status(201).json(await update(id, expected, {
      $set: { updatedAt: new Date() },
      $push: { prepChecklist: { _id: new ObjectId(), title, done: false } },
    }));
  });

  app.patch('/api/applications/:id/prep-checklist/:itemId', async (req, res) => {
    const id = idFrom(req.params.id);
    const itemId = idFrom(req.params.itemId);
    const { revision: expected, done } = parse(updatePrepItem, req.body);
    const row = await get(id);
    if (row.revision !== expected) {
      throw new HttpError(409, 'This application changed. Review the latest version and try again.');
    }
    const index = row.prepChecklist?.findIndex(item => itemId.equals(item._id)) ?? -1;
    if (index === -1) throw new HttpError(404, 'Checklist item not found.');
    res.json(await update(id, expected, {
      $set: { [`prepChecklist.${index}.done`]: done, updatedAt: new Date() },
    }));
  });

  app.delete('/api/applications/:id', async (req, res) => {
    const id = idFrom(req.params.id);
    const { revision: expected } = parse(z.strictObject({ revision }), req.body);
    const { deletedCount } = await applications.deleteOne({ _id: id, revision: expected });
    if (!deletedCount) {
      await get(id);
      throw new HttpError(409, 'This application changed. Review the latest version and try again.');
    }
    res.sendStatus(204);
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API route not found.')));
  if (staticDir && existsSync(resolve(staticDir, 'index.html'))) app.use(express.static(staticDir));

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: { message: err.message, details: err.details } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { message: 'Malformed JSON.' } });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: { message: 'Request body is too large.' } });
    console.error(err);
    res.status(500).json({ error: { message: 'Something went wrong. Try again shortly.' } });
  });
  return app;
}
