import { readFile } from 'node:fs/promises';

// Keep the local schema intact. Hosted photo columns store private object IDs.
const base=await readFile(new URL('../db/schema.sql',import.meta.url),'utf8');
export const hostedSchema=base
  .replace(/CREATE TABLE IF NOT EXISTS administrators [\s\S]*?\);/,'')
  .replaceAll('photo bytea','photo uuid')
  .replaceAll('CREATE TABLE IF NOT EXISTS','CREATE TABLE')+`
CREATE TABLE site_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_limits_time ON site_limits(created_at);
`;

export const tables=['site_pages','page_images','community_posts','membership_applications','contact_messages','site_limits'];
// A fresh dedicated Supabase project with a pre-provisioned non-owner login.
export const protectSchema=tables.map(table=>`
ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.${table} TO tch_app;
CREATE POLICY server_access ON public.${table} FOR ALL TO tch_app USING (true) WITH CHECK (true);
`).join('')+`
GRANT USAGE ON SCHEMA public TO tch_app;
GRANT USAGE ON SEQUENCE public.community_posts_id_seq,public.membership_applications_id_seq,public.contact_messages_id_seq TO tch_app;
`;
