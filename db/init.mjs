import { readFile } from 'node:fs/promises';
import pg from 'pg';
import {seedPages} from '../pages.mjs';

if (!process.env.DATABASE_URL) {
  throw new Error('Set DATABASE_URL in .env to your local PostgreSQL database.');
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await seedPages(client);
  console.log('Community database is ready.');
} finally {
  await client.end();
}
