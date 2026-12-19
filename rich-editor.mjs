import {EditorView} from 'prosemirror-view';
import {EditorState} from 'prosemirror-state';
import {baseKeymap,toggleMark,setBlockType} from 'prosemirror-commands';
import {keymap} from 'prosemirror-keymap';
import {history,undo,redo} from 'prosemirror-history';
import {wrapInList,splitListItem,liftListItem} from 'prosemirror-schema-list';
import {Schema} from 'prosemirror-model';
import {MarkdownParser,MarkdownSerializer,defaultMarkdownParser as defaults,defaultMarkdownSerializer as output,schema as base} from 'prosemirror-markdown';


import {paragraphAlignment} from './paragraph-alignment.mjs';

const schema=new Schema({
  nodes:base.spec.nodes.update('paragraph',{
    ...base.nodes.paragraph.spec,
    attrs:{justified:{default:false}},
    toDOM:node=>['p',node.attrs.justified?{class:'justified'}:{},0]
  }),
  marks:base.spec.marks
});
const parser=new MarkdownParser(schema,defaults.tokenizer.disable('image').use(paragraphAlignment),{
  ...defaults.tokens,
  paragraph:{block:'paragraph',getAttrs:token=>({justified:!!token.meta?.justified})}
});
const serializer=new MarkdownSerializer({
  ...output.nodes,
  paragraph(state,node,parent,index){
    if(node.attrs.justified) state.write('{justify} ');
    output.nodes.paragraph(state,node,parent,index);
  }
},output.marks,output.options);

function paragraphs({doc,selection}){
  const blocks=[];
  doc.nodesBetween(selection.from,selection.to,(node,pos)=>{
    if(node.type===schema.nodes.paragraph) blocks.push({node,pos});
  });
  return blocks;
}
function justify(state,dispatch){
  const blocks=paragraphs(state);
  const justified=!blocks.every(({node})=>node.attrs.justified);
  const tr=state.tr;
  for(const {pos} of blocks) tr.setNodeMarkup(pos,null,{justified});
  if(tr.docChanged) dispatch(tr);
}

const bold=toggleMark(schema.marks.strong);
const italic=toggleMark(schema.marks.em);
const item=schema.nodes.list_item;
function link(state,dispatch) {
  const {from,to,empty}=state.selection;
  if (empty) return alert('Select the text to link first.');
  const href=prompt('Enter a web address or a local path. Leave blank to remove the link.','https://');
  if (href===null) return;
  if (href && !/^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*|mailto:[^\s]+)$/i.test(href)) return alert('Enter a valid link.');
  const tr=state.tr.removeMark(from,to,schema.marks.link);
  if (href) tr.addMark(from,to,schema.marks.link.create({href}));
  dispatch(tr);
}

window.visualEditor=function(source,block=false,subheadings=false) {
  const wrapper=document.createElement('div');
  wrapper.className='rich';
  const toolbar=document.createElement('div');
  toolbar.className='tools';
  const surface=document.createElement('div');
  source.after(wrapper);
  wrapper.append(toolbar,surface,source);
  source.hidden=true;
  source.required=false;
  const title=source.getAttribute('aria-label') || 'Content';
  const keys={'Mod-b':bold,'Mod-i':italic,'Mod-z':undo,'Mod-y':redo,'Shift-Mod-z':redo};
  if (block) keys.Enter=splitListItem(item);
  const state=()=>EditorState.create({
    doc:parser.parse(source.value),
    plugins:[history(),keymap(keys),keymap(baseKeymap)]
  });
  const view=new EditorView(surface,{
    state:state(),attributes:{'aria-label':title,role:'textbox','aria-multiline':'true'},
    handlePaste(view,event){
      if (!event.clipboardData) return false;
      const text=event.clipboardData.getData('text/plain');
      if (text) view.dispatch(view.state.tr.insertText(text));
      return true;
    },
    handleDrop(){return true;},
    dispatchTransaction(tr){
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) {
        source.value=serializer.serialize(view.state.doc);
        source.dispatchEvent(new Event('input',{bubbles:true}));
      }
      updateAlignment();
      for (const b of toolbar.querySelectorAll('[data-mark]')) {
        const {selection,doc,storedMarks}=view.state;
        const mark=schema.marks[b.dataset.mark];
        const active=selection.empty ? mark.isInSet(storedMarks || selection.$from.marks()) : doc.rangeHasMark(selection.from,selection.to,mark);
        b.setAttribute('aria-pressed',String(!!active));
      }
    }
  });
  function tool(label,command,mark) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    if (mark) button.dataset.mark=mark;
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{command(view.state,view.dispatch);view.focus();};
    toolbar.append(button);
    return button;
  }
  tool('Bold',bold,'strong');
  tool('Italic',italic,'em');
  tool('Link',link,'link');
  const alignment=tool('Justify',justify);
  alignment.title='Toggle justification for selected paragraphs';
  function updateAlignment(){
    const blocks=paragraphs(view.state);
    alignment.disabled=!blocks.length;
    alignment.setAttribute('aria-pressed',String(!!blocks.length && blocks.every(({node})=>node.attrs.justified)));
  }
  updateAlignment();
  if (block) {
    tool('Bullets',wrapInList(schema.nodes.bullet_list));
    tool('Numbering',wrapInList(schema.nodes.ordered_list));
    tool('Outdent',liftListItem(item));
  }
  if (subheadings) {
    tool('Subheading',setBlockType(schema.nodes.heading,{level:3}));
    tool('Paragraph',setBlockType(schema.nodes.paragraph));
  }
  tool('Undo',undo);
  tool('Redo',redo);
  const toggle=tool('Markdown',()=>{});
  toggle.onclick=()=>{
    const visual=!source.hidden;
    source.hidden=visual;
    surface.hidden=!visual;
    for (const b of toolbar.children) if (b!==toggle) b.hidden=!visual;
    toggle.textContent=visual?'Markdown':'Visual editor';
    if (visual) { view.updateState(state()); updateAlignment(); view.focus(); }
    else source.focus();
  };
  return ()=>view.destroy();
};
