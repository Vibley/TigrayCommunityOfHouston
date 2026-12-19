# Vercel and Supabase setup

The existing local site still runs with `npm start` on 127.0.0.1. Keep its .env and PostgreSQL database local. The Vercel entry is `api/index.mjs`, which never starts a listener or uses local admin passwords. The static build copies browser assets to dist. Express renders the HTML pages.

## Verify locally

From the repository root with Node.js 22 or newer, npm dependencies and local PostgreSQL available, run these commands.

```powershell
npm.cmd run check
npm.cmd run check:cloud
node --env-file=.env check-admin.mjs
npm.cmd run cloud:inventory
```

Both test suites use temporary database tables. The cloud check uses simulated Auth and Storage, including an app restart. Inventory reads local row counts only. It never contacts Supabase. The browser suite needs Edge.

## Prepare an isolated preview

Use separate Supabase projects and separate Vercel environment values for preview and production. Keep preview deployments access protected. A preview contains copies of drafts and uploaded images. Review them before copying, and use synthetic content for untrusted environments. Never give production credentials to preview branches.

1. Create a dedicated empty Supabase project. Disable public signups. Create and confirm the protected system administrator in Supabase Auth. Set ADMIN_USER_IDS to the protected UUIDs in both the migration environment and Vercel. The initial migration seeds these accounts into site_administrators. Keep the UUIDs synchronized. Use the Staff Accounts tab to create other staff accounts, adjust their permissions or revoke access. Supabase handles credentials and mandatory authenticator verification. Sign in again before changing staff access if more than five minutes have passed. Deleting staff permanently deletes their Supabase Auth login in this dedicated project.
2. Create a **private** Storage bucket named `community-photos` for image/webp, with a file size limit of at least 4 MiB. Do not add public read or write policies. Use a dedicated server secret key. The application checks publication or admin access before returning bytes. Back up the bucket separately from PostgreSQL.
3. Create a dedicated PostgreSQL login named `tch_app` with a generated password using the database role settings. Give it no elevated privileges, no role memberships and no RLS bypass. The migration grants table access and creates row security policies. Disable the Supabase Data API if unused. Do not run the local db:init against Supabase.
4. Copy the shared pooler URLs for that project. The migration uses the postgres account in session mode on port 5432. The app uses tch_app in transaction mode on port 6543. URL-encode passwords and remove query parameters. TLS certificate verification is enforced.

## Settings

| Name | Where | Value |
| --- | --- | --- |
| SUPABASE_URL | Vercel and migration | https://PROJECTREF.supabase.co |
| SUPABASE_SECRET_KEY | Vercel and migration | Server-only sb_secret_ key |
| SUPABASE_PUBLISHABLE_KEY | Vercel | sb_publishable_ key |
| ADMIN_USER_IDS | Vercel | Comma-separated confirmed Auth UUIDs |
| SITE_ORIGINS | Vercel | Exact HTTPS origins with no trailing slash. Use a stable preview alias for preview and https://tigraycommunityhouston.org for production |
| SUPABASE_DATABASE_URL | Vercel | postgresql://tch_app.PROJECTREF:PASSWORD@POOLER_HOST:6543/postgres |
| MIGRATION_DATABASE_URL | Migration only | postgresql://postgres.PROJECTREF:PASSWORD@POOLER_HOST:5432/postgres |
| SUPABASE_DB_CA | Both if required | Trusted project CA PEM from Supabase, using literal newlines or escaped newline sequences |

Use the actual lowercase project reference and pooler hostname. Never put the migration password, local DATABASE_URL, .env files or admin passwords in Vercel. Store server secrets in protected environment settings. Keep migration settings in an ignored local .env.migration file, separate from .env.

## One-time copy to an empty project

Back up local PostgreSQL first. Freeze edits for the final copy and check the destination project reference. The following command **writes to the destination**. Run it only when ready to transfer the content.

```powershell
node --env-file=.env --env-file=.env.migration cloud/migrate.mjs --apply
```

The copy uses a read-only local snapshot. It transfers pages, drafts, schedules, posts and images, preserves IDs, checks row counts and resets identity counters. It excludes local administrator credentials, membership applications and contact messages. Only append `--include-submissions` after reviewing and authorizing transfer of **all** applications and messages to production. Use a separate reviewed import if a subset is needed.

Existing destination tables stop the copy. A database failure rolls back the transaction. Uploaded Storage objects are outside that transaction, so check the bucket for unused objects before retrying. Never rerun against a live site. The local and cloud databases do not synchronize after migration.

## Release checks

1. Review git status and commit the source and lockfile to the intended private repository. Confirm secrets, dumps and local data are excluded. Import the repository root into Vercel using the Other preset and the checked-in vercel.json. Use a supported Node.js 22 or 24 runtime and keep the build and output overrides in source control.
2. Deploy a protected preview with its own exact SITE_ORIGINS alias. Check /, /about, /events, /news, /resources/, /contact and /become-a-member/. Verify published content appears, static assets load and the dynamic templates are not served as raw HTML.
3. Check /admin sign-in and logout, a rejected non-admin, draft visibility, photo replacement and publishing. Hosted uploads are limited to 4 MiB before and after processing. Local uploads stay at 5 MiB. Confirm the public image route refuses drafts. Test both forms with synthetic records and confirm admin-only access. Verify the database role cannot bypass RLS and anonymous API clients cannot read submissions.
4. Verify backups and recovery, project access, privacy notices and the Vercel plan before launch. Repeat the copy into a separate empty production project with production settings. Verify the production deployment before changing DNS.
5. Configure the apex domain and www redirect in Vercel. Use the DNS values Vercel provides and preserve existing email records. Check HTTPS, the canonical hostname and both forms after cutover. Keep a record of previous DNS settings. If rolling back, preserve any new submissions before switching databases.

References include [Vercel Functions](https://vercel.com/docs/functions), [Supabase pooling](https://supabase.com/docs/guides/database/connecting-to-postgres), [API keys](https://supabase.com/docs/guides/api/api-keys) and [private Storage](https://supabase.com/docs/guides/storage/serving/downloads).

## Production authenticator enrollment

Enable authenticator app enrollment and verification in the production Supabase project before deploying this version. Confirm administrator recovery access in Supabase. Use a separate Supabase project for previews. The hosted sign-in flow labels its QR codes Tigray Community of Houston - Production. Local sign-in uses a password only.

After deployment, sign in with an approved account, scan the production QR code, and verify it. Keep the Dev entry separate. Existing verified Supabase TOTP factors are reused, so rename an existing entry in the authenticator if needed. No administrator data or keys should be copied from the local database. Hosted dashboard access requires a Supabase-validated session with aal2. Run npm run check:cloud for mocked coverage and verify the full flow against a staging project before rollout.
