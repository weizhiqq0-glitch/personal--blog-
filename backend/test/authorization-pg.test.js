const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {Pool}=require('pg'),{randomBytes}=require('node:crypto');
const {createPostgresDatabase}=require('../postgres'),{createAuthorizationState}=require('../authorization-state'),{createApp}=require('../app'),{tokenHash}=require('../security');
test('真实隔离PG：授权迁移幂等、双连接竞争、兼容字段与实际API即时撤权',{skip:!process.env.MOWU_ISOLATED_PG_CONFIG},async t=>{
 const cfg=JSON.parse(fs.readFileSync(process.env.MOWU_ISOLATED_PG_CONFIG));
 assert.equal(cfg.host,'127.0.0.1');assert.equal(Number(cfg.port),55432);assert.equal(cfg.database,'mowu_isolated');
 const schema='unified_auth_'+randomBytes(6).toString('hex'),admin=new Pool(cfg);await admin.query('CREATE SCHEMA '+schema);await admin.end();
 const pool=new Pool({...cfg,options:'-c search_path='+schema+',public',max:4}),otherPool=new Pool({...cfg,options:'-c search_path='+schema+',public',max:2});
 const db=createPostgresDatabase(pool),other=createPostgresDatabase(otherPool,{initialize:false});t.after(async()=>{await other.close();await db.close();});await db.ready;
 for(const [id,role]of [[1,'owner'],[2,'admin'],[3,'user']]){await db.prepare('INSERT INTO users(id,username,password_hash,role,verified_at) VALUES (?,?,?,?,?)').run(id,'local-'+role,'test-only',role,'2026-01-01');await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('pg-unified-'+id),id,Date.now()+60000);}
 const a=createAuthorizationState(db),b=createAuthorizationState(other);await a.init();await b.init();
 const before={role:'admin',permissions:{},banned:false,reason:''},value={...before,permissions:{'article.read':false}};
 const results=await Promise.allSettled([a.write('user:2',0,before,value,1,'双连接A'),b.write('user:2',0,before,value,1,'双连接B')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM authorization_revisions WHERE subject=?').get('user:2')).n,1);
 assert.deepEqual(JSON.parse((await db.prepare('SELECT permissions FROM users WHERE id=2').get()).permissions),value.permissions);
 const restored=createAuthorizationState(db);await restored.init();assert.equal((await restored.hydrate(await db.prepare('SELECT * FROM users WHERE id=2').get())).authorizationVersion,1);
 const app=createApp({database:db,authLimit(q,s,n){n();}}),server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();});
 async function call(id,path,method='GET',body){const r=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{method,headers:{Authorization:'Bearer pg-unified-'+id,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};}
 assert.equal((await call(2,'/articles')).status,403);assert.equal((await call(2,'/management/articles')).status,200);assert.equal((await call(2,'/content-media/management')).status,403);
 const old=await call(1,'/management/role-policy');const enabled={...old.data.enabled,'article.read':false};assert.equal((await call(1,'/management/role-policy','PUT',{enabled,version:old.data.version})).status,200);
 assert.equal((await call(1,'/management/role-policy','PUT',{enabled,version:old.data.version})).status,409);assert.equal((await call(3,'/articles')).status,403);
 assert.deepEqual(JSON.parse((await db.prepare("SELECT permissions FROM role_policy WHERE role='user'").get()).permissions),enabled);
 console.log(JSON.stringify({schema,engine:'real PostgreSQL',loopback:true,concurrentWriters:2,retained:true}));
});
