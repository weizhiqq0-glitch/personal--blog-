const {tokenHash}=require('./security');
const {codeHash}=require('./verification');
const receiptTable='CREATE TABLE IF NOT EXISTS registration_receipts(request_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),request_digest TEXT NOT NULL,created_at BIGINT NOT NULL)';
const error=(status,message)=>Object.assign(Error(message),{status});
function createRegistration({db,passwords,requirePreparedSchema=false}){
 let ready;
 async function init(){if(!ready)ready=Promise.resolve(db.ready).then(()=>db.prepare(requirePreparedSchema?'SELECT request_hash,user_id,request_digest,created_at FROM registration_receipts LIMIT 0':receiptTable).run()).catch(e=>{ready=undefined;throw e;});await ready;}
 async function register({username,password,contact,verificationId,code}){
  if(!/^[a-f0-9]{64}$/.test(verificationId||'')||!/^\d{6}$/.test(code||''))throw error(400,'验证码格式不正确');
  await init();const key=tokenHash(verificationId),proof=codeHash(verificationId,code),digest=tokenHash(JSON.stringify([username.toLowerCase(),contact,codeHash(verificationId,code)])),now=Date.now();
  async function recovered(){const row=await db.prepare('SELECT r.created_at AS receipt_created_at,r.request_digest,u.* FROM registration_receipts r JOIN users u ON u.id=r.user_id WHERE r.request_hash=?').get(key);if(!row)return null;
   if(row.request_digest!==digest||row.contact_value!==contact||row.username.toLowerCase()!==username.toLowerCase())throw error(400,'验证码与原注册身份或内容不匹配');if(Number(row.receipt_created_at)<Date.now()-15*60000||!await passwords.verifyPassword(password,row.password_hash))throw error(409,'注册请求与原提交不一致或确认期限已过，请使用已有账号登录');return row;}
  const previous=await recovered();if(previous)return previous;
  // Failed proofs count against the existing five-attempt challenge limit.
  const challenge=await db.prepare('UPDATE verification_challenges SET attempts=attempts+1 WHERE request_hash=? AND consumed_at IS NULL AND expires_at>? AND attempts<5 RETURNING *').get(key,now);
  if(!challenge){const raced=await recovered();if(raced)return raced;throw error(400,'验证码不正确、已过期或已使用，请重新获取');}
  if(challenge.contact_value!==contact||challenge.purpose!=='register'||challenge.user_id!==null||challenge.code_hash!==proof)throw error(400,'验证码不正确、已过期或已使用，请重新获取');
  const hash=await passwords.hashPassword(password);
  await db.batch([
   {sql:'UPDATE verification_challenges SET attempts=attempts WHERE request_hash=? AND consumed_at IS NULL',values:[key]},
   {sql:"INSERT INTO users(username,password_hash,role,contact_type,contact_value,verified_at) SELECT ?,?,'user','email',?,? FROM verification_challenges WHERE request_hash=? AND code_hash=? AND contact_value=? AND purpose='register' AND user_id IS NULL AND consumed_at IS NULL AND expires_at>? AND attempts<=5",values:[username,hash,contact,new Date(now).toISOString(),key,proof,contact,Date.now()]},
   {sql:"INSERT INTO registration_receipts(request_hash,user_id,request_digest,created_at) SELECT ?,u.id,?,? FROM users u JOIN verification_challenges c ON c.request_hash=? WHERE lower(u.username)=lower(?) AND u.contact_type='email' AND u.contact_value=? AND c.code_hash=? AND c.contact_value=? AND c.consumed_at IS NULL AND c.expires_at>? AND c.attempts<=5 ON CONFLICT(request_hash) DO NOTHING",values:[key,digest,now,key,username,contact,proof,contact,Date.now()]},
   {sql:'UPDATE verification_challenges SET consumed_at=? WHERE request_hash=? AND EXISTS(SELECT 1 FROM registration_receipts WHERE request_hash=?)',values:[now,key,key]},
  ]);
  const user=await recovered();if(!user)throw error(400,'验证码已过期或无法确认注册，请检查后再提交');return user;
 }
 return {register};
}
module.exports={createRegistration,receiptTable};
