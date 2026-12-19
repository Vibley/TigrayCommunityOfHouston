import {randomUUID} from 'node:crypto';

const limit=50*1024*1024;
const validId=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function mediaLink(link='',label='',reject) {
  if (typeof link!=='string' || typeof label!=='string') reject('Check the media link and button text.');
  link=link.trim();
  if (!link) return {link:'',label:''};
  const url=URL.canParse(link) && new URL(link);
  if (!url || url.protocol!=='https:' || url.username || url.password || link.length>2048)
    reject('Enter an HTTPS link or clear it to remove the button.');
  if (label.trim().length>100) reject('Limit button text to 100 characters.');
  const host=url.hostname.replace(/^(www|m)\./,'');
  const provider=({'facebook.com':'Facebook','fb.watch':'Facebook','youtube.com':'YouTube','youtu.be':'YouTube','vimeo.com':'Vimeo'})[host];
  return {link:url.href,label:label.trim() || (provider?'Watch on '+provider:'Watch video')};
}

export async function checkVideo(db,id,scope,reject) {
  if (!id) return null;
  if (typeof id!=='string' || !validId.test(id) ||
      !(await db.query('SELECT 1 FROM local_videos WHERE id=$1 AND scope=$2',[id,scope])).rowCount)
    reject('Video unavailable. Upload the video again.');
  return id;
}

export function mediaMarkup(video,link,label,scope,preview=false) {
  const player=video && validId.test(video)
    ? '<video controls playsinline preload="metadata" aria-label="Video" src="'+(preview?'/admin':'')+'/videos/'+scope+'/'+video+'"></video>' : '';
  const button=link && /^https:\/\//i.test(link)
    ? '<a class="button" href="'+escape(link)+'" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">▶</span> '+escape(label || 'Watch video')+'</a>' : '';
  return player || button ? '<div class="entry-media">'+player+button+'</div>' : '';
}

export function localVideos(app,api,db,express,reject) {
  api.post('/videos/:scope',express.raw({type:'application/octet-stream',limit}),async(req,res)=>{
    const {scope}=req.params;
    if (!['events','news','pages'].includes(scope)) return res.sendStatus(404);
    const bytes=req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length<32) reject('Select a valid MP4 or WebM video.');
    const mp4=bytes.toString('ascii',4,8)==='ftyp' && bytes.includes('moov') && bytes.includes('vide') && bytes.includes('mdat');
    const webm=bytes.readUInt32BE(0)===0x1a45dfa3 && bytes.subarray(0,128).includes('webm') && bytes.includes('V_');
    if (!mp4 && !webm) reject('Choose an MP4 or WebM video.');
    const id=randomUUID();
    await db.query('INSERT INTO local_videos(id,scope,mime,content) VALUES ($1,$2,$3,$4)',[id,scope,mp4?'video/mp4':'video/webm',bytes]);
    res.json({id});
  });
  const serve=privateAccess=>async(req,res)=>{
    const {scope,id}=req.params;
    if (!db || !validId.test(id) || !['events','news','pages'].includes(scope)) return res.sendStatus(404);
    const {rows:[file]}=await db.query(`SELECT mime,octet_length(content) AS size FROM local_videos v
      WHERE id=$1 AND scope=$2 AND ($3 OR EXISTS (
        SELECT 1 FROM community_posts WHERE video_id=v.id AND kind=v.scope AND published_at<=now()
        AND (kind='news' OR coalesce(ends_at,starts_at)>now())
      ) OR (scope='pages' AND EXISTS (
        SELECT 1 FROM site_pages, jsonb_array_elements((CASE WHEN publish_at<=now() THEN draft ELSE live END)->'sections') AS item
        WHERE name='celebrations' AND item->>'video'=v.id::text AND item->>'hidden' IS DISTINCT FROM 'true'
      )))`,[id,scope,privateAccess]);
    if (!file) return res.sendStatus(404);
    res.set({'Accept-Ranges':'bytes','Content-Type':file.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    const ranges=req.range(file.size);
    let start=0,end=file.size-1;
    if (ranges===-1) return res.status(416).set('Content-Range','bytes */'+file.size).end();
    if (ranges?.type==='bytes' && ranges.length===1) {
      ({start,end}=ranges[0]);
      res.status(206).set('Content-Range','bytes '+start+'-'+end+'/'+file.size);
    }
    res.set('Content-Length',String(end-start+1));
    if (req.method==='HEAD') return res.end();
    const {rows:[chunk]}=await db.query('SELECT substring(content FROM $2 FOR $3) AS bytes FROM local_videos WHERE id=$1',[id,start+1,end-start+1]);
    res.end(chunk.bytes);
  };
  app.get('/videos/:scope/:id',serve(false));
  api.get('/videos/:scope/:id',serve(true));
}
