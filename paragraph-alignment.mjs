// Consume the paragraph prefix before Markdown parses links and emphasis.
export function paragraphAlignment(md) {
  md.core.ruler.before('inline','paragraph_alignment',({tokens})=>{
    for (let i=0;i<tokens.length;i++) {
      const open=tokens[i], body=tokens[i+1];
      if (open.type!=='paragraph_open' || body?.type!=='inline') continue;
      const prefix=body.content.match(/^\{justify\}(?: |$)/);
      if (!prefix) continue;
      body.content=body.content.slice(prefix[0].length);
      open.meta={...open.meta,justified:true};
      // Tight Markdown lists omit the paragraph tag.
      const target=open.hidden && tokens[i-1]?.type==='list_item_open' ? tokens[i-1] : open;
      target.attrJoin('class','justified');
    }
  });
}
