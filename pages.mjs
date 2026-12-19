import {mediaMarkup,mediaLink,checkVideo} from './media.mjs';
import { readFile } from 'node:fs/promises';
import {paragraphAlignment} from './paragraph-alignment.mjs';
import MarkdownIt from 'markdown-it';
import {randomUUID} from 'node:crypto';
import {listing} from './posts.mjs';

const markdown = new MarkdownIt({ breaks: true }).disable('image').use(paragraphAlignment);
function renderInline(value) {
  if (!/(?:^|\n\n)\{justify\}(?:\s|$)/.test(value)) return markdown.renderInline(value);
  return value.split(/\n{2,}/).map(part=>{
    const aligned=/^\{justify\}(?: |$)/.test(part);
    const text=markdown.renderInline(aligned ? part.slice('{justify} '.length) : part);
    return '<span class="inline-paragraph'+(aligned?' justified':'')+'">'+text+'</span>';
  }).join('');
}
const field = /<!--edit:([\w-]+):([^:]+):(\w+)-->([\s\S]*?)<!--end-->/g;
const slot = /<!--after:([\w-]+)-->/g;
const sectionStyles={standard:'Standard Card',highlighted:'Highlighted Card',plain:'Plain Section'};
const escape = markdown.utils.escapeHtml;
const read = path => readFile(new URL(path, import.meta.url),'utf8');

export const pages = {
  home: {hero:'Welcome banner',intro:'Who we are',news:'News',events:'Events',celebrations:'Annual celebrations',programs:'Community programs',membership:'Membership registration',contact:'Get involved'},
  resources: {grid:'Resources page'},
  celebrations: {directory:'Community events',celebrations:'Annual celebrations'},
  about: {intro:'Who we are',goals:'Community goals',mission:'Mission',logo:'Logo and symbols'}
};
const annual = await read('./views/annual.html');
const directory = await read('./views/events.html');
const traditions = JSON.parse(await read('./views/celebrations.json'));
const originalPrograms=JSON.parse(await read('./views/programs.json'));
function homePrograms(content) {
  // Older homepage revisions kept the three titles and descriptions in numbered fields.
  return content?.programs ?? originalPrograms.map((card,i)=>({
    ...card,
    title:content?.values?.['programs:Program '+(i+1)] || card.title,
    description:content?.values?.['programs:Description '+(i+1)] || card.description
  }));
}
function programCards(html,content) {
  const visible=homePrograms(content).filter(card=>!card.hidden);
  if (!visible.length) return html.replace(/<!--programs-start-->[\s\S]*?<!--programs-end-->/,'');
  return html.replace('<!--program-cards-->',()=>visible.map(card=>{
    const text=renderInline(card.description).replace('(ለካቲት 11)','<span lang="ti">(ለካቲት 11)</span>');
    const link=card.href ? `<a class="text-link preview-link" href="${escape(card.href)}">${escape(card.label)}</a>` : '';
    return `<article><span aria-hidden="true">${escape(card.icon)}</span><h3>${escape(card.title)}</h3><p>${text}</p>${link}</article>`;
  }).join(''));
}
function validatePrograms(cards,preview,reject) {
  if (!Array.isArray(cards)) reject('Reload the homepage editor to manage community programs.');
  return cards.map((card,index)=>{
    const field=(key,max)=>{
      const value=card?.[key];
      if (typeof value!=='string' || value.length>max) reject('Check program '+(index+1)+' '+key+'.');
      return value.trim();
    };
    const title=field('title',30000), description=field('description',30000), icon=field('icon',12);
    let href=field('href',2048), label=field('label',120);
    if (!preview && (!title || !description || !icon)) reject('Complete the title, description and icon for program '+(index+1)+'.');
    if (!preview && !!href!==!!label) reject('Provide both link text and a destination for '+title+', or leave both blank.');
    if (href && (!/^(?:\/(?!\/)|https:\/\/|#|mailto:)/i.test(href) ||
        /[\s\\]/.test(href) || !URL.canParse(href,'https://tigraycommunityhouston.org'))) {
      if (!preview) reject('Use a site path, HTTPS address, page anchor or mailto link for '+title+'.');
      href='';
    }
    return {title:title||'New program',description:description||'…',icon:icon||'✦',href,label:label||href,hidden:card.hidden===true};
  });
}
// Older saved pages stored the Digital Skills lists in a separate page area.
function resourceCategories(sections,values={}) {
  const digital=sections.filter(s=>s.after==='digital');
  if (!digital.length) return sections;
  const heading=values['digital:Heading'];
  const body=digital.map(s=>{
    const title=s.heading==='For adults' ? 'Digital Skills for Adults' :
      s.heading==='Coding and online safety for kids' ? 'Coding and Online Safety for Kids' : s.heading;
    return '### '+title+'\n\n'+s.body;
  }).join('\n\n');
  return [...sections.filter(s=>s.after!=='digital'),{
    after:'grid',id:'digital-resources',heading:!heading || heading==='Digital skills'?'Digital Skills':heading,body
  }];
}
const resourceSections=resourceCategories(JSON.parse(await read('./views/resources.json')));
const templates = {
  resources: await read('./public/resources/index.html'),
  celebrations: directory + annual,
  home: await read('./public/index.html'),
  about: (await read('./views/about.html')) + (await read('./views/logo-meaning.html'))
};

const originals=Array.from(templates.home.matchAll(/<img class="hero-photo" src="([^"]+)"[^>]* alt="([^"]+)"/g),
  ([,image,alt])=>({image,alt}));
function slideshow(html,slides,preview) {
  if (!slides.length) return html.replace(/<!--slideshow-->[\s\S]*?<!--\/slideshow-->/,'');
  const images=slides.map(({image,alt},index)=>{
    const src=image.startsWith('/') ? image : (preview?'/admin':'')+'/page-images/'+image;
    return `<img class="hero-photo" src="${escape(src)}" alt="${escape(alt)}" ${index?'loading="lazy"':'fetchpriority="high"'}>`;
  });
  return html.replace(/(?:<img class="hero-photo"[^>]*>\s*)+/,()=>images.join('\n'));
}

function initial(page) {
  const values = {};
  for (const [,group,label,type,content] of templates[page].matchAll(field)) {
    const text = content.replace(/<li>(.*?)<\/li>/g,'$1\n').replace(/<a href="([^"]+)">([^<]+)<\/a>/g,'[$2]($1)')
      .replace(/<[^>]*>/g,'').replaceAll('&amp;','&').trim();
    values[group+':'+label] = type==='list' ? text.split(/\n+/).map(s=>s.trim()).filter(Boolean).join('\n') : text;
  }
  return {values,sections:page==='celebrations' ? traditions : page==='resources' ? resourceSections : []};
}
export async function seedPages(db) {
  for (const name of Object.keys(pages)) {
    await db.query('INSERT INTO site_pages(name,live) VALUES ($1,$2) ON CONFLICT DO NOTHING',[name,initial(name)]);
  }
}

