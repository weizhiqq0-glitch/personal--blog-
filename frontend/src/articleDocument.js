// Small display parser: headings and the existing image syntax only. Never render HTML.
const imagePattern = /(!\[[^\]\n]{0,120}\]\((?:https:\/\/[^\s)]+|\/api\/content-media\/[a-f0-9]{32})\)|^#{1,3}[\t ]+[^\r\n]+\r?$)/gm;
export function articleDocument(content) {
  let heading = 0;
  return content.split(imagePattern).filter(Boolean).map(text => {
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(text);
    if (image) return { type: 'image', alt: image[1], src: image[2] };
    const title = /^(#{1,3})[\t ]+(.+?)\r?$/.exec(text);
    if (title) return { type: 'heading', level: title[1].length, text: title[2], id: 'article-section-' + ++heading };
    return { type: 'text', text };
  });
}

// Summaries stay plain text, without exposing image URLs or heading markers.
export function articleExcerpt(content = '') {
  // The API may cut a summary in the middle of an image URL.
  const preview = content.replace(/!\[([^\]\n]{0,120})\]\((?:https:\/\/|\/api\/content-media\/)[^)]*$/, '$1');
  return articleDocument(preview).map(part => part.type === 'image' ? part.alt : part.text).join('').replace(/\s+/g, ' ').trim();
}
