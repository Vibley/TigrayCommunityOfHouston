import {localRuntime} from './db/local-runtime.mjs';
import {createApp} from './community-app.mjs';

const pool=process.env.DATABASE_URL ? await localRuntime(process.env.DATABASE_URL) : null;
pool?.on('error', error => console.error('PostgreSQL connection error', error.code));
async function pruneAudit() {
  const {rows}=await pool.query('SELECT public.prune_local_activity() AS removed');
  if (Number(rows[0].removed)) console.log('Expired security audit entries removed:',rows[0].removed);
}
if (pool) {
  await pruneAudit();
  setInterval(()=>pruneAudit().catch(err=>console.error('Audit cleanup failed',err.code)),3600000).unref();
}
const app = createApp(pool);
const port = Number(process.env.PORT ?? 3004);
const server = app.listen(port, '127.0.0.1', () => console.log(`Community site running at http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => pool?.end()));
}