const effective = 'CASE WHEN publish_at <= now() THEN draft ELSE live END';
function formatted(type,value) {
  if (type==='list') return value.split('\n').filter(s=>s.trim()).map(s=>'<li>'+markdown.renderInline(s.trim())+'</li>').join('');
  if (type==='block') return markdown.render(value);
  if (type==='inline') return renderInline(value);
  return escape(value);
}
export async function renderPage(db,page,html,preview) {
  let data=preview;
  try {
    if (db && !preview) data = (await db.query('SELECT '+effective+' AS content FROM site_pages WHERE name=$1',[page])).rows[0]?.content;
  } catch (err) { console.error('Page unavailable',err.code); }
  let extras = data?.sections ?? initial(page).sections;
  if (page==='resources') extras=resourceCategories(extras,data?.values);
  if (page==='home' && data?.slides) html=slideshow(html,data.slides,preview);
  if (page==='home') html=programCards(html,data);
  const defaults = initial(page).values;
  return html.replace(slot,(_,group)=>extras.filter(s=>s.after===group).map(s=>
    page==='resources' ? resourceGroup(s,preview) :
    '<section class="custom-section'+(page==='home'?' wrap':'')+'" data-style="'+
    (Object.hasOwn(sectionStyles,s.style)?s.style:'standard')+'"><h2>'+escape(s.heading)+'</h2>'+
    (s.image ? '<img src="'+(preview?'/admin':'')+'/page-images/'+escape(s.image)+'" alt="'+escape(s.alt || '')+'">' : '')+
    markdown.render(s.body)+'</section>'
  ).join('')).replace(field,(_,group,label,type,original)=>{
    const key = group+':'+label;
    const value = data?.values[key];
    return value && value!==defaults[key] ? formatted(type,value) : original;
  });
}

