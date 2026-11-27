const express = require('express');
const { validateImageData } = require('./image-validation');
const { sendMedia } = require('./media-cache');

async function validateAvatar(value) {
  try { return (await validateImageData(value, { avatar: true })).bytes; } catch { return null; }
}
function createAvatars({ db, requireVerified, authLimit }) {
  const router = express.Router();
  let ready;
  function init() {
    if (!ready) ready = Promise.resolve(db.ready).then(() => db.prepare('CREATE TABLE IF NOT EXISTS account_avatars(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,png TEXT NOT NULL,updated_at BIGINT NOT NULL)').run()).catch(error => { ready = undefined; throw error; });
    return ready;
  }
  router.ensureReady = init;
  router.siteProfile = async () => {
    await init();
    const owner = await db.prepare("SELECT u.id,u.username,a.updated_at AS avatar_version FROM users u LEFT JOIN account_avatars a ON a.user_id=u.id WHERE u.role='owner' ORDER BY u.id LIMIT 1").get();
    return owner ? { id: owner.id, username: owner.username, avatarVersion: Number(owner.avatar_version || 0) } : { id: null, username: 'mowu', avatarVersion: 0 };
  };
  router.put('/me', requireVerified, authLimit, async (req, res) => {
    let bytes;
    try { ({ bytes } = await validateImageData(req.body?.image, { avatar: true })); }
    catch (error) { if (error.name === 'ImageValidationError') return res.status(400).json({ error: error.message }); throw error; }
    await init();
    const version = Date.now();
    await db.prepare('INSERT INTO account_avatars(user_id,png,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET png=excluded.png,updated_at=excluded.updated_at').run(req.user.id, bytes.toString('base64'), version);
    res.json({ message: '头像已更新', version });
  });
  router.delete('/me', requireVerified, authLimit, async (req, res) => {
    await init(); await db.prepare('DELETE FROM account_avatars WHERE user_id=?').run(req.user.id);
    res.json({ message: '已恢复默认头像', version: Date.now() });
  });
  router.get('/:id', async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) return res.status(404).end();
    await init();
    const avatar = await db.prepare('SELECT png FROM account_avatars WHERE user_id=?').get(req.params.id);
    if (!avatar) return res.status(404).end();
    sendMedia(req, res, 'image/png', avatar.png);
  });
  return router;
}
module.exports = { createAvatars, validateAvatar };
