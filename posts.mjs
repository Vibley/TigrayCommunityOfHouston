import {mediaMarkup} from './media.mjs';
﻿const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function titleSlug(post) {
  const slug = post.title.toLowerCase().replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'');
  return slug || 'post';
}

export function postPath(post) {
  return '/' + post.kind + '/' + (post.slug ?? titleSlug(post));
}

// Process in ascending ID order so newer posts cannot claim older links.
export function assignPostSlugs(rows) {
  const byKind = new Map();
  for (const row of rows) {
    if (!byKind.has(row.kind)) byKind.set(row.kind, new Set());
    const reserved = byKind.get(row.kind);
    const base = titleSlug(row);
    reserved.add(base + '-' + row.id);
    let slug = base;
    for (let n = 2; reserved.has(slug); n++) slug = base + '-' + n;
    row.slug = slug;
    reserved.add(slug);
  }
  return rows;
}

async function postIndex(pool,kind) {
  const {rows} = await pool.query(`SELECT id,kind,title FROM community_posts
    WHERE kind=$1 AND ${published} ORDER BY id`, [kind]);
  return assignPostSlugs(rows);
}

function card(post, full, standalone=false) {
  const event = post.kind === 'events';
  const date = event ? post.starts_at : post.published_at;
  const label = date.toLocaleString('en-US', {
    timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: event ? 'short' : undefined
  });
  const url = post.has_photo ? '/media/' + post.id : post.image_url;
  const placement = full && event && ['left','top'].includes(post.photo_position)
    ? ' data-position="' + post.photo_position + '"' : '';
  const image = /^(https:\/\/|\/[a-z0-9])/i.test(url)
    ? '<img' + placement + ' loading="lazy" alt="' + escape(post.photo_alt || '') + '" src="' + escape(url) + '">' : '';
  const id = 'post-' + post.id;
  const path = postPath(post);
  const heading=standalone?'h1':event?'h3':'h2';
  const title=escape(post.title);
  const headline=`<${heading}>${full && !standalone ? `<a href="${path}">${title}</a>` : title}</${heading}>`;
  const media=full ? mediaMarkup(post.video_id,post.facebook_url,post.facebook_label,post.kind) : '';
  if (full && !event) {
    const summary = post.summary.trim();
    const body = post.body.trim();
    const first = body.split(/\r?\n\s*\r?\n/, 1)[0];
    const remaining = first.trim() === summary ? body.slice(first.length).trimStart() : body;
    return `<article id="${id}" data-path="${path}">
      <div class="story-lead">
        ${standalone ? '' : image}
        <div>
          <time datetime="${date.toISOString()}">${label}</time>
          ${headline}
          <p>${standalone ? image : ''}${renderInline(post.summary)}</p>
        </div>
      </div>
      <div class="post-body">${markdown.render(remaining)}</div>${media}
    </article>`;
  }
  const eventBody = full ? post.body?.trim() : '';
  const summaryHtml = eventBody ? '' : `<p>${renderInline(post.summary)}</p>`;
  const detail = eventBody ? '<div class="post-body">' + markdown.render(eventBody) + '</div>'
    : full ? '' : '<a class="text-link preview-link" href="' + path + '">' +
      (event ? 'View details' : 'Read more') + ' →</a>';
  const leftFlyer = image && full && event && post.photo_position === 'left';
  return `<article id="${id}" data-path="${path}">${image}${leftFlyer ? '<div class="event-copy">' : ''}
    <time datetime="${date.toISOString()}">${label}${event ? ' CT' : ''}</time>
    ${headline}
    ${event ? '<strong>' + escape(post.location) + '</strong>' : ''}
    ${summaryHtml}${detail}${media}${leftFlyer ? '</div>' : ''}</article>`;
}

import {markdown,renderInline} from './post-markdown.mjs';


export const published = "published_at <= now() AND (kind <> 'events' OR COALESCE(ends_at, starts_at) > now())";

async function loadPosts(pool,kind,limit,postId) {
  const {rows}=await pool.query(`
    SELECT id,kind,title,summary,body,image_url,photo IS NOT NULL AS has_photo,photo_alt,photo_position,
      published_at,starts_at,location,video_id,facebook_url,facebook_label FROM community_posts WHERE kind = $1 AND ${published}
    AND ($3::bigint IS NULL OR id = $3)
    ORDER BY ${kind==='events'?'starts_at ASC':'published_at DESC'}, id DESC
    LIMIT $2`, [kind,limit,postId]);
  return rows;
}

export async function postDetail(pool,kind,slug) {
  const index = await postIndex(pool,kind);
  const legacyId = slug.match(/-(\d{1,18})$/)?.[1];
  const entry = index.find(row => row.slug === slug)
    ?? index.find(row => String(row.id) === legacyId);
  if (!entry) return null;
  if (entry.slug !== slug) return {redirect:postPath(entry)};
  const [post]=await loadPosts(pool,kind,1,entry.id);
  if (!post) return null;
  post.slug = entry.slug;
  return {post,html:'<div class="posts post-list">'+card(post,true,true)+'</div>'};
}

export async function listing(pool, kind, full = false) {
  const events = kind === 'events';
  let rows;
  try {
    if (pool) rows=await loadPosts(pool,kind,full ? null : 3,null);
    if (rows?.length) {
      const index = full ? assignPostSlugs([...rows].sort((a,b) => a.id-b.id)) : await postIndex(pool,kind);
      const slugs = new Map(index.map(row => [row.id,row.slug]));
      for (const row of rows) row.slug = slugs.get(row.id);
    }
  } catch (error) {
    console.error('Cannot load community posts', error.code);
  }
  if (!rows) return '<p>We couldn’t load ' + kind + ' right now. Please check back soon.</p>';
  if (!rows.length) return events ? '<p>We’ll share dates and locations here as gatherings are confirmed.</p>'
    : '<p>Check back here for community news and announcements.</p>';
  return '<div class="posts ' + (full ? 'post-list' : 'cards') + '">' +
    rows.map(row => card(row, full)).join('') + '</div>';
}