function resourceGroup(item,preview) {
  const id=item.id ? ' id="'+escape(item.id)+'"' : '';
  const photo=item.image ? '<img src="'+(preview?'/admin':'')+'/page-images/'+escape(item.image)+'" alt="'+escape(item.alt)+'">' : '';
  return '<section><h2'+id+'>'+escape(item.heading)+'</h2>'+photo+markdown.render(item.body)+'</section>';
}

async function annualContent(db,preview) {
  const defaults=initial('celebrations');
  if (preview || !db) return preview || defaults;
  try {
    const result=await db.query('SELECT '+effective+' AS content FROM site_pages WHERE name=$1',['celebrations']);
    return result.rows[0]?.content ?? defaults;
  } catch (err) {
    console.error('Celebrations unavailable',err.code);
    return defaults;
  }
}

async function annualMarkup(db,preview,showDirectory) {
  const content=await annualContent(db,preview);
  const page=showDirectory?'events':'home';
  const visible=content.sections.filter(item=>!item.hidden && (!item.onlyPage || item.onlyPage===page));
  const title=renderInline(content.values['celebrations:Heading']);
  const intro=markdown.render(content.values['celebrations:Introduction']);
  function photo(item) {
    if (!item.image) return '';
    const src=item.image.startsWith('/') ? item.image : (preview?'/admin':'')+'/page-images/'+item.image;
    return `<img src="${escape(src)}" alt="${escape(item.alt)}" loading="lazy">`;
  }
  if (showDirectory) {
    const stories=visible.map(item=>`<article id="${item.id}">${photo(item)}<h3>${renderInline(item.heading)}</h3>${markdown.render(item.body)}${mediaMarkup(item.video,item.link,item.label,'pages',!!preview)}</article>`).join('');
    const section=stories ? `<section class="event-stories" aria-labelledby="annual-celebrations">
      <h2 id="annual-celebrations">${title}</h2><div class="annual-intro">${intro}</div>${stories}</section>` : '';
    const html=await renderPage(null,'celebrations',directory,content);
    const listingHtml=await listing(db,'events',true);
    return html.replace('<!-- events -->',()=>listingHtml).replace('<!--annual-stories-->',()=>section);
  }
  if (!visible.length) return '';
  const cards=visible.map(item=>{
    return `<article>${photo(item)}<h3>${renderInline(item.heading)}</h3><div class="annual-summary">${markdown.render(item.summary)}</div>
      ${item.onlyPage==='home'?'':`<a class="text-link preview-link" href="/events#${item.id}" aria-label="Learn more about ${escape(renderInline(item.heading).replace(/<[^>]*>/g,''))}">Learn more &rarr;</a>`}</article>`;
  }).join('');
  return (await renderPage(null,'celebrations',annual,content)).replace('<!--items-->',()=>cards);
}

async function editorPreview(db,name,content,previewPage) {
  const annualHome=name==='celebrations' && previewPage==='home';
  if (name!=='home' && !annualHome) return sitePage(db,name,content);
  const other=annualHome?'home':'celebrations';
  const {rows}=await db.query('SELECT draft FROM site_pages WHERE name=$1',[other]);
  const draft=rows[0]?.draft;
  return annualHome ? sitePage(db,'home',draft,content) : sitePage(db,'home',content,draft);
}

export async function sitePage(db,name,preview,annualPreview) {
  if (name==='resources') return renderPage(db,name,templates.resources,preview);
  const home=await read('./public/index.html');
  if (name==='celebrations') {
    const html=await annualMarkup(db,preview,true);
    return home.replace('<script src="/slideshow.js" defer></script>','')
      .replace('<title>','<title>Events | ')
      .replace('href="/events"','href="/events" aria-current="page"')
      .replace(/<main\b[\s\S]*?<\/main>/,()=>'<main class="section-page" id="main" tabindex="-1">'+html+'</main>');
  }
  if (name==='home') {
    const [page,events,news,cards]=await Promise.all([renderPage(db,name,home,preview),listing(db,'events'),listing(db,'news'),annualMarkup(db,annualPreview,false)]);
    return page.replace('class="nav-home"','class="nav-home" aria-current="page"').replace('<!--annual-cards-->',()=>cards).replace(/<!-- (events|news) -->/g,(_,kind)=>kind==='events'?events:news);
  }
  const logo=await read('./views/logo-meaning.html');
  const about=(await read('./views/about.html')).replace('<!--logo-meaning-->',()=>logo.trim());
  const content=await renderPage(db,name,about,preview);
  return home.replace('<script src="/slideshow.js" defer></script>','')
    .replace('<title>','<title>Who we are | ')
    .replace('href="/about"','href="/about" aria-current="page"')
    .replace(/<main\b[\s\S]*?<\/main>/,()=>'<main class="section-page" id="main" tabindex="-1">'+content+'</main>');
}

