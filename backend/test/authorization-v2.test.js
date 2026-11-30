const {test}=require('node:test'),assert=require('node:assert/strict');const {createApp}=require('../app'),{tokenHash}=require('../security'),{effectivePermissions,permissionReport}=require('../permissions');
test('个人允许覆盖角色默认，但不能越过硬限制与身份上限',()=>{
 const u={id:1,role:'admin',verified_at:'yes',roleDefaults:{'article.create':false},permissions:JSON.stringify({'article.create':true,'article.read':false})};assert.ok(effectivePermissions(u).includes('article.create'));assert.ok(!effectivePermissions(u).includes('article.read'));assert.equal(permissionReport(u)['article.create'].source,'个人允许');
 const normal={...u,role:'user',roleDefaults:{'article.read':false},permissions:'{"article.read":true,"article.delete":true}'};assert.ok(effectivePermissions(normal).includes('article.read'));assert.ok(!effectivePermissions(normal).includes('article.delete'));normal.rolePolicy={'article.read':false};assert.ok(!effectivePermissions(normal).includes('article.read'));normal.banned=1;assert.equal(effectivePermissions(normal).length,0);
});
test('真实API：原子授权审计、并发保护、即时撤权、敏感字段、停用与自锁',async t=>{
 const app=createApp({dbPath:':memory:',authLimit(q,s,n){n();}}),db=app.locals.db;await db.ready;const server=app.listen(0,'127.0.0.1');t.after(()=>{server.closeAllConnections();server.close();db.close();});await new Promise(r=>server.once('listening',r));
 for(const [id,role]of [[1,'owner'],[2,'admin'],[3,'user']]){await db.prepare('INSERT INTO users(id,username,password_hash,role,verified_at,contact_type,contact_value) VALUES (?,?,?,?,?,?,?)').run(id,'person'+id,'unused',role,'yes','email','person'+id+'@example.test');await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('v2-'+id),id,Date.now()+60000);}
 const base='http://127.0.0.1:'+server.address().port;async function call(id,path,method='GET',body){const r=await fetch(base+'/api'+path,{method,headers:{...(id?{Authorization:'Bearer v2-'+id}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:r.status===204?null:await r.json()};}
 const role=await call(1,'/management/authorization/admin');assert.equal(role.status,200);assert.equal((await call(2,'/management/authorization/admin')).status,403);
 const hard=await call(1,'/management/role-policy');assert.equal(hard.body.version,0);
 const newPolicy={'article.read':false,'comment.read':true,'comment.create':true};
 assert.equal((await call(1,'/management/role-policy','PUT',{enabled:newPolicy,version:0})).status,200);
 assert.equal((await call(1,'/management/role-policy','PUT',{enabled:newPolicy,version:0})).status,409);
 assert.equal((await call(3,'/articles')).status,403);
 assert.equal((await call(1,'/management/authorization/admin','PUT',{version:0,defaults:{'article.create':false,'article.read':false}})).status,200);
 assert.equal((await call(2,'/articles','POST',{title:'不得新增',content:'x'})).status,403);assert.equal((await call(2,'/articles')).status,403);assert.equal((await call(2,'/management/articles')).status,200);
 const list=await call(2,'/management/users');assert.equal(list.status,200);assert.ok(list.body.users.every(u=>!Object.hasOwn(u,'contact')));
 const edited=await call(1,'/management/users/2','PATCH',{version:0,role:'admin',permissions:{'article.create':true}});assert.equal(edited.status,200);
 assert.equal((await call(2,'/articles','POST',{title:'可新增',content:'x'})).status,201);
 assert.equal((await call(1,'/management/users/2','PATCH',{version:0,role:'admin',permissions:{}})).status,409);
 const versions=await call(1,'/management/authorization-events');assert.equal(versions.status,200);assert.ok(versions.body.some(e=>e.subject==='user:2'&&JSON.parse(e.value).permissions['article.create']===true&&JSON.parse(e.previous).role==='admin'));
 assert.equal((await call(1,'/management/users/1','PATCH',{version:0,role:'user',permissions:{}})).status,403);
 const attempts=await Promise.all([call(1,'/management/users/3','PATCH',{version:0,role:'user',permissions:{'article.read':false}}),call(1,'/management/users/3','PATCH',{version:0,role:'user',permissions:{'article.read':true}})]);assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
 assert.equal((await call(1,'/management/users/2/ban','POST',{version:1,banned:true,reason:'隔离验收'})).status,200);assert.equal((await call(2,'/auth/me')).status,401);
 assert.equal((await call(1,'/management/users/2/ban','POST',{version:2,banned:false})).status,200);assert.equal((await call(2,'/auth/me')).status,401);
 assert.equal((await call(3,'/management/articles')).status,403);assert.equal((await call(null,'/management/articles')).status,401);
 const current=(await call(1,'/management/users')).body.users.find(u=>u.id===2);
 assert.equal((await call(1,'/management/users/2','PATCH',{version:current.authorizationVersion,role:'admin',permissions:{'admin.access':false,'user.view':true}})).status,200);
 await db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(tokenHash('v2-2'),2,Date.now()+60000);
 assert.equal((await call(2,'/management/users')).status,403,'查看用户不能绕过后台总入口拒绝');
 const normal=(await call(1,'/management/users')).body.users.find(u=>u.id===3);
 assert.equal((await call(1,'/management/users/3','PATCH',{version:normal.authorizationVersion,role:'user',permissions:{'personal.notes':false,'personal.ledger':true}})).status,200);
 assert.equal((await call(3,'/personal/notes')).status,403);assert.equal((await call(3,'/personal/ledger')).status,200);
});
