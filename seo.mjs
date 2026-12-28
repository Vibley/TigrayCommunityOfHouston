import {plainSummary} from './post-markdown.mjs';
import {assignPostSlugs, postPath, published} from './posts.mjs';

const origin='https://tigraycommunityhouston.org';
const name='Tigray Community of Houston';
const alternateName='Houston Tigray Community';
const pages={
  '/': [name+' | Events, Culture & Membership',
    'Connect with the Tigray community in Houston, Texas. Find cultural celebrations, family gatherings, community news and ways to volunteer or become a member.'],
  '/about': ['About the '+name,
    'Meet the Houston Tigray community. Learn how Tigrayan families in Greater Houston founded our nonprofit in 2017 and what our logo represents.'],
  '/events': ['Tigrayan Events & Celebrations in Houston | '+name,
    'Find upcoming Houston Tigray community events, including family gatherings and cultural celebrations. Explore our annual traditions and event details.'],
  '/news': ['News & Announcements | '+name,
    'Read news and announcements from the Tigray Community of Houston, including updates on local events, celebrations and community programs.'],
  '/resources/': ['Community Resources | '+name,
    'Explore resources and useful links for Tigrayan families and newcomers in Greater Houston, Texas.'],
  '/contact': ['Contact & Volunteer | '+name,
    'Get in touch with the Tigray Community of Houston to ask questions, volunteer or learn about community programs in Greater Houston.'],
  '/become-a-member/': ['Membership | '+name,
    'Join the Houston Tigray community. Apply for membership online or pay your membership fee through Zeffy.']
};
const siteInfo={
  '@context':'https://schema.org',
  '@graph':[
    {'@type':'WebSite','@id':origin+'/#website',name,alternateName,url:origin+'/',publisher:{'@id':origin+'/#organization'}},
    {'@type':'Organization','@id':origin+'/#organization',name,alternateName,url:origin+'/',
      logo:origin+'/community-logo-modern.png',
      areaServed:{'@type':'City',name:'Houston',containedInPlace:{'@type':'State',name:'Texas'}},
      sameAs:['https://www.facebook.com/HoustonTigrayCommunity/','https://www.youtube.com/channel/UCCGpSs2CkiO-jKNolX11_IA']}
  ]
};
const escape=text=>text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const absolute=path=>new URL(path,origin).href;

export function withMetadata(html,path,post) {
  const url=absolute(post ? postPath(post) : path);
  const [title,description]=post ? [post.title+' | '+name,plainSummary(post.summary)] : pages[path];
  const tags=[
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${url}">`,
    ...Object.entries({
      'og:site_name':name,'og:type':post?.kind==='news'?'article':'website',
      'og:title':title,'og:description':description,'og:url':url,
      'og:image':absolute(post?.has_photo?'/media/'+post.id:'/community-celebration.jpg')
    }).map(([key,value])=>`<meta property="${key}" content="${escape(value)}">`)
  ];
  if (path==='/') {
    tags.push('<meta name="google-site-verification" content="rbeE7YjeTF08S4UH6JaEDSro8gp4v69mkFeDwmGeWHk" />');
    tags.push(`<script type="application/ld+json">${JSON.stringify(siteInfo)}</script>`);
  }
  return html.replace(/<title>.*?<\/title>/,()=>tags.join('\n  '));
}

export function registerSearchRoutes(app,pool) {
  app.get('/robots.txt',(_req,res)=>res.type('text').send(
    'User-agent: *\nAllow: /\n\nSitemap: '+origin+'/sitemap.xml\n'
  ));
  app.get('/sitemap.xml',async(_req,res)=>{
    const paths=Object.keys(pages);
    if (pool) {
      const {rows}=await pool.query('SELECT id,kind,title FROM community_posts WHERE '+published+' ORDER BY id');
      paths.push(...assignPostSlugs(rows).map(postPath));
    }
    const entries=paths.map(path=>'  <url><loc>'+escape(absolute(path))+'</loc></url>');
    res.type('application/xml').send(['<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',...entries,'</urlset>'].join('\n'));
  });
}
