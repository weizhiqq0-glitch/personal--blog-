// Revalidate on every use: deletions, replacements and access checks remain
// effective immediately. Only the browser may retain the response, never a CDN.
const { createHash } = require('node:crypto');
function sendMedia(req, res, mime, payload) {
  const bytes = Buffer.from(payload, 'base64');
  const etag = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
  res.set('Content-Type', mime).set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.set('Cache-Control', 'private, no-cache, must-revalidate').set('ETag', etag);
  res.send(bytes);
}
module.exports = { sendMedia };
