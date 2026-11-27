import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleDocument, articleExcerpt } from '../src/articleDocument.js';

test('正文文本逐字保留，目录只识别行首支持的标题层级', () => {
  const text = '普通正文\n\n保持空行、# 行内符号与中文。';
  assert.equal(articleDocument(text).map(part => part.text).join(''), text);
  const headings = articleDocument('# 标题\r\n正文\n## 第二节\n### 小节\n#### 保留原样').filter(part => part.type === 'heading');
  assert.deepEqual(headings, [
    { type:'heading', level:1, text:'标题', id:'article-section-1' },
    { type:'heading', level:2, text:'第二节', id:'article-section-2' },
    { type:'heading', level:3, text:'小节', id:'article-section-3' },
  ]);
});

test('沿用原图片地址白名单，不把 HTML 或危险地址转换成媒体', () => {
  const local = '/api/content-media/' + 'a'.repeat(32);
  const parts = articleDocument(`![本地](${local})\n![远程](https://example.com/image.png)\n![拒绝](javascript:alert(1))\n<img src=x onerror=alert(1)>`);
  assert.deepEqual(parts.filter(p=>p.type==='image'), [{type:'image',alt:'本地',src:local},{type:'image',alt:'远程',src:'https://example.com/image.png'}]);
  assert.ok(parts.some(p=>p.type==='text' && p.text.includes('<img')));
});

test('列表和搜索摘要去掉支持的排版标记，保留图片说明和原文字', () => {
  assert.equal(articleExcerpt('## 一天\n\n记录 ![风景](https://example.com/photo.png) 和想法'), '一天 记录 风景 和想法');
  assert.equal(articleExcerpt(), '');
  assert.equal(articleExcerpt('文字 ![风景](/api/content-media/abcd'), '文字 风景');
});
