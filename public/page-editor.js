let pageChanged = false;
async function confirmAction(title, detail, action, {photo, neutral=false, cancelLabel='Cancel'}={}) {
  const dialog=document.createElement('dialog');
  dialog.className='leave-editor action-confirmation';
  dialog.setAttribute('aria-labelledby','action-title');
  dialog.setAttribute('aria-describedby','action-detail');
  dialog.innerHTML=`<div class="leave-copy">
    <span class="leave-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d="${neutral?'M12 3 4 6v6q0 5 8 9 8-4 8-9V6Z M9 12l2 2 4-5':'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'}"/></svg></span>
    <div><h2 id="action-title"></h2><p id="action-detail"></p></div></div>
    <div class="leave-actions">
      <button type="button" data-confirm></button>
      <button type="button" autofocus></button>
    </div>`;
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('p').textContent=detail;
  if (photo) {
    const image=new Image();
    image.src=photo.src;
    image.alt=photo.alt;
    image.onerror=()=>image.remove();
    dialog.querySelector('.leave-copy').append(image);
  }
  const [accept,cancel]=dialog.querySelectorAll('button');
  cancel.textContent=cancelLabel;
  if (neutral) {
    accept.className='button';
    accept.before(cancel);
  } else {
    accept.className='leave-discard';
    cancel.className='button';
  }
  accept.textContent=action;
  cancel.onclick=()=>dialog.close();
  accept.onclick=()=>dialog.close('accepted');
  document.body.append(dialog);
  dialog.showModal();
  await new Promise(resolve=>dialog.onclose=resolve);
  dialog.remove();
  return dialog.returnValue==='accepted';
}
let editorReady;
function loadEditor() {
  if (!editorReady) editorReady=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='/visual-editor.js';
    script.onload=resolve;
    script.onerror=()=>reject(new Error('Could not load the visual editor. Refresh the page.'));
    document.head.append(script);
  });
  return editorReady;
}
function programEditor(form,cards,destroy,refresh) {
  const group=form.querySelector('#community-programs');
  const list=group.querySelector('.program-list');
  function changed() {
    pageChanged=true;
    refresh();
  }
  function add(card,open=false) {
    const item=document.createElement('details');
    item.open=open;
    item.innerHTML=`<summary></summary>
      <label>Program title<input name="programTitle" required value="${esc(card.title)}"></label>
      <div class="program-pair">
        <label>Icon or emoji<input name="programIcon" list="program-icons" required maxlength="12" value="${esc(card.icon)}"></label>
        <label>Visibility<select name="programVisibility"><option value="visible">Visible</option>
          <option value="hidden" ${card.hidden?'selected':''}>Hidden</option></select></label>
      </div>
      <div class="rich-field"><strong>Description</strong><textarea aria-label="Program description" name="programDescription">${esc(card.description)}</textarea></div>
      <div class="program-pair">
        <label>Link text<input name="programLabel" maxlength="120" value="${esc(card.label)}"></label>
        <label>Destination<input name="programHref" maxlength="2048" placeholder="/events or https://…" value="${esc(card.href)}"></label>
      </div>
      <small>Leave both link fields blank to omit the link.</small>
      <div class="bar"><button type="button" data-up>Move up</button><button type="button" data-down>Move down</button>
        <button type="button" class="danger" data-remove-program>Remove program</button></div>`;
    list.append(item);
    const find=name=>item.querySelector('[name=program'+name+']');
    const title=find('Title'), visibility=find('Visibility');
    const dispose=visualEditor(find('Description'));
    destroy.push(dispose);
    function update() {
      item.querySelector('summary').textContent=find('Icon').value+'  '+(title.value||'New program')+
        (visibility.value==='hidden'?' (hidden)':'');
      find('Href').required=!!find('Label').value.trim();
      find('Label').required=!!find('Href').value.trim();
    }
    update();
    item.addEventListener('input',update);
    item.querySelector('[data-up]').onclick=()=>{item.previousElementSibling?.before(item);changed();};
    item.querySelector('[data-down]').onclick=()=>{item.nextElementSibling?.after(item);changed();};
    item.querySelector('[data-remove-program]').onclick=async()=>{
      if (!await confirmAction('Remove program?', 'This program will leave the homepage when you publish your changes.', 'Remove program')) return;
      dispose();
      destroy.splice(destroy.indexOf(dispose),1);
      item.remove();
      changed();
    };
    if (open) title.focus();
  }
  cards.forEach(card=>add(card));
  group.querySelector('#add-program').onclick=()=>{add({icon:'✦'},true);changed();};
  return ()=>Array.from(list.children,item=>{
    const value=key=>item.querySelector('[name=program'+key+']').value;
    return {title:value('Title'),description:value('Description'),icon:value('Icon'),
      label:value('Label'),href:value('Href'),hidden:value('Visibility')==='hidden'};
  });
}
let disposePage=()=>{};
window.addEventListener('beforeunload',event=>{
  if (pageChanged) {
    event.preventDefault();
    event.returnValue = true;
  }
});
async function pageEditor(notice='',signal=pending.signal) {
  const name=pageName();
  const resources=name==='resources';
  const annual=name==='celebrations';
  const endpoint = 'api/content/'+name;
  const [data] = await Promise.all([api(endpoint,undefined,signal),can('pages.edit') && loadEditor()]);
  if (signal.aborted) return;
  disposePage();
  const groups = Object.entries(data.groups || {});
  const status = data.scheduled ? 'Scheduled for '+new Date(data.scheduled).toLocaleString('en-US',{
    timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'
  })+' CT' : data.draft ? 'Unpublished draft' : 'Published';
  const groupFields = key => data.fields.filter(f=>f.group===key).map(f=>{
    const id = key+':'+f.label;
    const value = esc(data.values[id]);
    if (f.type==='inline' || f.type==='block') return `<div class="rich-field" data-type="${f.type}"><strong>${esc(f.label)}</strong>
      <textarea name="${id}" aria-label="${esc(f.label)}" rows="4">${value}</textarea></div>`;
    const control = f.type==='text' ? `<input name="${id}" value="${value}" required>`
      : `<textarea name="${id}" rows="${f.type==='list'?8:3}" required>${value}</textarea>`;
    return `<label>${esc(f.label)}${f.type==='list'?' (one item per line)':''}${control}</label>`;
  }).join('');
  const heading = `<div class="bar"><h1>${pageLabels[name]}</h1>${can('pages.edit')?'<button type="button" id="preview-toggle" aria-haspopup="dialog">Show preview</button>':''}</div>`;
  if (!can('pages.edit')) {
    screenArea.innerHTML=heading+`<div class="preview-pane"><strong>${esc(status)} &middot; View only</strong>
      <iframe title="Page preview" sandbox="allow-same-origin"></iframe></div>`;
    screenArea.querySelector('iframe').srcdoc=data.preview;
    return;
  }
  const controls = resources
    ? ['Resource categories','category','Edit the lists and links below. Use Show after, Move up or Move down to reorder categories.']
    : annual
      ? ['Celebrations','celebration','Choose where each celebration appears. The homepage shows the summary and Events shows the full description.']
      : ['Custom sections','section','Choose where each section appears. Sections in the same position follow the order shown here.'];
  const [controlsTitle,itemName,controlsHelp]=controls;
  const addAtEnd=resources || annual;
  const addButton=`<button type="button" class="button" id="add-section">+ Add ${itemName}</button>`;
  screenArea.innerHTML = heading+`
    <div class="page-workspace"><form id="page-editor">
      ${data.draft || data.scheduled || notice ? `<div role="status">${data.draft || data.scheduled ? `<strong>${esc(status)}</strong> ` : ''}${esc(notice)}</div>` : ''}
      <small>Select text to format it or add a link. Choose Markdown to edit the source.
      ${name==='home'?'Manage celebration cards in Annual Celebrations.':''}</small>
      ${name==='home'?`<details id="slide-editor"><summary>Homepage slideshow</summary>
        <p>Photos rotate every 30 seconds. The first photo appears when the page opens. Remove all photos to hide the slideshow.</p>
        <div class="slide-list"></div>
        <label>Add photos<input type="file" multiple accept="image/png,image/jpeg,image/webp"></label>
        <small role="status">JPEG, PNG or WebP up to ${photoLimit/1048576} MB each</small>
      </details>`:''}
      ${groups.filter(([key])=>data.fields.some(f=>f.group===key)).map(([key,label],i)=>key==='programs'?
        `<details id="community-programs"><summary>${esc(label)}</summary>${groupFields(key)}
          <p>Programs appear in the order below. Hide or remove all cards to hide this section.</p>
          <datalist id="program-icons">${['✺','❋','✦','♥','☀','♫','★','🌱','📚'].map(icon=>`<option value="${icon}"></option>`).join('')}</datalist>
          <div class="program-list"></div><button type="button" class="button" id="add-program">+ Add program</button>
        </details>`:
        `<details ${i===0?'open':''}><summary>${esc(label)}</summary>${groupFields(key)}</details>`).join('')}
      <section class="section-list" aria-labelledby="custom-title">
        <div class="custom-controls">
          <div class="bar">
            <div class="publication-heading">
              <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
                <path d="m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5"/>
              </svg>
              <h2 id="custom-title">${controlsTitle}</h2>
            </div>
            ${addAtEnd?'':addButton}
          </div>
          <small>${controlsHelp}</small>
        </div>
        <div class="extra-sections"></div>
        ${addAtEnd?addButton:''}
      </section>
      ${publicationPanel({page:true,annual,scheduled:data.scheduled,draft:data.draft})}
    </form></div>
    <dialog class="draft-preview" aria-labelledby="draft-title">
      <div class="preview-controls">
        <strong id="draft-title">Draft preview</strong>
        ${annual?'<label>Preview page <select id="preview-page"><option value="events">Community events</option><option value="home">Homepage</option></select></label>':''}
        <small role="status"></small><button type="button">Close preview</button>
      </div>
      <iframe title="Page preview" sandbox="allow-same-origin"></iframe>
    </dialog>`;
  const form = document.querySelector('#page-editor');
  const destroy=Array.from(form.querySelectorAll('.rich-field textarea'),source=>visualEditor(source,source.parentElement.dataset.type==='block'));
  const dialog=screenArea.querySelector('.draft-preview');
  const frame=dialog.querySelector('iframe');
  const note=dialog.querySelector('small');
  const previewPage=dialog.querySelector('#preview-page');
  if (previewPage) previewPage.onchange=refresh;
  dialog.querySelector('button').onclick=()=>dialog.close();
  let timer,revision=0,uploads=0;
  disposePage=()=>{
    dialog.close();
    revision++;
    clearTimeout(timer);
    destroy.forEach(dispose=>dispose());
  };
  function refresh() {
    clearTimeout(timer);
    const current=++revision;
    if (!dialog.open) return;
    note.textContent='Updating…';
    timer=setTimeout(async()=>{
      try {
        const {html}=await api(endpoint,JSON.stringify(payload('preview')));
        if (current!==revision || !dialog.open) return;
        const y=frame.contentWindow.scrollY;
        const switchPage=previewPage && frame.dataset.page!==previewPage.value;
        frame.onload=()=>{
          frame.contentDocument.addEventListener('click',e=>e.preventDefault());
          if (switchPage) frame.dataset.page=previewPage.value;
          const cards=frame.contentDocument.querySelector('.celebrations');
          frame.contentWindow.scrollTo({top:switchPage ? cards?.offsetTop || 0 : y,behavior:'instant'});
        };
        frame.srcdoc=html;
        note.textContent='Preview only · Changes are not published';
      } catch(err) { if (current===revision) note.textContent=err.message; }
    },350);
  }
  document.querySelector('#preview-toggle').onclick=()=>{
    dialog.showModal();
    refresh();
  };
  form.addEventListener('input',refresh);
  form.addEventListener('input',()=>{pageChanged=true;});
  form.addEventListener('click',e=>{
    if (e.target.matches('#add-section,[data-move]')) pageChanged=true;
  });
  const extras = form.querySelector('.extra-sections');
  const readPrograms=data.programs ? programEditor(form,data.programs,destroy,refresh) : null;
  async function uploadPhoto(image) {
    if (image.size>photoLimit) throw Error('Choose an image up to '+photoLimit/1048576+' MB.');
    const response=await fetch('/admin/page-images',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:image});
    const result=await response.json();
    if (!response.ok) throw Error(result.message);
    return result.id;
  }
  const slides=form.querySelector('.slide-list');
  if (slides) {
    const picker=form.querySelector('#slide-editor input[type=file]');
    const status=form.querySelector('#slide-editor small');
    function addSlide({image,alt=''}) {
      const row=document.createElement('div');
      row.className='slide-row';
      row.dataset.image=image;
      const src=image.startsWith('/')?image:'/admin/page-images/'+image;
      row.innerHTML=`<img src="${esc(src)}" alt="" loading="lazy">
        <div><label>Photo description (optional)<input maxlength="500" value="${esc(alt)}"></label>
        <div class="bar"><button type="button">Move earlier</button><button type="button">Move later</button>
        <button type="button" class="danger">Remove photo</button></div></div>`;
      const [up,down,remove]=row.querySelectorAll('button');
      up.onclick=()=>row.previousElementSibling?.before(row);
      down.onclick=()=>row.nextElementSibling?.after(row);
      remove.onclick=async event=>{
        event.stopPropagation();
        if (!await confirmAction('Remove photo?', 'Publishing your changes will remove this photo from the slideshow.', 'Remove photo', {photo:row.querySelector('img'),cancelLabel:'Keep photo'})) return;
        row.remove();
        pageChanged=true;
        refresh();
      };
      slides.append(row);
    }
    data.slides.forEach(addSlide);
    slides.addEventListener('click',e=>{
      if (e.target.matches('button')) {pageChanged=true;refresh();}
    });
    picker.onchange=async()=>{
      const files=Array.from(picker.files);
      const errors=[];
      uploads++;
      picker.disabled=true;
      try {
        for (const file of files) {
          status.textContent='Uploading '+file.name+'…';
          try {
            addSlide({image:await uploadPhoto(file)});
            pageChanged=true;
            refresh();
          } catch(err) { errors.push(file.name+' — '+err.message); }
        }
        status.textContent=errors.join(' ') || 'Photos uploaded. Save the page to keep your changes.';
      } finally { uploads--;picker.value='';picker.disabled=false; }
    };
  }
  function updatePositions() {
    if (!resources) return;
    const rows=Array.from(extras.children);
    rows.forEach((row,index)=>{
      const select=row.querySelector('[name=after]');
      select.replaceChildren(new Option('First category','first'));
      rows.forEach((other,i)=>{
        if (other===row) return;
        const title=other.querySelector('[name=heading]').value.trim();
        select.add(new Option(title || 'New category '+(i+1),String(i)));
      });
      select.value=index?String(index-1):'first';
      select.onchange=()=>{
        if (select.value==='first') extras.prepend(row);
        else rows[Number(select.value)].after(row);
        pageChanged=true;
        updatePositions();
        refresh();
      };
    });
  }
  function addSection(s={},open=false) {
    const item = document.createElement('details');
    item.open = open;
    if (annual || s.id) item.dataset.id=s.id || crypto.randomUUID();
    item.innerHTML = `<summary>${esc(s.heading || (annual?'New celebration':'New section'))}</summary>
      ${annual?`<div class="rich-field"><strong>Celebration name</strong><textarea aria-label="Celebration name" name="heading">${esc(s.heading)}</textarea></div>
      <div class="rich-field"><strong>Homepage summary</strong><textarea aria-label="Homepage summary" name="summary" rows="3">${esc(s.summary)}</textarea></div>
      <label>Visibility<select name="visibility"><option value="visible">Visible on both pages</option><option value="home">Homepage only</option><option value="events">Events page only</option><option value="hidden" ${s.hidden?'selected':''}>Hidden on both pages</option></select></label>`:
      `<label>${resources?'Category name':'Section heading'}<input name="heading" value="${esc(s.heading)}" required></label>
      <label>Show after<select name="after">${groups.map(([k,label])=>`<option value="${k}" ${k===s.after?'selected':''}>${esc(label)}</option>`).join('')}</select></label>` }
      ${data.sectionStyles?`<label>Display style<select name="sectionStyle">${Object.entries(data.sectionStyles).map(([value,label])=>
        `<option value="${esc(value)}" ${(s.style??'standard')===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>`:''}
      <div class="rich-field"><strong>${annual?'Full description on Events':'Content'}</strong><textarea aria-label="${annual?'Full description':'Content'}" name="body" rows="6">${esc(s.body)}</textarea></div>
      <label>${annual?'Celebration photo':'Section image'} (optional)<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      <small class="upload-status" role="status">JPEG, PNG or WebP up to ${photoLimit/1048576} MB</small>
      <div class="photo-edit" hidden><img alt=""><button type="button" data-clear>Remove image</button>
        <label>Photo description (optional)<input name="alt" maxlength="500" value="${esc(s.alt)}"></label></div>
      ${annual && !hosted?mediaFields(s.video,s.link,s.label):''}
      <div class="bar"><button type="button" data-move="up">Move up</button><button type="button" data-move="down">Move down</button>
      <button type="button" class="danger" data-remove>Remove ${annual?'celebration':resources?'category':'section'}</button></div>`;
    extras.append(item);
    if (annual) {
      if (!hosted) bindMedia(item,'pages',()=>{pageChanged=true;refresh();});
      destroy.push(visualEditor(item.querySelector('[name=heading]')));
      destroy.push(visualEditor(item.querySelector('[name=summary]'),true));
    }
    const dispose=visualEditor(item.querySelector('[name=body]'),true,resources);
    destroy.push(dispose);
    const file=item.querySelector('[type=file][accept^=image]');
    const status=item.querySelector('.upload-status');
    const photo=item.querySelector('.photo-edit');
    function setPhoto(id) {
      item.dataset.image=id || '';
      photo.hidden=!id;
      if (id) photo.querySelector('img').src=id.startsWith('/')?id:'/admin/page-images/'+id;
      else photo.querySelector('img').removeAttribute('src');
    }
    setPhoto(s.image);
    item.querySelector('[data-clear]').onclick=()=>{
      setPhoto('');
      file.value='';
      photo.querySelector('input').value='';
      status.textContent='Image removed from editor.';
      pageChanged=true;
      refresh();
    };
    file.onchange=async()=>{
      const image=file.files[0];
      if (!image) return;
      if (image.size>photoLimit) {status.textContent='Choose an image up to '+photoLimit/1048576+' MB.';file.value='';return;}
      uploads++;
      file.disabled=true;
      status.textContent='Uploading…';
      try {
        setPhoto(await uploadPhoto(image));
        status.textContent='Uploaded. Save the page to keep this image.';
        refresh();
      } catch(err) {status.textContent=err.message;}
      finally { uploads--;file.disabled=false;file.value=''; }
    };
    const heading = item.querySelector('[name=heading]');
    const visibility=item.querySelector('[name=visibility]');
    function updateLabel() {
      const text=heading.value || (annual?'New celebration':'New section');
      item.querySelector('summary').textContent=text+(visibility?.value==='hidden'?' (hidden)':'');
    }
    heading.oninput=()=>{updateLabel();updatePositions();};
    if (visibility && !s.hidden && s.onlyPage) visibility.value=s.onlyPage;
    if (visibility) visibility.onchange=updateLabel;
    updateLabel();
    item.querySelector('[data-remove]').onclick = async()=>{
      if (await (annual
        ? confirmAction('Remove celebration?', 'This celebration will leave both pages when you publish your changes.', 'Remove celebration')
        : confirmAction('Remove section?', 'Save the page to keep this change.', 'Remove section'))) {
        pageChanged=true;
        item.remove();
        updatePositions();
        refresh();
      }
    };
    item.querySelector('[data-move=up]').onclick = ()=>item.previousElementSibling?.before(item);
    item.querySelector('[data-move=down]').onclick = ()=>item.nextElementSibling?.after(item);
    if (open) (annual?item.querySelector('.ProseMirror'):heading).focus();
  }
  extras.addEventListener('click',e=>{if(e.target.matches('[data-move]')) {updatePositions();refresh();}});
  data.sections.forEach(s=>addSection(s));
  updatePositions();
  form.querySelector('#add-section').onclick = ()=>{addSection({after:resources?'grid':groups.at(-1)[0]},true);updatePositions();};
  const {mode,date} = form.elements;
  setupPublication({page:true,scheduled:data.scheduled});
  form.addEventListener('invalid',e=>{
    for (let details=e.target.closest('details'); details; details=details.parentElement.closest('details')) details.open=true;
  },true);
  function payload(action) {
    const fields = new FormData(form);
    const values = Object.fromEntries(Object.keys(data.values).map(k=>[k,fields.get(k)]));
    const sections = Array.from(extras.children,item=>({
      heading:item.querySelector('[name=heading]').value,body:item.querySelector('[name=body]').value,
      ...(annual ? {id:item.dataset.id,summary:item.querySelector('[name=summary]').value,
        onlyPage:['home','events'].find(page=>page===item.querySelector('[name=visibility]').value),
        hidden:item.querySelector('[name=visibility]').value==='hidden'} : {id:item.dataset.id,after:resources?'grid':item.querySelector('[name=after]').value,
        style:item.querySelector('[name=sectionStyle]')?.value}),
      ...(annual && !hosted ? {video:item.querySelector('[name=video_id]').value,
        link:item.querySelector('[name=facebook_url]').value,label:item.querySelector('[name=facebook_label]').value}:{}),
      image:item.dataset.image,alt:item.querySelector('[name=alt]').value
    }));
    if (action==='preview') {
      for (const key in values) if (!values[key]?.trim()) values[key]='…';
      for (const s of sections) {
        if (!s.heading.trim()) s.heading=annual?'New celebration':'New section';
        if (annual && !s.summary.trim()) s.summary='\u2026';
        if (!s.body.trim() && (annual || !s.image)) s.body='…';
      }
    }
    const photos=slides ? Array.from(slides.children,row=>({image:row.dataset.image,alt:row.querySelector('input').value})) : undefined;
    return {values,sections,programs:readPrograms?.(),previewPage:previewPage?.value,slides:photos,date:date.value,version:data.version,mode:action};
  }
  async function save(action) {
    if (uploads || form.querySelector('[data-uploading]')) return error(new Error('Wait for uploads to finish.'));
    const controls = form.querySelectorAll('.publish button');
    controls.forEach(b=>b.disabled=true);
    alertBox.textContent='';
    try {
      await api(endpoint,JSON.stringify(payload(action)));
      pageChanged=false;
      await pageEditor(action==='discard'?'Draft discarded.':'Changes saved.');
      window.scrollTo(0,0);
    } catch(err) { error(err); }
    finally { controls.forEach(b=>b.disabled=false); }
  }
  form.onsubmit = e=>{e.preventDefault(); save(mode.value);};
  const discard=form.querySelector('#discard-page');
  if (discard) discard.onclick=async()=>{
    if (await confirmAction('Discard draft?', 'You’ll lose all unpublished changes to this page.', 'Discard draft')) save('discard');
  };
}
