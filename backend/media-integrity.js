// References live in free text today. Database triggers maintain a conservative
// index without rewriting that text. The FK serializes reference creation with
// deletion, including requests on different Workers/PG connections.
const sources = [
  { table: 'articles', key: 'id', fields: ['content'] },
  { table: 'site_content', key: 'item_key', fields: ['title', 'content', 'url', 'image'] },
  { table: 'comments', key: 'id', fields: ['content'] },
  { table: 'feedback_reports', key: 'report_key', fields: ['subject', 'content', 'reply'] },
  { table: 'site_appearance', key: 'id', fields: ['url'] },
];
const tables = [
  'CREATE TABLE IF NOT EXISTS content_media(media_key TEXT PRIMARY KEY,mime TEXT NOT NULL,payload TEXT NOT NULL,created_at BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS content_media_uploads(media_key TEXT PRIMARY KEY REFERENCES content_media(media_key) ON DELETE CASCADE,purpose TEXT NOT NULL,uploaded_by INTEGER NOT NULL,original_name TEXT NOT NULL)',
  // Keep IDs after deletion: a late save containing a deleted known ID must fail
  // rather than silently publishing a broken image. No image payload is retained.
  'CREATE TABLE content_media_keys(media_key TEXT PRIMARY KEY)',
  'CREATE TABLE content_media_refs(media_key TEXT NOT NULL CONSTRAINT content_media_refs_media REFERENCES content_media(media_key) ON DELETE RESTRICT,source_type TEXT NOT NULL,source_key TEXT NOT NULL,PRIMARY KEY(media_key,source_type,source_key))',
  'CREATE INDEX content_media_refs_source ON content_media_refs(source_type,source_key)',
];
function match(source, alias) {
  return source.fields.map(field => `${alias}.${field} LIKE '%' || k.media_key || '%'`).join(' OR ');
}
function insertRefs(source, alias) {
  return `INSERT INTO content_media_refs(media_key,source_type,source_key)
    SELECT k.media_key,'${source.table}',CAST(${alias}.${source.key} AS TEXT)
    FROM content_media_keys k WHERE ${match(source, alias)} ON CONFLICT DO NOTHING;`;
}
function deleteRefs(source) {
  return `DELETE FROM content_media_refs WHERE source_type='${source.table}' AND source_key=CAST(OLD.${source.key} AS TEXT);`;
}
function sqliteMigration(db) {
  // SQLite has one writer. Install/backfill in one synchronous IMMEDIATE
  // transaction so another connection cannot publish an untracked reference.
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='content_media_refs'").get()) {
      db.exec(tables.join(';') + ';');
      db.exec('INSERT INTO content_media_keys SELECT media_key FROM content_media;');
      for (const source of sources) {
        db.exec(`INSERT INTO content_media_refs(media_key,source_type,source_key)
          SELECT k.media_key,'${source.table}',CAST(s.${source.key} AS TEXT)
          FROM ${source.table} s JOIN content_media_keys k ON (${match(source, 's')});`);
        for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
          db.exec(`CREATE TRIGGER media_refs_${source.table}_${event.toLowerCase()}
            AFTER ${event === 'UPDATE' ? 'UPDATE OF ' + [...source.fields, source.key].join(',') : event} ON ${source.table} BEGIN
            ${event !== 'INSERT' ? deleteRefs(source) : ''}
            ${event !== 'DELETE' ? insertRefs(source, 'NEW') : ''} END;`);
        }
      }
      db.exec(`CREATE TRIGGER media_keys_insert AFTER INSERT ON content_media BEGIN
        INSERT INTO content_media_keys(media_key) VALUES (NEW.media_key) ON CONFLICT DO NOTHING; END;`);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
function postgresMigration() {
  // One statement works with both pg and Neon's HTTP adapter. Transactional DDL
  // and an advisory lock make first installation safe across cold starts.
  return `DO $migration$ BEGIN
    PERFORM pg_advisory_xact_lock(1297041237);
    IF to_regclass(quote_ident(current_schema()) || '.content_media_refs') IS NULL THEN
      ${tables.join(';')};
      LOCK TABLE content_media,articles,site_content,comments,feedback_reports,site_appearance IN SHARE ROW EXCLUSIVE MODE;
      INSERT INTO content_media_keys SELECT media_key FROM content_media;
      ${sources.map(source => `
        INSERT INTO content_media_refs(media_key,source_type,source_key)
          SELECT k.media_key,'${source.table}',CAST(s.${source.key} AS TEXT)
          FROM ${source.table} s JOIN content_media_keys k ON (${match(source, 's')});
        CREATE FUNCTION media_refs_${source.table}() RETURNS trigger LANGUAGE plpgsql AS $body$
          BEGIN
            IF TG_OP <> 'INSERT' THEN ${deleteRefs(source)} END IF;
            IF TG_OP <> 'DELETE' THEN ${insertRefs(source, 'NEW')} END IF;
            RETURN NULL;
          END $body$;
        CREATE TRIGGER media_refs_${source.table} AFTER INSERT OR DELETE OR UPDATE OF ${[...source.fields, source.key].join(',')} ON ${source.table}
          FOR EACH ROW EXECUTE FUNCTION media_refs_${source.table}();
      `).join('\n')}
      CREATE FUNCTION media_keys_insert() RETURNS trigger LANGUAGE plpgsql AS $body$
        BEGIN INSERT INTO content_media_keys(media_key) VALUES (NEW.media_key) ON CONFLICT DO NOTHING; RETURN NULL; END $body$;
      CREATE TRIGGER media_keys_insert AFTER INSERT ON content_media FOR EACH ROW EXECUTE FUNCTION media_keys_insert();
    END IF;
  END $migration$`;
}
function createMediaIntegrity({ db, ensureSiteContent, ensureAppearance, ensureFeedback, requirePreparedSchema = false }) {
  let ready;
  function ensureReady() {
    if (!ready) ready = (async () => {
      await db.ready;
      if(requirePreparedSchema){
        const state=await db.prepare("SELECT to_regclass(quote_ident(current_schema()) || '.content_media_refs') AS refs").get();
        await db.prepare('SELECT client_key FROM comments LIMIT 0').all();
        await db.prepare('SELECT request_digest FROM registration_receipts LIMIT 0').all();
        if(!state.refs)throw Object.assign(Error('数据库扩展尚未准备，服务暂不可用；请由发布流程完成迁移。'),{status:503});
        return;
      }
      await Promise.all([ensureSiteContent(), ensureAppearance(), ensureFeedback()]);
      if (typeof db.exec === 'function') sqliteMigration(db);
      else await db.prepare(postgresMigration()).run();
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  }
  return { ensureReady };
}
module.exports = { createMediaIntegrity };
