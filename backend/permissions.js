const PERMISSIONS = {
  'article.read': '阅读文章', 'comment.read': '阅读评论', 'comment.create': '发表评论',
  'article.manage': '管理文章', 'comment.moderate': '管理全部评论',
  'user.ban': '管理用户封禁', 'visitor.ban': '管理访客封禁',
  'feedback.manage': '处理问题反馈',
  'site.manage': '管理扩展板块内容',
};
const defaults = {
  guest: ['article.read', 'comment.read'],
  user: ['article.read', 'comment.read', 'comment.create'],
  admin: Object.keys(PERMISSIONS),
  owner: Object.keys(PERMISSIONS),
};
const GRANULAR = {
 'admin.access':'进入管理后台','user.view':'查看用户基本资料','members.view':'查看管理成员列表',
 'article.view':'查看后台文章','article.create':'创建文章','article.edit':'编辑文章','article.delete':'删除文章',
 'comment.view':'查看后台评论','comment.delete':'管理删除评论',
 'content.view':'查看板块管理','content.create':'新增板块内容','content.edit':'编辑板块内容','content.delete':'删除板块内容',
 'feedback.view':'查看问题反馈','feedback.reply':'处理问题反馈','appearance.view':'查看背景管理','appearance.edit':'发布背景','appearance.reset':'恢复默认背景',
 'media.upload':'上传内容图片','personal.notes':'使用本人云笔记','personal.ledger':'使用本人云记账',
};
const INHERITS={
 'user.view':'user.ban','members.view':'admin.access','article.view':'article.manage','article.create':'article.manage','article.edit':'article.manage','article.delete':'article.manage',
 'comment.view':'comment.moderate','comment.delete':'comment.moderate','feedback.view':'feedback.manage','feedback.reply':'feedback.manage',
 'content.view':'site.manage','content.create':'site.manage','content.edit':'site.manage','content.delete':'site.manage','appearance.view':'site.manage','appearance.edit':'site.manage','appearance.reset':'site.manage',
};
const OWNER_ONLY=new Set(['role.authorize','user.sensitive','security.manage','media.inventory','media.delete','audit.view']);
Object.assign(PERMISSIONS,GRANULAR,{'role.authorize':'角色与个人授权（站主）','user.sensitive':'敏感资料（站主）','security.manage':'安全设置（站主）','media.inventory':'查看媒体库存（站主）','media.delete':'删除媒体（站主）','audit.view':'查看授权审计（站主）'});
const legacyAdmin=['article.read','comment.read','comment.create','article.manage','comment.moderate','user.ban','visitor.ban','feedback.manage','site.manage'];
const userKeys=new Set([...defaults.user,'personal.notes','personal.ledger']);
function permissionReport(user){
 const role=user?.role||'guest',verified=!!user?.verified_at;let overrides={};try{overrides=JSON.parse(user?.permissions||'{}');}catch{}
 const roleDefault=user?.roleDefaults||{},base=role==='admin'?legacyAdmin:defaults[role]||defaults.guest;
 return Object.fromEntries(Object.keys(PERMISSIONS).map(key=>{
  let allowed=base.includes(key),source='角色默认';
  if(key==='admin.access'||key==='members.view')allowed=['owner','admin'].includes(role);
  if(key.startsWith('personal.'))allowed=verified;
  if(key==='media.upload')allowed=base.includes('article.manage')||base.includes('site.manage');
  if(INHERITS[key])allowed=base.includes(INHERITS[key])||(key==='members.view'&&role==='admin');
  if(Object.hasOwn(roleDefault,key)){allowed=roleDefault[key];source='已配置角色默认';}
  else if(INHERITS[key]&&Object.hasOwn(roleDefault,INHERITS[key])){allowed=roleDefault[INHERITS[key]];source='已配置角色默认（原组合权限）';}
  const defaultAllowed=allowed;
  if(Object.hasOwn(overrides,key)){allowed=overrides[key];source=allowed?'个人允许':'个人拒绝';}
  else if(INHERITS[key]&&Object.hasOwn(overrides,INHERITS[key])){allowed=overrides[INHERITS[key]];source=allowed?'个人允许（原组合权限）':'个人拒绝（原组合权限）';}
  if(role==='owner'&&verified){allowed=true;source='站主保护';}
  else if(OWNER_ONLY.has(key)){allowed=false;source='站主独占';}
  else if(!verified&&user){allowed=defaults.guest.includes(key);source='未验证身份上限';}
  else if(role==='user'&&!userKeys.has(key)){allowed=false;source='普通用户身份上限';}
  if(user?.banned){allowed=false;source='账号停用';}
  if(role==='user'&&user?.rolePolicy?.[key]===false){allowed=false;source='全站硬限制';}
  return [key,{allowed,source,roleDefault:defaultAllowed,override:Object.hasOwn(overrides,key)?overrides[key]:null}];
 }));
}
function effectivePermissions(user) {
  if(!user)return defaults.guest;
  const report=permissionReport(user);return Object.keys(report).filter(key=>report[key].allowed);
}
function publicUser(user) {
  return { id: user.id, username: user.username, role: user.role,
    contact: user.contact_type ? { type: user.contact_type, value: user.contact_value, verified: !!user.verified_at } : null,
    needsContactVerification: !user.verified_at, permissions: effectivePermissions(user) };
}
module.exports = { PERMISSIONS, effectivePermissions, publicUser, permissionReport };
