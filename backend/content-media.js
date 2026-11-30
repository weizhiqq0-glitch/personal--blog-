const express = require('express');
const { randomBytes } = require('node:crypto');
const { validateImageData } = require('./image-validation');
const { sendMedia } = require('./media-cache');
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const KEY = /^[a-f0-9]{32}$/;
const mediaPath = key => '/api/content-media/' + key;
const imageBytes = row => Math.floor(Number(row.encoded_length) * 3 / 4) - (row.suffix.match(/=/g) || []).length;
function createContentMedia({db,requireStaff,requirePermission,authLimit,ensureSiteContent,ensureAvatars,ensureAppearance,ensureFeedback,ensureIntegrity}) {
  const init=ensureIntegrity;
  async function initInventory(){await Promise.all([init(),ensureSiteContent(),ensureAvatars(),ensureAppearance(),ensureFeedback()]);}
  const router=express.Router();
  // Existing callers upload site content by default. Article editors explicitly
  // select their purpose; this never grants site/appearance management rights.
  router.post('/',requireStaff,(req,res,next)=>{
    const purpose=req.body?.purpose??'site';
    if(!['site','article'].includes(purpose))return res.status(400).json({error:'图片上传用途无效'});
    req.mediaPurpose=purpose;
    const rights=require('./permissions').effectivePermissions(req.user),needed=purpose==='article'?['article.create','article.edit']:['content.create','content.edit'];if(!needed.some(k=>rights.includes(k)))return res.status(403).json({error:'当前用途没有编辑权限'});return requirePermission('media.upload')(req,res,next);
  },authLimit,async(req,res)=>{
    let image;
    try{image=await validateImageData(req.body?.image);}catch(error){if(error.name==='ImageValidationError')return res.status(error.status||400).json({error:error.message});throw error;}
    await init();const count=await db.prepare('SELECT COUNT(*) AS n FROM content_media').get();if(Number(count.n)>=200)return res.status(400).json({error:'本站已达到200张图片存储上限，请联系站主整理'});
    const key=randomBytes(16).toString('hex');
    const now=Date.now();
    await db.prepare('INSERT INTO content_media(media_key,mime,payload,created_at) VALUES (?,?,?,?)').run(key,image.mime,image.payload,now);
    const name=typeof req.body?.name==='string' ? req.body.name.trim().slice(0,120) : '';
    try { await db.prepare('INSERT INTO content_media_uploads(media_key,purpose,uploaded_by,original_name) VALUES (?,?,?,?)').run(key,req.mediaPurpose,req.user.id,name); }
    catch(error){await db.prepare('DELETE FROM content_media WHERE media_key=?').run(key);throw error;}
    res.status(201).json({path:'/content-media/'+key});
  });
  router.get('/management',requireStaff,async(req,res)=>{
    if(req.user.role!=='owner')return res.status(403).json({error:'只有站主可以查看图片资源管理信息'});
    await initInventory();
    const media=await db.prepare(`SELECT m.media_key,m.mime,m.created_at,LENGTH(m.payload) AS encoded_length,SUBSTR(m.payload,-2) AS suffix,
      u.purpose,u.original_name,owner.username AS uploaded_by,
      (SELECT COUNT(*) FROM articles a WHERE a.content LIKE '%' || m.media_key || '%') AS article_refs,
      (SELECT COUNT(*) FROM site_content s WHERE s.image LIKE '%' || m.media_key || '%' OR s.content LIKE '%' || m.media_key || '%' OR s.url LIKE '%' || m.media_key || '%' OR s.title LIKE '%' || m.media_key || '%') AS board_refs,
      (SELECT COUNT(*) FROM comments c WHERE c.content LIKE '%' || m.media_key || '%') AS comment_refs,
      (SELECT COUNT(*) FROM feedback_reports f WHERE f.subject LIKE '%' || m.media_key || '%' OR f.content LIKE '%' || m.media_key || '%' OR f.reply LIKE '%' || m.media_key || '%') AS feedback_refs,
      (SELECT COUNT(*) FROM site_appearance b WHERE b.url LIKE '%' || m.media_key || '%') AS appearance_refs
      FROM content_media m LEFT JOIN content_media_uploads u ON u.media_key=m.media_key
      LEFT JOIN users owner ON owner.id=u.uploaded_by ORDER BY m.created_at DESC,m.media_key DESC`).all();
    const avatars=await db.prepare('SELECT a.user_id,u.username,a.updated_at,LENGTH(a.png) AS encoded_length,SUBSTR(a.png,-2) AS suffix FROM account_avatars a JOIN users u ON u.id=a.user_id ORDER BY a.updated_at DESC').all();
    const background=await db.prepare('SELECT mime,updated_at,LENGTH(payload) AS encoded_length,SUBSTR(payload,-2) AS suffix FROM site_appearance WHERE id=1 AND mime<>\'\'').get();
    const now=Date.now();
    res.json({retentionDays:7,items:[
      ...media.map(row=>{
        const references={articles:Number(row.article_refs),sections:Number(row.board_refs),comments:Number(row.comment_refs),feedback:Number(row.feedback_refs),appearance:Number(row.appearance_refs)};
        const inUse=Object.values(references).some(count=>count>0);
        return {id:row.media_key,type:row.purpose||'unknown',name:row.original_name||null,mime:row.mime,size:imageBytes(row),uploadedAt:Number(row.created_at),uploadedBy:row.uploaded_by||null,url:mediaPath(row.media_key),references,status:inUse?'used':!row.purpose?'unknown':Number(row.created_at)>now-RETENTION_MS?'waiting':'orphan',canDelete:req.user.role==='owner'&&!inUse&&!!row.purpose&&Number(row.created_at)<=now-RETENTION_MS};
      }),
      ...avatars.map(row=>({id:'avatar-'+row.user_id,type:'avatar',name:row.username+' 的头像',mime:'image/png',size:imageBytes(row),uploadedAt:Number(row.updated_at),url:'/api/avatars/'+row.user_id+'?v='+row.updated_at,references:{accounts:1},status:'used',canDelete:false})),
      ...(background?[{id:'background',type:'background',name:'全站背景',mime:background.mime,size:imageBytes(background),uploadedAt:Number(background.updated_at),url:'/api/appearance/media?v='+background.updated_at,references:{appearance:1},status:'used',canDelete:false}]:[])
    ]});
  });
  router.delete('/management/:key',requireStaff,async(req,res)=>{
    if(req.user.role!=='owner')return res.status(403).json({error:'只有站主可以清理图片'});
    if(!KEY.test(req.params.key))return res.status(404).json({error:'图片不存在'});
    if(req.body?.confirm!==req.params.key)return res.status(400).json({error:'请确认要删除的图片'});
    await initInventory();
    const result=await db.prepare(`DELETE FROM content_media WHERE media_key=? AND created_at<=?
      AND EXISTS (SELECT 1 FROM content_media_uploads u WHERE u.media_key=content_media.media_key)
      AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.content LIKE '%' || content_media.media_key || '%')
      AND NOT EXISTS (SELECT 1 FROM site_content s WHERE s.image LIKE '%' || content_media.media_key || '%' OR s.content LIKE '%' || content_media.media_key || '%' OR s.url LIKE '%' || content_media.media_key || '%' OR s.title LIKE '%' || content_media.media_key || '%')
      AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.content LIKE '%' || content_media.media_key || '%')
      AND NOT EXISTS (SELECT 1 FROM feedback_reports f WHERE f.subject LIKE '%' || content_media.media_key || '%' OR f.content LIKE '%' || content_media.media_key || '%' OR f.reply LIKE '%' || content_media.media_key || '%')
      AND NOT EXISTS (SELECT 1 FROM site_appearance b WHERE b.url LIKE '%' || content_media.media_key || '%')`).run(req.params.key,Date.now()-RETENTION_MS);
    if(!result.changes)return res.status(409).json({error:'图片仍在使用、归属待确认、处于等待期，或已被删除；请刷新列表'});
    res.json({message:'无引用图片已删除'});
  });
  router.get('/:key',async(req,res)=>{if(!KEY.test(req.params.key))return res.status(404).end();await init();const row=await db.prepare('SELECT mime,payload FROM content_media WHERE media_key=?').get(req.params.key);if(!row)return res.status(404).end();sendMedia(req,res,row.mime,row.payload);});
  return router;
}
module.exports={createContentMedia};
