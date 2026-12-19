import pg from 'pg';
import { createApp } from '../community-app.mjs';
import { cloudServices, databaseOptions } from '../cloud/services.mjs';

// One small pool per warm function. Never fall back to local settings.
const pool=new pg.Pool(databaseOptions(process.env));
pool.on('error',err=>console.error('Hosted database error',err.code));
export default createApp(pool,cloudServices(process.env,pool));
