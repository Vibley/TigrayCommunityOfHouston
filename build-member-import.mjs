import {build} from 'esbuild';
import writeExcelFile from 'write-excel-file/node';
import {writeFile} from 'node:fs/promises';
import {headings} from './member-import.mjs';
await build({stdin:{contents:"export {readSheet} from 'read-excel-file/browser'; export {review} from './member-import.mjs';",resolveDir:process.cwd()},bundle:true,format:'esm',minify:true,outfile:'public/member-import.js'});
const headers=headings.map(value=>({value,fontWeight:'bold',textColor:'#FFFFFF',
  backgroundColor:'#295038',height:26,alignVertical:'center',align:'center'}));
const file=await writeExcelFile([headers],{sheet:'Members',columns:headings.map(title=>({width:Math.max(20,title.length+6)}))}).toBuffer();
await writeFile('public/TigrayCommunityMemberTemplate.xlsx',file);
