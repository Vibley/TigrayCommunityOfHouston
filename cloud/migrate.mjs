import pg from 'pg';
import {databaseOptions,storage} from './services.mjs';
import {hostedSchema,protectSchema,tables} from './schema.mjs';
import {installStaff} from './staff-schema.mjs';
import {copySite} from './copy.mjs';

// Database diagnostics can include row values. Do not log source records.
main().catch(err=>{
  console.error('Migration failed',err.code || err.name,'Check the project, roles, certificate and private bucket.');
  process.exitCode=1;
});

async function main() {
  const env=process.env;
  const flags=process.argv.slice(2);
  const apply=flags.includes('--apply');
  if (flags.some(f=>!['--apply','--include-submissions'].includes(f))) throw Error('Unknown migration option');
  if (!['localhost','127.0.0.1'].includes(new URL(env.DATABASE_URL).hostname)) throw Error('Source must be local');
  const source=new pg.Client({connectionString:env.DATABASE_URL});
  await source.connect();
  try {
    await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const table of tables.filter(t=>t!=='site_limits')) {
      const {rows:[row]}=await source.query('SELECT count(*) AS n FROM '+table);
      console.log(table,row.n);
    }
    if (!apply) console.log('Inventory only. No remote connections or changes.');
    else {
      const photos=storage(env);
      const ref=new URL(env.SUPABASE_URL).hostname.split('.')[0];
      if (new URL(env.MIGRATION_DATABASE_URL).username!=='postgres.'+ref) throw Error('Check destination project');
      const dest=new pg.Client(databaseOptions(env,true));
      await dest.connect();
      try {
        await dest.query('BEGIN');
        await dest.query('SET LOCAL search_path TO public');
        // CREATE TABLE intentionally fails if this is not an empty destination.
        await dest.query(hostedSchema);
        await dest.query(protectSchema);
          await installStaff(dest,(env.ADMIN_USER_IDS || '').split(',').map(id=>id.trim()).filter(Boolean));
        const counts=await copySite(source,dest,photos,flags.includes('--include-submissions'));
        await dest.query('COMMIT');
        console.log('Committed and verified row counts',counts);
      } catch(error) {
        await dest.query('ROLLBACK');
        throw error;
      } finally {await dest.end();}
    }
  } finally {await source.end();}
}
