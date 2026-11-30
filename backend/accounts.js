const express = require('express');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { validateCredentials, tokenHash } = require('./security');
const { PERMISSIONS, effectivePermissions, publicUser, permissionReport } = require('./permissions');
const { createVerification, normalizeContact } = require('./verification');

const { createMailBudget } = require('./mail-budget');
function createAccounts({ db, passwords, emailSender, mailPolicy, ownerEntryHash, ownerDeviceSetupHash, localDeviceEnrollment = false }) {
  const authorization = require('./authorization-state').createAuthorizationState(db);
  const budget = createMailBudget(db, mailPolicy);
  const verification = createVerification(db, emailSender, budget);
  const userRights = ['article.read', 'comment.read', 'comment.create'];
  let policyReady;
  async function rolePolicy() {
    if (!policyReady) policyReady = Promise.resolve(db.ready).then(() => db.prepare('CREATE TABLE IF NOT EXISTS role_policy(role TEXT PRIMARY KEY,permissions TEXT NOT NULL)').run()).catch(error => { policyReady = undefined; throw error; });
    await policyReady;
    const revision = await authorization.latest('policy:user');
    if (revision) return JSON.parse(revision.value);
    const row = await db.prepare("SELECT permissions FROM role_policy WHERE role='user'").get();
    return row ? JSON.parse(row.permissions) : Object.fromEntries(userRights.map(key => [key, true]));
  }
  async function hydrateUser(user) { await authorization.hydrate(user); if (user?.role === 'user') user.rolePolicy = await rolePolicy(); return user; }
  let loginReady;
  function loginTable() {
    if (!loginReady) loginReady = Promise.resolve(db.ready).then(() => db.prepare('CREATE TABLE IF NOT EXISTS account_last_login(user_id INTEGER PRIMARY KEY,logged_at BIGINT NOT NULL,device TEXT NOT NULL)').run()).catch(error => { loginReady = undefined; throw error; });
    return loginReady;
  }
  let securityReady;
  function securityTables() {
    if (!securityReady) securityReady = Promise.resolve(db.ready).then(async () => {
      await db.prepare('CREATE TABLE IF NOT EXISTS owner_trusted_device(user_id INTEGER PRIMARY KEY,device_hash TEXT NOT NULL,created_at BIGINT NOT NULL)').run();
      await db.prepare('CREATE TABLE IF NOT EXISTS owner_login_reports(event_key TEXT PRIMARY KEY,user_id INTEGER NOT NULL,logged_at BIGINT NOT NULL,device TEXT NOT NULL)').run();
    }).catch(error => { securityReady = undefined; throw error; });
    return securityReady;
  }
  async function trustedDevice(req, user = req.user) {
    await securityTables();
    const secret = req.get('x-owner-device');
    if (!/^[a-f0-9]{64}$/.test(secret || '')) return false;
    const row = await db.prepare('SELECT device_hash FROM owner_trusted_device WHERE user_id=?').get(user.id);
    return !!row && timingSafeEqual(Buffer.from(row.device_hash, 'hex'), Buffer.from(tokenHash(secret), 'hex'));
  }
  function canEnrollLocally(req) {
    return localDeviceEnrollment && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  }
  async function recordLogin(req, user) {
    await loginTable();
    const ua = req.get('user-agent') || '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '未知浏览器';
    const system = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS/iPadOS' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '未知系统';
    await db.prepare('INSERT INTO account_last_login(user_id,logged_at,device) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET logged_at=excluded.logged_at,device=excluded.device').run(user.id, Date.now(), system + ' · ' + browser);
    if (user.role === 'owner') await securityTables();
    const bound = user.role === 'owner' && await db.prepare('SELECT user_id FROM owner_trusted_device WHERE user_id=?').get(user.id);
    if (bound && !await trustedDevice(req, user)) {
      await db.prepare('INSERT INTO owner_login_reports(event_key,user_id,logged_at,device) VALUES (?,?,?,?)').run(randomBytes(16).toString('hex'), user.id, Date.now(), system + ' · ' + browser);
      await db.prepare('DELETE FROM owner_login_reports WHERE logged_at<?').run(Date.now() - 90 * 86400_000);
    }
  }
  const fail = (res, status, error) => res.status(status).json({ error });
  const signedIn = (req, res, next) => req.user ? next() : fail(res, 401, '请先登录');
  function requireVerified(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    if (!req.user.verified_at) return fail(res, 403, '请先完成邮箱验证码绑定');
    next();
  }
  function requirePermission(permission) {
    return async (req, res, next) => {
      if(!req.user&&!['article.read','comment.read'].includes(permission))return fail(res,401,'请先登录');
      await hydrateUser(req.user);
      if(req.user?.banned)return fail(res,403,'账号已停用');
      if (!['article.read','comment.read','comment.create','personal.notes','personal.ledger'].includes(permission)&&req.user?.role!=='owner'&&!effectivePermissions(req.user).includes('admin.access'))return fail(res,403,'没有后台访问权限');
      if (!['article.read', 'comment.read', 'comment.create','personal.notes','personal.ledger'].includes(permission) && req.user && !['owner', 'admin'].includes(req.user.role)) return fail(res, 403, '管理功能仅向站主和管理员开放');
      if (effectivePermissions(req.user).includes(permission)) return next();
      if (!req.user) return fail(res, 401, '请先登录');
      return fail(res, 403, req.user.verified_at ? '当前账号没有此操作权限' : '请先完成邮箱验证码绑定');
    };
  }
  function requireStaff(req, res, next) {
    return requireVerified(req, res, () => ['owner', 'admin'].includes(req.user.role) && effectivePermissions(req.user).includes('admin.access') ? next() : fail(res, 403, '管理后台仅向站主和管理员开放'));
  }
  function ownerOnly(req, res, next) {
    if (req.user?.role !== 'owner' || !req.user.verified_at) return fail(res, 403, '只有已验证的站主可以管理角色和授权');
    next();
  }
  async function checkRequest(req, res, next) {
    if (req.path === '/api/health') return next();
    await hydrateUser(req.user);
    if (req.user?.banned) return fail(res, 403, '此账号已被封禁，请联系站主');
    let visitor = req.get('x-visitor-token');
    if (!/^[a-f0-9]{64}$/.test(visitor || '')) visitor = randomBytes(32).toString('hex');
    res.set('X-Visitor-Token', visitor);
    const key = tokenHash(visitor);
    const record = await db.prepare('SELECT * FROM visitors WHERE key=?').get(key);
    req.visitorKey = key;
    if (record?.banned && req.user?.role !== 'owner') return fail(res, 403, '当前访客已被限制访问，请联系站主');
    next();
  }
  async function audit(req, action, target, details) {
    await db.prepare('INSERT INTO moderation_events(event_key,actor_id,action,target,details,created_at) VALUES (?,?,?,?,?,?)')
      .run(randomBytes(16).toString('hex'), req.user.id, action, String(target), JSON.stringify(details), Date.now());
  }
  function authRouter(authLimit, issueSession) {
    const router = express.Router();
    function validEntry(value) {
      return /^[a-f0-9]{64}$/.test(ownerEntryHash || '') && typeof value === 'string' && value.length <= 128 && timingSafeEqual(Buffer.from(tokenHash(value), 'hex'), Buffer.from(ownerEntryHash, 'hex'));
    }
    router.post('/owner-entry', authLimit, (req, res) => {
      if (!ownerEntryHash) return fail(res, 503, '站主专属入口尚未配置，请先运行配置站主入口工具');
      if (!validEntry(req.body?.entryCode)) return fail(res, 401, '入口口令不正确');
      res.json({ message: '入口验证通过，请继续输入站主账号和密码' });
    });
    router.post('/owner-login', authLimit, async (req, res) => {
      if (!validEntry(req.body?.entryCode)) return fail(res, 401, '入口验证失效，请重新打开站主入口');
      const { username, password } = req.body || {};
      if (typeof username !== 'string' || username.length > 32 || typeof password !== 'string' || !password || password.length > 128) return fail(res, 401, '站主账号或密码错误');
      const user = await hydrateUser(await db.prepare('SELECT * FROM users WHERE username=?').get(username));
      const matches = await passwords.verifyPassword(password, user?.password_hash || '00000000000000000000000000000000:' + '00'.repeat(64));
      if (!matches || user?.role !== 'owner' || user.banned) return fail(res, 401, '站主账号或密码错误');
      await recordLogin(req, user);
      res.json(await issueSession(user));
    });
    router.get('/options', (req, res) => res.json({ emailVerification: verification.available, phoneVerification: false, passwordMin: 6, passwordMax: 14 }));
    router.post('/verification-code', authLimit, async (req, res) => {
      const { contactType = 'email', contact: value, purpose } = req.body || {};
      const contact = normalizeContact(contactType, value);
      if (!contact) return fail(res, 400, contactType === 'phone' ? '手机验证码尚未启用，请使用邮箱' : '请输入有效邮箱');
      if (!['register', 'bind', 'reset-password'].includes(purpose)) return fail(res, 400, '验证码用途不正确');
      if (purpose === 'bind' && !req.user) return fail(res, 401, '请先登录');
      if (purpose === 'bind' && req.user.verified_at) return fail(res, 400, '当前账号已经绑定；更换绑定需要单独核验');
      if (purpose === 'bind' && req.user.contact_value && req.user.contact_value !== contact) return fail(res, 400, '请验证预留的邮箱地址');
      const known = purpose === 'reset-password' ? await db.prepare("SELECT id FROM users WHERE contact_type='email' AND contact_value=?").get(contact) : null;
      if (purpose === 'reset-password' && !known) {
        if (!verification.available) return fail(res, 503, '邮箱验证码服务尚未配置');
        return res.json({ verificationId: randomBytes(32).toString('hex'), expiresIn: 300, retryAfter: 60, message: '若此邮箱已绑定账号，将收到验证码' });
      }
      const result = await verification.send({ contact, purpose, userId: purpose === 'bind' ? req.user.id : known?.id || null, context: { browser: req.visitorKey, ip: req.mailIp, account: req.user?.id || known?.id, owner: req.user?.role === 'owner' && !!req.user.verified_at } });
      res.json(purpose === 'reset-password' ? { ...result, message: '若此邮箱已绑定账号，将收到验证码' } : result);
    });
    router.post('/register', authLimit, async (req, res) => {
      const { username, password, verificationId, code, contactType = 'email', contact: value } = req.body || {};
      if (!validateCredentials(username, password)) return fail(res, 400, '用户名须为2—32位汉字、字母、数字、下划线或短横线；密码须为6—14位');
      const contact = normalizeContact(contactType, value);
      if (!contact) return fail(res, 400, '注册必须绑定有效邮箱');
      if (!await verification.consume({ id: verificationId, code, contact, purpose: 'register' })) return fail(res, 400, '验证码不正确、已过期或已使用，请重新获取');
      try {
        const result = await db.prepare("INSERT INTO users(username,password_hash,role,contact_type,contact_value,verified_at) VALUES (?,?,'user','email',?,?)")
          .run(username, await passwords.hashPassword(password), contact, new Date().toISOString());
        const user = await db.prepare('SELECT * FROM users WHERE id=?').get(Number(result.lastInsertRowid));
        await recordLogin(req, user);
        res.status(201).json(await issueSession(user));
      } catch (error) {
        if (error.code === '23505' || error.message.includes('UNIQUE')) return fail(res, 409, '用户名或邮箱已被使用');
        throw error;
      }
    });
    router.post(['/login', '/staff-login'], authLimit, async (req, res) => {
      const { username, password } = req.body || {};
      // Existing longer passwords can still authenticate; newly set passwords are 6–14.
      if (typeof username !== 'string' || typeof password !== 'string' || username.length > 32 || password.length > 128 || !password) return fail(res, 401, '用户名或密码错误');
      const user = await hydrateUser(await db.prepare('SELECT * FROM users WHERE username=?').get(username));
      const matches = await passwords.verifyPassword(password, user?.password_hash || '00000000000000000000000000000000:' + '00'.repeat(64));
      if (!user || !matches) return fail(res, 401, '用户名或密码错误');
      if (user.banned) return fail(res, 403, '此账号已被封禁，请联系站主');
      if (req.path === '/staff-login' && (!['owner', 'admin'].includes(user.role) || !user.verified_at)) return fail(res, 403, '管理后台仅向已验证的站主和管理员开放');
      if (user.role === 'owner' && ownerEntryHash) return fail(res, 403, '请使用站主专属入口登录');
      await recordLogin(req, user);
      res.json(await issueSession(user));
    });
    router.get('/me', signedIn, (req, res) => res.json(publicUser(req.user)));
    router.patch('/settings', requireVerified, authLimit, async (req, res) => {
      const { currentPassword, username, newPassword } = req.body || {};
      if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128 || !await passwords.verifyPassword(currentPassword, req.user.password_hash)) return fail(res, 401, '当前密码不正确');
      const name = username === undefined ? req.user.username : username;
      if (!validateCredentials(name, newPassword === undefined ? 'check123' : newPassword)) return fail(res, 400, '用户名须为2—32位汉字、字母、数字、下划线或短横线；新密码须为6—14位');
      const hash = newPassword === undefined ? req.user.password_hash : await passwords.hashPassword(newPassword);
      try {
        await db.prepare('UPDATE users SET username=?,password_hash=? WHERE id=?').run(name, hash, req.user.id);
      } catch (error) {
        if (error.code === '23505' || error.message.includes('UNIQUE')) return fail(res, 409, '用户名已被使用');
        throw error;
      }
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
      res.json({ message: '设置已保存，所有设备的旧登录已退出，请重新登录' });
    });
    router.post('/logout', signedIn, async (req, res) => {
      await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(req.get('authorization').slice(7)));
      res.status(204).end();
    });
    router.post('/contact', signedIn, authLimit, async (req, res) => {
      if (req.user.verified_at) return fail(res, 400, '账号已经完成绑定');
      const contact = normalizeContact(req.body?.contactType || 'email', req.body?.contact);
      if (!contact || (req.user.contact_value && req.user.contact_value !== contact)) return fail(res, 400, '请输入有效的预留邮箱');
      if (!await verification.consume({ id: req.body.verificationId, code: req.body.code, contact, purpose: 'bind', userId: req.user.id })) return fail(res, 400, '验证码不正确、已过期或已使用');
      try {
        await db.prepare("UPDATE users SET contact_type='email',contact_value=?,verified_at=? WHERE id=? AND verified_at IS NULL").run(contact, new Date().toISOString(), req.user.id);
      } catch (error) {
        if (error.code === '23505' || error.message.includes('UNIQUE')) return fail(res, 409, '此邮箱已被其他账号绑定');
        throw error;
      }
      res.json(publicUser(await hydrateUser(await db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id))));
    });
    router.post('/password/reset', authLimit, async (req, res) => {
      const contact = normalizeContact('email', req.body?.contact);
      const password = req.body?.password;
      if (!validateCredentials('reset', password) || !contact) return fail(res, 400, '请输入有效邮箱和6—14位新密码');
      const user = await db.prepare("SELECT * FROM users WHERE contact_type='email' AND contact_value=?").get(contact);
      if (!user || !await verification.consume({ id: req.body.verificationId, code: req.body.code, contact, purpose: 'reset-password', userId: user.id })) return fail(res, 400, '验证码不正确、已过期或已使用');
      const hash = await passwords.hashPassword(password);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      await db.prepare('UPDATE users SET password_hash=?,verified_at=COALESCE(verified_at,?) WHERE id=?').run(hash, new Date().toISOString(), user.id);
      res.json({ message: '密码已重置，请使用新密码登录' });
    });
    return router;
  }
  function managementRouter(authLimit) {
    const router = express.Router();
    router.param('id', (req, res, next, id) => /^[1-9]\d*$/.test(id) && Number(id) <= 2147483647 ? next() : fail(res, 404, '账号不存在'));
    router.use(requireVerified);
    const canList = (req, res, next) => req.user.role === 'owner' || effectivePermissions(req.user).includes('admin.access') && effectivePermissions(req.user).includes('user.view') ? next() : fail(res, 403, '没有账号管理权限');
    router.get('/authorization/:role', ownerOnly, async(req,res)=>{
      if(!['user','admin'].includes(req.params.role))return fail(res,404,'身份不存在');
      const row=await authorization.latest('role:'+req.params.role);const sample=await hydrateUser({role:req.params.role,verified_at:'verified',permissions:'{}'});
      res.json({role:req.params.role,version:Number(row?.version||0),defaults:row?JSON.parse(row.value):{},permissions:PERMISSIONS,effective:permissionReport(sample),affected:Number((await db.prepare('SELECT COUNT(*) AS n FROM users WHERE role=?').get(req.params.role)).n)});
    });
    router.put('/authorization/:role', ownerOnly, async(req,res)=>{
      if(!['user','admin'].includes(req.params.role))return fail(res,404,'身份不存在');
      const value=req.body?.defaults;if(!value||Array.isArray(value)||typeof value!=='object'||Object.entries(value).some(([k,v])=>!Object.hasOwn(PERMISSIONS,k)||typeof v!=='boolean'))return fail(res,400,'角色默认格式无效');
      const row=await authorization.latest('role:'+req.params.role);try{const version=await authorization.write('role:'+req.params.role,req.body.version,row?JSON.parse(row.value):{},value,req.user.id,req.body.reason);res.json({version,defaults:value,message:'角色默认已更新，个人例外和全站硬限制保持优先顺序'});}catch(e){if(e.status)return fail(res,e.status,e.message);throw e;}
    });
    router.get('/authorization-events',ownerOnly,async(req,res)=>res.json(await authorization.events()));
    router.get('/role-policy', ownerOnly, async (req, res) => res.json({ permissions: Object.fromEntries(userRights.map(key => [key, PERMISSIONS[key]])), enabled: await rolePolicy(), version:Number((await authorization.latest('policy:user'))?.version||0) }));
    router.put('/role-policy', ownerOnly, async (req, res) => {
      const value = req.body?.enabled;
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== userRights.length || userRights.some(key => typeof value[key] !== 'boolean') || Object.keys(value).some(key => !userRights.includes(key))) return fail(res, 400, '请提交完整的普通用户权限开关');
      let version;
      try { version=await authorization.write('policy:user',req.body.version,await rolePolicy(),value,req.user.id,'普通用户全站硬限制'); }
      catch(e){if(e.status)return fail(res,e.status,e.message);throw e;}
      await audit(req, 'role.permissions', 'user', value);
      res.json({ message: '普通用户权限已更新，下一次请求立即生效', enabled: value,version });
    });
    router.get('/device-status', ownerOnly, async (req, res) => {
      await securityTables();
      const bound = !!await db.prepare('SELECT user_id FROM owner_trusted_device WHERE user_id=?').get(req.user.id);
      const local = canEnrollLocally(req);
      res.json({ bound, trusted: await trustedDevice(req), enrollmentAvailable: !bound && (local || /^[a-f0-9]{64}$/.test(ownerDeviceSetupHash || '')), requiresSetupCode: !local });
    });
    router.post('/trusted-device', ownerOnly, authLimit, async (req, res) => {
      const code = req.body?.setupCode;
      const setupValid = /^[a-f0-9]{64}$/.test(ownerDeviceSetupHash || '') && typeof code === 'string' && code.length <= 128 && timingSafeEqual(Buffer.from(ownerDeviceSetupHash, 'hex'), Buffer.from(tokenHash(code), 'hex'));
      if (!canEnrollLocally(req) && !setupValid) return fail(res, 403, '设备绑定授权码不正确或尚未配置');
      const { currentPassword } = req.body || {};
      if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128 || !await passwords.verifyPassword(currentPassword, req.user.password_hash)) return fail(res, 401, '当前密码不正确');
      const secret = req.get('x-owner-device');
      if (!/^[a-f0-9]{64}$/.test(secret || '')) return fail(res, 400, '设备凭证无效');
      await securityTables();
      const result = await db.prepare('INSERT INTO owner_trusted_device(user_id,device_hash,created_at) VALUES (?,?,?) ON CONFLICT(user_id) DO NOTHING').run(req.user.id, tokenHash(secret), Date.now());
      if (!result.changes) return fail(res, 409, '已绑定设备，不能通过其他浏览器替换');
      res.json({ message: '当前浏览器已绑定为唯一报备查看设备' });
    });
    router.get('/login-reports', ownerOnly, async (req, res) => {
      if (!await trustedDevice(req)) return fail(res, 403, '只有已绑定的本机浏览器能查看登录报备');
      await db.prepare('DELETE FROM owner_login_reports WHERE logged_at<?').run(Date.now() - 90 * 86400_000);
      const records = await db.prepare('SELECT event_key,logged_at,device FROM owner_login_reports WHERE user_id=? ORDER BY logged_at DESC LIMIT 100').all(req.user.id);
      res.json(records.map(record => ({ id: record.event_key, time: Number(record.logged_at), device: record.device })));
    });
    router.get('/email-budget', ownerOnly, async (req, res) => res.json(await budget.status()));
    router.patch('/email-budget', ownerOnly, async (req, res) => {
      const result = await budget.calibrate(req.body?.remaining, req.body?.resetAt);
      await audit(req, 'email.calibrate', 'budget', { remaining: req.body.remaining, resetAt: req.body.resetAt });
      res.json(result);
    });
    router.get('/users', canList, async (req, res) => {
      await loginTable();
      const users = await db.prepare('SELECT id,username,role,contact_type,contact_value,verified_at,banned,ban_reason,permissions,created_at FROM users ORDER BY id DESC LIMIT 200').all();
      const policy = await rolePolicy();
      for(const user of users){await hydrateUser(user);user.rolePolicy=policy;}
      const logins = req.user.role === 'owner' ? await db.prepare('SELECT * FROM account_last_login').all() : [];
      res.json({ permissions: PERMISSIONS, users: users.map(user => ({ id: user.id, username: user.username, role: user.role, verified: !!user.verified_at, banned: !!user.banned, banReason: user.ban_reason,
        ...(req.user.role==='owner'?{contact:user.contact_value||''}:{}),
        ...(req.user.role === 'owner' ? { lastLogin: (() => { const login = logins.find(item => item.user_id === user.id); return login ? { time: Number(login.logged_at), device: login.device } : null; })() } : {}),
        authorizationVersion:user.authorizationVersion,permissionSources:permissionReport(user),overrides: JSON.parse(user.permissions || '{}'), permissions: effectivePermissions(user), created_at: user.created_at })) });
    });
    router.patch('/users/:id', ownerOnly, async (req, res) => {
      const target = await hydrateUser(await db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id));
      if (!target) return fail(res, 404, '账号不存在');
      if (target.role === 'owner') return fail(res, 403, '站主身份不可通过此接口修改');
      const role = req.body?.role ?? target.role;
      const overrides = req.body?.permissions ?? JSON.parse(target.permissions || '{}');
      if (!['user', 'admin'].includes(role) || !overrides || Array.isArray(overrides) || typeof overrides !== 'object' || Object.entries(overrides).some(([key, value]) => !Object.hasOwn(PERMISSIONS, key) || typeof value !== 'boolean')) return fail(res, 400, '角色或授权内容不正确');
      try{await authorization.write('user:'+target.id,req.body.version,{role:target.role,permissions:JSON.parse(target.permissions||'{}'),banned:!!target.banned,reason:target.ban_reason||''},{role,permissions:overrides,banned:!!target.banned,reason:target.ban_reason||''},req.user.id,req.body.reason);}catch(e){if(e.status)return fail(res,e.status,e.message);throw e;}
      res.json({ message: '角色与权限已更新' });
    });
    router.post('/users/:id/ban', requirePermission('user.ban'), async (req, res) => {
      const target = await hydrateUser(await db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id));
      if (!target) return fail(res, 404, '账号不存在');
      if (target.role === 'owner' || target.id === req.user.id || (req.user.role !== 'owner' && target.role !== 'user')) return fail(res, 403, '不能封禁自己、站主或同级及更高身份账号');
      if (typeof req.body?.banned !== 'boolean' || (req.body.reason !== undefined && (typeof req.body.reason !== 'string' || req.body.reason.length > 200))) return fail(res, 400, '封禁状态或原因不正确');
      try{await authorization.write('user:'+target.id,req.body.version,{role:target.role,permissions:JSON.parse(target.permissions||'{}'),banned:!!target.banned,reason:target.ban_reason||''},{role:target.role,permissions:JSON.parse(target.permissions||'{}'),banned:req.body.banned,reason:req.body.reason||''},req.user.id,req.body.reason);}catch(e){if(e.status)return fail(res,e.status,e.message);throw e;}
      if (req.body.banned) await db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
      await audit(req, 'user.ban', target.id, { banned: req.body.banned, reason: req.body.reason || '' });
      res.json({ message: req.body.banned ? '账号已封禁，登录会话已失效' : '账号已解除封禁' });
    });
    router.get('/visitors', requirePermission('visitor.ban'), async (req, res) => {
      await budget.init();
      const records = await db.prepare('SELECT v.key,p.first_seen,p.last_seen,v.banned,v.ban_reason FROM page_visitors p JOIN visitors v ON v.key=p.key ORDER BY p.last_seen DESC LIMIT 100').all();
      res.json(records.map(record => ({ key: record.key, current: record.key === req.visitorKey, label: '访客 ' + record.key.slice(0, 10), firstSeen: Number(record.first_seen), lastSeen: Number(record.last_seen), banned: !!record.banned, banReason: record.ban_reason })));
    });
    router.post('/visitors/:key/ban', requirePermission('visitor.ban'), async (req, res) => {
      if (!/^[a-f0-9]{64}$/.test(req.params.key) || typeof req.body?.banned !== 'boolean' || (req.body.reason !== undefined && (typeof req.body.reason !== 'string' || req.body.reason.length > 200))) return fail(res, 400, '访客或封禁状态不正确');
      if (req.params.key === req.visitorKey) return fail(res, 400, '不能封禁当前正在使用的访客标识');
      const result = await db.prepare('UPDATE visitors SET banned=?,ban_reason=? WHERE key=?').run(req.body.banned ? 1 : 0, req.body.reason || '', req.params.key);
      if (!result.changes) return fail(res, 404, '访客不存在');
      await audit(req, 'visitor.ban', req.params.key, { banned: req.body.banned });
      res.json({ message: req.body.banned ? '访客已封禁' : '访客已解除封禁' });
    });
    router.get('/events', ownerOnly, async (req, res) => res.json(await db.prepare('SELECT event_key,actor_id,action,target,details,created_at FROM moderation_events ORDER BY created_at DESC LIMIT 100').all()));
    return router;
  }
  async function recordVisit(req) {
    await budget.init();
    const now = Date.now();
    await db.prepare('INSERT INTO visitors(key,first_seen,last_seen) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET last_seen=excluded.last_seen').run(req.visitorKey, now, now);
    await db.prepare('INSERT INTO page_visitors(key,first_seen,last_seen) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET last_seen=excluded.last_seen').run(req.visitorKey, now, now);
  }
  return { hydrateUser, recordVisit, checkRequest, requireVerified, requireStaff, requirePermission, authRouter, managementRouter };
}
module.exports = { createAccounts };
