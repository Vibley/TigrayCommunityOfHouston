import MarkdownIt from 'markdown-it';
import {paragraphAlignment} from './paragraph-alignment.mjs';

export const markdown = new MarkdownIt({ breaks: true }).disable('image').use(paragraphAlignment);
export function renderInline(value) {
  // Multipart form submissions use CRLF even when the editor emits LF.
  value=value.replace(/\r\n?/g,'\n');
  if (!/(?:^|\n\n)\{justify\}(?:\s|$)/.test(value)) return markdown.renderInline(value);
  return value.split(/\n{2,}/).map(part=>{
    const aligned=/^\{justify\}(?: |$)/.test(part);
    const text=markdown.renderInline(aligned ? part.slice('{justify} '.length) : part);
    return '<span class="inline-paragraph'+(aligned?' justified':'')+'">'+text+'</span>';
  }).join('');
}

export function plainSummary(value) {
  return markdown.parse(value,{}).filter(token=>token.type==='inline')
    .map(token=>token.children.map(child=>child.type.endsWith('break')?' ':child.content).join(''))
    .join(' ');
}
