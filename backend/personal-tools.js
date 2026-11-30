const express = require('express');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function entryFields(kind, input) {
  if (kind === 'notes') {
    if (typeof input.title !== 'string' || input.title.length > 120 ||
        typeof input.body !== 'string' || input.body.length > 20000) return;
    return { title: input.title, body: input.body };
  }
  if (!Number.isSafeInteger(input.cents) || input.cents < 1 || input.cents > 100000000 ||
      !['income', 'expense'].includes(input.direction) ||
      typeof input.category !== 'string' || !input.category.trim() || input.category.length > 40 ||
      typeof input.memo !== 'string' || input.memo.length > 240 ||
      typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return;
  const day = new Date(input.date);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== input.date) return;
  return { cents: input.cents, direction: input.direction, category: input.category.trim(), date: input.date, memo: input.memo };
}

function createPersonalTools({ db, requireVerified, requirePermission }) {
  const router = express.Router();
  let ready;
  function initialize() {
    if (!ready) ready = Promise.resolve().then(() => db.prepare(
      'CREATE TABLE IF NOT EXISTS personal_entries (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, entry_id TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL, updated_at BIGINT NOT NULL, PRIMARY KEY(user_id, kind, entry_id))'
    ).run()).catch(error => { ready = undefined; throw error; });
    return ready;
  }
  const serialize = row => ({ id: row.entry_id, revision: row.revision, updatedAt: Number(row.updated_at), ...JSON.parse(row.payload) });
  const query = 'SELECT entry_id,payload,revision,updated_at FROM personal_entries WHERE user_id=? AND kind=?';
  const conflict = res => res.status(409).json({ error: '记录已在其他页面更改或删除。请重新读取后再保存。' });

  router.use(requireVerified);
  router.param('kind', (req, res, next, kind) => ['notes', 'ledger'].includes(kind) ? next() : res.sendStatus(404));
  if(requirePermission)router.use('/:kind', (req,res,next)=>requirePermission('personal.'+req.params.kind)(req,res,next));
  router.param('entry', (req, res, next, entry) => uuid.test(entry) ? next() : res.sendStatus(404));
  router.get('/:kind', async (req, res) => {
    await initialize();
    const rows = await db.prepare(query + ' ORDER BY updated_at DESC, entry_id').all(req.user.id, req.params.kind);
    res.json(rows.map(serialize));
  });
  router.put('/:kind/:entry', async (req, res) => {
    const { kind, entry } = req.params, fields = entryFields(kind, req.body || {});
    const revision = req.body?.revision;
    if (!fields || !Number.isSafeInteger(revision) || revision < 0 || revision >= 2147483647)
      return res.status(400).json({ error: '请检查记录内容和版本。' });
    await initialize();
    const updatedAt = Date.now(), payload = JSON.stringify(fields), user = req.user.id;
    const result = revision === 0
      ? await db.prepare('INSERT INTO personal_entries(user_id,kind,entry_id,payload,revision,updated_at) VALUES (?,?,?,?,1,?) ON CONFLICT(user_id,kind,entry_id) DO NOTHING').run(user, kind, entry, payload, updatedAt)
      : await db.prepare('UPDATE personal_entries SET payload=?,revision=revision+1,updated_at=? WHERE user_id=? AND kind=? AND entry_id=? AND revision=?').run(payload, updatedAt, user, kind, entry, revision);
    if (!result.changes) {
      // Retrying a request whose response was lost is safe when its exact payload was applied.
      const stored = await db.prepare(query + ' AND entry_id=?').get(user, kind, entry);
      if (stored?.revision === revision + 1 && stored.payload === payload) return res.json(serialize(stored));
      return conflict(res);
    }
    return res.json({ id: entry, updatedAt, revision: revision + 1, ...fields });
  });
  router.delete('/:kind/:entry', async (req, res) => {
    const { kind, entry } = req.params, revision = req.body?.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) return res.status(400).json({ error: '记录版本无效。' });
    await initialize();
    const key = [req.user.id, kind, entry];
    const result = await db.prepare('DELETE FROM personal_entries WHERE user_id=? AND kind=? AND entry_id=? AND revision=?').run(...key, revision);
    if (!result.changes && await db.prepare(query + ' AND entry_id=?').get(...key)) return conflict(res);
    return res.status(204).end();
  });
  return router;
}
module.exports = { createPersonalTools };
