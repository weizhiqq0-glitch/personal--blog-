const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { openDatabase } = require('../database');
const { createPostgresDatabase } = require('../postgres');
const { createMediaIntegrity } = require('../media-integrity');
const { png } = require('./image-fixtures');

for (const engine of ['sqlite', 'postgres']) test(engine + '：数据库引用约束、历史回填与删除后迟到写入', async () => {
  const pg = engine === 'postgres' ? new PGlite() : null;
  const db = pg ? createPostgresDatabase({ async query(sql, values) { const r = await pg.query(sql, values); return { ...r, rowCount: r.affectedRows }; }, async end() { await pg.close(); } }) : openDatabase(':memory:');
  const pass = (req, res, next) => next();
  const site = require('../site-content').createSiteContent({ db, requireVerified: pass, requirePermission: () => pass, authLimit: pass });
  const appearance = require('../community-admin').createCommunityAdmin({ db, requireVerified: pass, requireStaff: pass, requirePermission: () => pass });
  const feedback = require('../support').createSupport({ db, requireVerified: pass, requirePermission: () => pass, authLimit: pass });
  const guard = () => createMediaIntegrity({ db, ensureSiteContent: site.ensureReady, ensureAppearance: appearance.ensureReady, ensureFeedback: feedback.ensureReady });
  const key = 'b'.repeat(32), image = '/api/content-media/' + key;
  const insertMedia = () => db.prepare('INSERT INTO content_media(media_key,mime,payload,created_at) VALUES (?,?,?,?)').run(key, 'image/png', png.toString('base64'), 1);
  const foreignKeyFailure = async operation => assert.rejects(async () => operation(), error => error.code === '23503' || /FOREIGN KEY/i.test(error.message));
  try {
    await db.ready;
    await Promise.all([site.ensureReady(), appearance.ensureReady(), feedback.ensureReady()]);
    await db.prepare('INSERT INTO users(username,password_hash,role) VALUES (?,?,?)').run('isolated', 'test-only', 'owner');
    // Existing records precede the new migration. Neither content nor media is
    // rewritten, and an already referenced historical image is protected.
    await db.prepare('CREATE TABLE content_media(media_key TEXT PRIMARY KEY,mime TEXT NOT NULL,payload TEXT NOT NULL,created_at BIGINT NOT NULL)').run();
    await insertMedia();
    await db.prepare('INSERT INTO articles(title,content,author_id) VALUES (?,?,?)').run('历史文章', image, 1);
    await guard().ensureReady();
    await guard().ensureReady(); // idempotent installation
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM content_media_refs').get()).n, 1);
    await foreignKeyFailure(() => db.prepare('DELETE FROM content_media WHERE media_key=?').run(key));
    assert.equal((await db.prepare('SELECT content FROM articles WHERE id=1').get()).content, image);

    await db.prepare('INSERT INTO site_content(item_key,kind,title,content,url,image,author_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run('board', 'photos', '图', '', '', image, 1, 1, 1);
    await db.prepare('INSERT INTO comments(article_id,user_id,content) VALUES (?,?,?)').run(1, 1, image);
    await db.prepare('INSERT INTO feedback_reports(report_key,user_id,subject,content,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('feedback', 1, '图', image, 1, 1);
    await db.prepare('INSERT INTO site_appearance(id,kind,url,mime,payload,updated_at) VALUES (1,?,?,?,?,?)').run('image', 'https://api.example' + image, '', '', 1);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM content_media_refs').get()).n, 5);
    await db.prepare('DELETE FROM articles WHERE id=1').run();
    // Cascade deletion of the comment also removes its reference index row.
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM content_media_refs').get()).n, 3);
    await foreignKeyFailure(() => db.prepare('DELETE FROM content_media WHERE media_key=?').run(key));
    await db.prepare("UPDATE site_content SET image='' WHERE item_key='board'").run();
    await db.prepare("UPDATE feedback_reports SET content='' WHERE report_key='feedback'").run();
    await db.prepare("UPDATE site_appearance SET url='' WHERE id=1").run();
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM content_media_refs').get()).n, 0);
    await db.prepare('DELETE FROM content_media WHERE media_key=?').run(key);
    assert.ok(await db.prepare('SELECT * FROM content_media_keys WHERE media_key=?').get(key));
    await foreignKeyFailure(() => db.prepare('INSERT INTO articles(title,content,author_id) VALUES (?,?,?)').run('迟到文章', image, 1));
    await foreignKeyFailure(() => db.prepare('UPDATE site_content SET image=? WHERE item_key=?').run(image, 'board'));
    await foreignKeyFailure(() => db.prepare('UPDATE feedback_reports SET reply=? WHERE report_key=?').run(image, 'feedback'));
    await foreignKeyFailure(() => db.prepare('UPDATE site_appearance SET url=? WHERE id=1').run('https://api.example' + image));
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM articles').get()).n, 0);
    assert.equal((await db.prepare("SELECT image FROM site_content WHERE item_key='board'").get()).image, '');
  } finally { await db.close(); }
});
