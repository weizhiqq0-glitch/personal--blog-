const {randomBytes}=require('node:crypto');
// An append stores both effective state and its before/after audit in ONE SQL write.
// The unique (subject,version) key arbitrates concurrent writers on SQLite and PG.
function createAuthorizationState(db){
 let ready;
 async function init(){if(!ready)ready=Promise.resolve(db.ready).then(()=>db.prepare('CREATE TABLE IF NOT EXISTS authorization_revisions (subject TEXT NOT NULL,version INTEGER NOT NULL,previous TEXT NOT NULL,value TEXT NOT NULL,actor_id INTEGER NOT NULL,reason TEXT NOT NULL,created_at BIGINT NOT NULL,change_key TEXT NOT NULL,PRIMARY KEY(subject,version))').run()).catch(e=>{ready=undefined;throw e;});await ready;}
 async function latest(subject){await init();return db.prepare('SELECT * FROM authorization_revisions WHERE subject=? ORDER BY version DESC LIMIT 1').get(subject);}
 async function write(subject,expected,before,value,actor,reason){
  await init();if(!Number.isSafeInteger(expected)||expected<0){const e=Error('请先重新读取权限版本');e.status=409;throw e;}
  const row=await latest(subject);if(Number(row?.version||0)!==expected){const e=Error('授权已被另一页面修改，请重新读取并确认');e.status=409;throw e;}
  try{const result=await db.prepare('INSERT INTO authorization_revisions(subject,version,previous,value,actor_id,reason,created_at,change_key) SELECT ?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM authorization_revisions WHERE subject=?),0)=?').run(subject,expected+1,JSON.stringify(before),JSON.stringify(value),actor,String(reason||'授权调整').slice(0,200),Date.now(),randomBytes(16).toString('hex'),subject,expected);if(!result.changes)throw Object.assign(Error('授权版本冲突，请重新读取'),{status:409});}
  catch(e){if(e.status===409||e.code==='23505'||/UNIQUE/.test(e.message))throw Object.assign(Error('授权版本冲突，请重新读取并确认'),{status:409});throw e;}
  // Backward-compatible materialized fields for existing directory queries. The
  // revision row remains authoritative; a later writer prevents stale projection.
  try {
   if(subject.startsWith('user:'))await db.prepare('UPDATE users SET role=?,permissions=?,banned=?,ban_reason=? WHERE id=? AND ?=(SELECT MAX(version) FROM authorization_revisions WHERE subject=?)').run(value.role,JSON.stringify(value.permissions),value.banned?1:0,value.reason||'',Number(subject.slice(5)),expected+1,subject);
   if(subject==='policy:user')await db.prepare("INSERT INTO role_policy(role,permissions) SELECT 'user',? WHERE ?=(SELECT MAX(version) FROM authorization_revisions WHERE subject=?) ON CONFLICT(role) DO UPDATE SET permissions=excluded.permissions").run(JSON.stringify(value),expected+1,subject);
  }catch(e){throw Object.assign(Error('授权已写入记录，但兼容字段同步失败。请重新读取实际状态并核对，不要重复提交。'),{status:503,cause:e});}
  return expected+1;
 }
 async function hydrate(user){if(!user)return user;const row=await latest('user:'+user.id);if(row){const state=JSON.parse(row.value);Object.assign(user,{role:state.role,permissions:JSON.stringify(state.permissions),banned:state.banned?1:0,ban_reason:state.reason||'',authorizationVersion:Number(row.version)});}else user.authorizationVersion=0;const role=await latest('role:'+user.role);user.roleDefaults=role?JSON.parse(role.value):{};return user;}
 return {init,latest,write,hydrate,async events(){await init();return db.prepare('SELECT subject,version,previous,value,actor_id,reason,created_at,change_key FROM authorization_revisions ORDER BY created_at DESC LIMIT 200').all();}};
}
module.exports={createAuthorizationState};
