const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createApp}=require('../app'),{tokenHash}=require('../security');
test('个人工具：真实隔离API的账号边界、版本、重复请求和整数分',async t=>{
 const app=createApp({dbPath:':memory:',authLimit(q,s,n){n();}}),db=app.locals.db;await db.ready;
 for(const [id,role]of [[1,'user'],[2,'user'],[3,'admin'],[4,'owner']]){await db.prepare('INSERT INTO users(id,username,password_hash,role,verified_at) VALUES (?,?,?,?,?)').run(id,'tester'+id,'test',role,id===2?null:'2026-01-01');await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('tool-'+id),id,Date.now()+100000);}
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(async()=>{await new Promise(r=>server.close(r));await db.close();});
 async function call(path,method='GET',body,user=1){const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/personal/'+path,{method,headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer tool-'+user}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:r.status===204?null:await r.json()};}
 assert.equal((await call('notes','GET',null,null)).status,401);assert.equal((await call('notes','GET',null,2)).status,403);
 const id=randomUUID(),note={revision:0,title:'note',body:'private'};assert.equal((await call('notes/'+id,'PUT',note)).status,200);
 assert.equal((await call('notes/'+id,'PUT',note)).status,200,'lost-response retry');
 for(const user of [3,4]){assert.deepEqual((await call('notes','GET',null,user)).data,[]);assert.equal((await call('notes/'+id,'DELETE',{revision:1},user)).status,204);}
 assert.equal((await call('notes','GET')).data.length,1);
 assert.equal((await call('notes/'+id,'PUT',{...note,revision:1,body:'new'})).status,200);
 assert.equal((await call('notes/'+id,'PUT',{...note,revision:1,body:'stale'})).status,409);
 assert.equal((await call('notes/'+id,'DELETE',{revision:1})).status,409);
 assert.equal((await call('notes/'+id,'DELETE',{revision:2})).status,204);
 const ledger=randomUUID(),entry={revision:0,cents:123,direction:'expense',date:'2026-11-27',category:'餐饮',memo:''};
 assert.equal((await call('ledger/'+ledger,'PUT',entry)).status,200);
 assert.equal((await call('ledger/'+randomUUID(),'PUT',{...entry,cents:1.2})).status,400);
 assert.equal((await call('ledger/'+randomUUID(),'PUT',{...entry,date:'2026-02-30'})).status,400);
 assert.equal((await call('ledger','GET')).data[0].cents,123);
});
test('个人工具：真实PostgreSQL迁移幂等与字段', {skip:!process.env.WORKER_TEST_DATABASE_URL},async()=>{
 const {Pool}=require('pg'),{createPostgresDatabase}=require('../postgres'),{createPersonalTools}=require('../personal-tools');const schema='tools_'+randomUUID().replaceAll('-','');const control=new Pool({connectionString:process.env.WORKER_TEST_DATABASE_URL});await control.query('CREATE SCHEMA '+schema);const pool=new Pool({connectionString:process.env.WORKER_TEST_DATABASE_URL,options:'-c search_path='+schema+',public'}),db=createPostgresDatabase(pool);let server;
 try{await db.ready;const express=require('express'),app=express();app.use(express.json());app.use((q,s,n)=>{q.user={id:1};n();});await db.prepare('INSERT INTO users(id,username,password_hash,role) VALUES (?,?,?,?)').run(1,'isolated','test','user');app.use('/personal',createPersonalTools({db,requireVerified:(q,s,n)=>n()}));server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/personal/notes';for(let i=0;i<2;i++)assert.equal((await fetch(base)).status,200);assert.equal((await fetch(base+'/'+randomUUID(),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:0,title:'pg',body:'real'})})).status,200);assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM personal_entries')).rows[0].n,1);
 }finally{if(server)await new Promise(r=>server.close(r));await db.close();await control.query('DROP SCHEMA '+schema+' CASCADE');await control.end();}
});
