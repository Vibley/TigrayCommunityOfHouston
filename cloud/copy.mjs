import {seedPages} from '../pages.mjs';

const columns={
  site_pages:'name live draft publish_at version',
  page_images:'id photo created_at',
  community_posts:'id kind title summary body image_url published_at starts_at ends_at location photo photo_alt photo_position facebook_url facebook_label',
  contact_messages:'id name email topic message created_at',
  membership_applications:'id first_name middle_name last_name gender marital_status street_address city state zip cell home_phone email spouse_first_name spouse_middle_name spouse_last_name spouse_cell spouse_email membership_fee payment_method status member_since dues_by_year created_at'
};

export async function copySite(source,target,photos,includeSubmissions=false) {
  const counts={};
  for (const [table,list] of Object.entries(columns)) {
    if (!includeSubmissions && ['contact_messages','membership_applications'].includes(table)) continue;
    const fields=list.split(' ');
    const names=fields.join(',');
    const identity=fields[0]==='id' && table!=='page_images';
    const params=fields.map((_,i)=>'$'+(i+1)).join(',');
    const sql='INSERT INTO '+table+' ('+names+') '+(identity?'OVERRIDING SYSTEM VALUE ':'')+'VALUES ('+params+')';
    counts[table]=0;
    let cursor=null;
    while (true) {
      const result=await source.query('SELECT '+names+' FROM '+table+(cursor===null?'':' WHERE '+fields[0]+'>$1')+
        ' ORDER BY '+fields[0]+' LIMIT 10',cursor===null?[]:[cursor]);
      if (!result.rows.length) break;
      for (const row of result.rows) {
        if (row.photo) row.photo=await photos.write(row.photo);
        await target.query(sql,fields.map(key=>row[key]));
        cursor=row[fields[0]];
        counts[table]++;
      }
    }
    if (identity) await target.query('ALTER TABLE '+table+' ALTER COLUMN id RESTART WITH '+(BigInt(cursor||0)+1n));
    const check=await target.query('SELECT count(*) AS n FROM '+table);
    if (Number(check.rows[0].n)!==counts[table]) throw Error('Copy verification failed for '+table);
  }
  await seedPages(target);
  return counts;
}