const imageId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function publicImage(db,privateAccess=false,photos=null) {
  return async (req,res)=>{
    if (!db || !imageId.test(req.params.id)) return res.sendStatus(404);
    const result=await db.query(`SELECT photo FROM page_images WHERE id=$1 AND ($2 OR EXISTS (
      SELECT FROM site_pages WHERE (${effective})->'sections' @> jsonb_build_array(jsonb_build_object('image',$1::uuid::text) || CASE WHEN name='celebrations' THEN '{"hidden":false}'::jsonb ELSE '{}'::jsonb END)
      OR (${effective})->'slides' @> jsonb_build_array(jsonb_build_object('image',$1::uuid::text))
    ))`,[req.params.id,privateAccess]);
    if (!result.rowCount) return res.sendStatus(404);
    res.set('Cache-Control','no-store').type('webp').send(photos ? await photos.read(result.rows[0].photo) : result.rows[0].photo);
  };
}

export function pageRoutes(api,db,express,reject,preparePhoto,photos=null) {
  function photoDescription(value='') {
    if (typeof value!=='string' || value.length>500) reject('Use up to 500 characters for a photo description.');
    return value.trim();
  }
  api.get('/page-images/:id',publicImage(db,true,photos));
  api.post('/page-images',express.raw({type:'application/octet-stream',limit:'5mb'}),async(req,res)=>{
    if (!req.body?.length) reject('Choose an image.');
    const photo=await preparePhoto(req.body);
    const id=randomUUID();
    await db.query('INSERT INTO page_images(id,photo) VALUES ($1,$2)',[id,photo]);
    res.json({id});
  });
  api.get('/content/:page',async (req,res)=>{
    const name=req.params.page;
    if (!Object.hasOwn(pages,name)) return res.sendStatus(404);
    if (name==='celebrations' || name==='resources') {
      await db.query('INSERT INTO site_pages(name,live) VALUES ($1,$2) ON CONFLICT DO NOTHING',[name,initial(name)]);
    }
    const {rows:[row]}=await db.query('SELECT *, publish_at <= now() AS released FROM site_pages WHERE name=$1',[name]);
    const pending = row.draft && !row.released;
    const content = row.draft ?? row.live;
    if (req.access && !req.access.includes('pages.edit')) {
      const html=await editorPreview(db,name,content);
      return res.json({preview:html.replace(/<script\b[^>]*><\/script>/g,''),draft:!!pending,scheduled:pending && row.publish_at});
    }
    if (name==='resources') {
      content.sections=resourceCategories(content.sections,content.values);
      delete content.values['digital:Heading'];
    }
    const fields = Array.from(templates[name].matchAll(field),([,group,label,type])=>({group,label,type}));
    const values={...initial(name).values,...content.values};
    if (name==='home') {
      for (const key of Object.keys(values)) if (/^programs:(Program|Description) [123]$/.test(key)) delete values[key];
    }
    res.json({groups:pages[name],fields,version:row.version,scheduled:pending && row.publish_at,
      slides:name==='home' ? content.slides ?? originals : undefined,
      programs:name==='home' ? homePrograms(content) : undefined,
      sectionStyles:['home','about'].includes(name) ? sectionStyles : undefined,
      draft:!!pending,values,sections:content.sections});
  });
  api.post('/content/:page',express.json({limit:'512kb'}),async (req,res)=>{
    const name=req.params.page;
    if (!Object.hasOwn(pages,name)) return res.sendStatus(404);
    const {mode,values,sections,version,date}=req.body;
    if (!['preview','draft','publish','schedule','discard'].includes(mode)) reject('Choose a save option.');
    const valid = v=>typeof v==='string' && v.trim().length>0 && v.length<=30000;
    const content = {values:{},sections:[]};
    if (mode!=='discard') {
      if (name==='home') {
        content.programs=validatePrograms(req.body.programs,mode==='preview',reject);
        const slides=req.body.slides;
        if (!Array.isArray(slides)) reject('Reload the homepage editor to manage slideshow photos.');
        content.slides=slides.map(({image,alt=''})=>{
          if (typeof image!=='string' || !(originals.some(s=>s.image===image) || imageId.test(image))) reject('Invalid slideshow photo.');
          return {image,alt:photoDescription(alt)};
        });
        const ids=content.slides.map(s=>s.image).filter(id=>imageId.test(id));
        if (ids.length && (await db.query('SELECT id FROM page_images WHERE id=ANY($1::uuid[])',[ids])).rowCount!==new Set(ids).size) reject('A slideshow image is missing. Please upload it again.');
      }
      for (const key of Object.keys(initial(name).values)) {
        if (!valid(values?.[key])) reject('Complete '+key.split(':')[1]+'.');
        content.values[key]=values[key].trim();
      }
      if (!Array.isArray(sections)) reject('Check your custom sections.');
      if (name==='celebrations') {
        const seen=new Set();
        const uploads=new Set();
        for (const item of sections) {
          const {id,heading,summary,body,image,alt,hidden,onlyPage}=item || {};
          if (onlyPage!==undefined && !['home','events'].includes(onlyPage)) reject('Invalid celebration visibility.');
          if (typeof id!=='string' || !(traditions.some(t=>t.id===id) || imageId.test(id)) || seen.has(id)) reject('Invalid celebration identifier.');
          seen.add(id);
          if (!valid(heading) || !valid(summary) || !valid(body)) reject('Complete each celebration name, summary and full description.');
          if (image) {
            if (typeof image!=='string' || !(traditions.some(t=>t.image===image) || imageId.test(image))) reject('Invalid celebration image.');
            if (imageId.test(image)) uploads.add(image);
          }
          const media=photos ? {} : mediaLink(item.link,item.label,reject);
          if (!photos) media.video=await checkVideo(db,item.video,'pages',reject);
          content.sections.push({...media,id,heading:heading.trim(),summary:summary.trim(),body:body.trim(),
            image:image || null,alt:photoDescription(alt),hidden:hidden===true,onlyPage});
        }
        if (uploads.size && (await db.query('SELECT id FROM page_images WHERE id=ANY($1::uuid[])',[[...uploads]])).rowCount!==uploads.size) reject('Upload the missing celebration photo again.');
      } else for (const s of sections) {
        if (!Object.hasOwn(pages[name],s.after) || !valid(s.heading) || (!valid(s.body) && !(s.image && s.body===''))) reject('Enter a heading and content or an image for each section.');
        if (s.image && !imageId.test(s.image)) reject('Invalid section image.');
        const id=name==='resources' && resourceSections.some(group=>group.id && group.id===s.id) ? s.id : undefined;
        const style=name==='resources'?undefined:s.style??'standard';
        if (style!==undefined && (typeof style!=='string' || !Object.hasOwn(sectionStyles,style))) reject('Choose a valid display style.');
        content.sections.push({id,style,after:s.after,heading:s.heading.trim(),body:s.body.trim(),image:s.image||null,alt:photoDescription(s.alt)});
      }
    }
    if (mode==='preview') {
      const html=await editorPreview(db,name,content,req.body.previewPage);
      return res.json({html:html.replace(/<script\b[^>]*><\/script>/g,'')});
    }
    const scheduled=mode==='schedule';
    if (scheduled && !date) reject('Choose a future Houston publication time.');
    const result=await db.query(`UPDATE site_pages SET
      live=CASE WHEN $3='publish' THEN $4::jsonb ELSE ${effective} END,
      draft=CASE WHEN $3 IN ('draft','schedule') THEN $4::jsonb ELSE NULL END,
      publish_at=$5::timestamp AT TIME ZONE 'America/Chicago',version=version+1
      WHERE name=$1 AND version=$2 AND ($3<>'schedule' OR $5::timestamp AT TIME ZONE 'America/Chicago'>now())`,
      [name,version,mode,content,scheduled?date:null]);
    if (!result.rowCount) reject('Check the scheduled time or reload if another administrator updated this page.');
    res.json({ok:true});
  });
}
