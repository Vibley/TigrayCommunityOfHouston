import {copyFile, mkdir, readdir} from 'node:fs/promises';

// The HTML templates must go through Express, including / and /resources/.
await mkdir('dist',{recursive:true});
for (const entry of await readdir('public',{withFileTypes:true})) {
  if (entry.name==='TigrayCommunityMemberTemplate.xlsx' || entry.isFile() && /\.(js|css|png|jpg|webp)$/i.test(entry.name)) {
    await copyFile('public/'+entry.name,'dist/'+entry.name);
  }
}
