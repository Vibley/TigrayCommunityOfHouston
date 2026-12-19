# Tigray Community of Houston

Technical documentation

**Website, administration and operations**  
December 14, 2026 · Maintainer edition

[Public website](https://tigraycommunityhouston.org/) · [Admin portal](https://tigraycommunityhouston.org/admin) · [Sitemap](https://tigraycommunityhouston.org/sitemap.xml)

This guide follows the application source in this workspace. It covers the public website, the editorial dashboard, membership administration and the services that support them. Use the paths below to find the implementation when behavior changes.

### Guide contents

01 · System architecture  
02 · Local development  
03 · Hosted configuration and access  
04 · Data model and storage  
05 · Public pages and form contracts  
06 · Editorial workflow  
07 · Admin endpoints and member records  
08 · Zeffy and search visibility  
09 · Testing and release  
10 · Migration, backups and recovery  
11 · Troubleshooting and source map  

**Scope.** This guide documents project behavior and operating procedures. It contains no administrator credentials, member records or payment details.

## 01 · System architecture

Visitors use a server-rendered website. Staff work in a separate administrative interface served by the same Express application. Both interfaces rely on the same data within an environment.

```text
Browser
   |-- CSS, scripts, static photos --> Vercel static files (dist/)
   |-- HTML, forms, admin requests --> api/index.mjs
                                         |
                                    community-app.mjs
                                         |
                     +-------------------+------------------+
                     |                   |                  |
                PostgreSQL         Supabase Auth     Private Storage
              content, people      staff identity      WebP photos

Membership fee and donation links --> Zeffy checkout
                                      |-- optional return to thank-you page
```

### How requests reach the site

1. `vercel.json` specifies the function entry point, build command, static output folder, security headers and template files included with the function.
2. `cloud/build.mjs` copies top-level JavaScript, CSS and supported image assets from `public/` to `dist/`. HTML is rendered through Express. Keep templates in the function bundle.
3. `api/index.mjs` constructs a PostgreSQL pool and hosted services. `community-app.mjs` registers public pages, search endpoints, form handlers and the administrator router.
4. `server.mjs` starts the local listener on loopback. Local development uses the same application with a different authentication and storage configuration.

### Key boundaries

| Concern | Local development | Hosted website |
| --- | --- | --- |
| Database | PostgreSQL 17 via Docker Compose | Supabase PostgreSQL |
| Admin identity | Local accounts and process sessions | Supabase Auth, authenticator verification and staff permissions |
| Uploaded photos | Database binary columns | Private objects referenced by UUID |
| Requests | Loopback listener, default port 3004 | HTTPS on configured origins |
| Payments | External Zeffy links | External Zeffy links |

**Operating rule.** Deploying code does not copy local data. Publishing in the dashboard updates the database for the environment you are using. Confirm the hostname before editing.

## 02 · Local development

### Prepare a clean checkout

Use Node.js 22 or newer, npm, Docker Desktop with Compose, and Microsoft Edge for the browser checks. Run PowerShell commands from the project root.

```powershell
npm.cmd ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Set `TIGRAY_DB_PASSWORD` and the corresponding password in `DATABASE_URL`. Encode reserved characters in the URL. Keep the host local. The Compose defaults are user `tigray`, database `tigray_community`, and host port `55434`. `PORT` overrides the web listener port.

```powershell
docker compose up -d --wait postgres
npm.cmd run db:init
npm.cmd start
```

Open [the local homepage](http://127.0.0.1:3004/) and [local administration](http://127.0.0.1:3004/admin). A new database prompts the first visitor to create an administrator. Use a unique password of at least 15 characters. Keep the local app off public tunnels.

### Verify and maintain

- `docker compose ps` should report a healthy PostgreSQL service. `npm.cmd run cloud:inventory` lists local row counts without copying records.
- `db/init.mjs` applies `db/schema.sql` and seeds missing page records. Existing page edits are preserved. Review schema changes first and confirm that `DATABASE_URL` points to the intended local database.
- Without a configured database, the site can render fallback content. Forms and the dashboard need a database. An empty local directory says nothing about production membership.
- Restart the Node process after changing server modules or startup-loaded templates. Stop it with Ctrl+C. Use `docker compose stop postgres` to pause the database without deleting the volume.

### Keep test data isolated

Use fictional people, contact details and files. Do not put production credentials in local development settings. Keep environment files, database dumps, certificates and exports outside published assets. Review both `.gitignore` and `.vercelignore` before a release. A database backup may contain contact details, addresses and local password hashes.

## 03 · Hosted configuration and access

The linked Vercel project is `tigraycommunityofhouston`. Its public origin is `https://tigraycommunityhouston.org`. Use separate projects or isolated credentials for preview and production. This table identifies required settings without disclosing values.

| Variable | Purpose and location |
| --- | --- |
| `SUPABASE_URL` | Supabase project origin for runtime and migration. |
| `SUPABASE_DATABASE_URL` | Runtime transaction pooler, port 6543, user `tch_app.PROJECTREF`. |
| `SUPABASE_PUBLISHABLE_KEY` | Hosted Auth requests for sign-in and user validation. |
| `SUPABASE_SECRET_KEY` | Server-only access to the private photo bucket. Also used for migration. |
| `ADMIN_USER_IDS` | Confirmed Supabase Auth UUIDs of protected system administrators, seeded during migration. |
| `SITE_ORIGINS` | Comma-separated exact HTTPS origins without trailing slashes. Include the hostname actually served. |
| `SUPABASE_DB_CA` | Optional trusted CA certificate for the database connection. |
| `MIGRATION_DATABASE_URL` | Migration only. Session pooler on port 5432 using the destination project’s privileged login. |

### Administrator lifecycle

1. Sign in as an owner or protected system administrator. Open Staff Accounts and create a staff account using a verified email address and unique password. Give the password to the intended person securely. They enroll an authenticator on first production sign-in.
2. Choose a role and customize individual permissions as needed. Owner access includes staff management. Changes to staff access require a sign-in within the last five minutes.
3. Deactivate an account to revoke portal access. Delete it to remove the staff login permanently from this dedicated Supabase project. Review separate hosting and backup access.

Hosted sign-in uses a secure, HTTP-only, same-site cookie. The app checks Supabase identity, two-factor verification and active staff permissions on authenticated requests. The session lasts at most one hour. Local sessions last up to eight hours and end on restart. Local and hosted staff accounts are separate.

### Request controls

`cloud/services.mjs` checks the host and requires a matching Origin for POST requests. Hosted login, contact and membership submissions are limited to ten attempts per IP and path in a minute bucket. The app stores a digest for the bucket. Admin responses use no-store and noindex headers. Authorization remains necessary even when a URL is absent from search.

## 04 · Data model and storage

The local schema lives in `db/schema.sql`. `cloud/schema.mjs` derives the hosted schema, replaces photo bytes with object identifiers, omits local administrators and adds request counters. Hosted tables use row-level security and server-role policies.

| Table | What it contains | Important behavior |
| --- | --- | --- |
| `site_pages` | Name, live JSON, draft JSON, publish time, version | One shared draft per page. Reads use a scheduled draft once it is due. |
| `community_posts` | Events and news, summary, body, dates, location and photo | A null publication time means draft. Dates control visibility. |
| `page_images` | Image UUID, photo and creation time | Published references control public access. |
| `membership_applications` | Applicant, address, contact and spouse fields, status and member date | Applications and members share this table. |
| `contact_messages` | Sender, email, topic, message and timestamp | Staff read submissions in Messages. |
| `administrators` | Local email and password hash | Local only. No hosted administrator passwords here. |
| `site_administrators` | Hosted staff roles, permissions and status | Linked by UUID to Supabase Auth. Owners manage other staff in Staff Accounts. |
| `site_limits` | Request bucket, count and creation time | Hosted only. Short-lived request accounting. |

### Media lifecycle

Images are processed with Sharp, rotated as necessary, resized within 1800 × 1800 without enlargement, and encoded as WebP. The editor accepts JPEG, PNG and WebP. The local photo limit is 5 MiB. Hosted uploads must meet a 4 MiB limit before and after processing.

Hosted media is stored in the private `community-photos` bucket. The application authorizes reads and serves bytes through its own routes. Static images checked into `public/` follow the static build path instead.

Removing a reference from a page does not guarantee removal of the stored object. Before any cleanup, check live content, drafts, scheduled sections and slideshow references. Restore database references and matching objects together.

### Concurrent edits

Page saves use the page version. Member operations compare the record version derived from PostgreSQL `xmin`. A stale editor should refresh, reconcile changes and submit again. Avoid overwriting a newer edit. Legacy membership fee fields do not constitute a payment ledger.

## 05 · Public pages and form contracts

The public origin is [tigraycommunityhouston.org](https://tigraycommunityhouston.org/). Paths in this guide are relative to that origin. The browser submits forms through `public/form.js`. Express validates submissions before writing them to PostgreSQL.

| Method and path | Responsibility |
| --- | --- |
| GET `/` and `/about` | Homepage and organization information. The homepage combines editable sections, recent posts and annual celebrations. |
| GET `/events` and `/news` | Event directory and published news. Individual stories use a title slug ending in a numeric ID. |
| GET `/resources/` | Editable categories, links and supporting content. |
| GET and POST `/contact` | Display the inquiry form or store a contact message. |
| GET and POST `/become-a-member/` | Display the application or create a pending record. |
| GET `/media/:id` | Published post photo by post number. |
| GET `/page-images/:id` | Publicly referenced page photo by UUID. |
| GET `/robots.txt` and `/sitemap.xml` | Crawler guidance and the public URL list. |
| GET `/thank-you/membership` and `/thank-you/donation` | Public Zeffy return pages. See section 08. |

### Contact

Send URL-encoded `name`, `email`, `topic` and `message`. Accepted topics are General question, Volunteering and Community programs. Name and email limits are 100 and 254 characters. Messages must contain 1–4,000 characters. Staff retrieve the record in the Messages tab. The route does not send notification email.

### Membership application

Required fields are `first_name`, `last_name`, `street_address`, `city`, `state`, `zip` and `cell`. Optional fields include middle name, gender, marital status, email, home phone and spouse details. See the field list and validation in `membership.mjs` before changing the form.

Both endpoints accept URL-encoded bodies up to 24 KB as configured in Express. A successful insert returns HTTP 201 with a JSON message. Review validation messages on 400 and database availability on 503. Before retrying a submission after a timeout, check whether the first request succeeded.

## 06 · Editorial workflow

Open **Admin → Pages**. Home, About, Annual Celebrations and Resources have separate saved revisions. The live preview uses unsaved form data in an iframe. Inspect the published URL separately after release.

### Homepage and About

- **Community programs.** On Home, select Edit community programs. Edit the label and heading, expand a card, and change its icon, title, rich description, link and visibility. Leave both link fields empty to omit the link. Reorder with Move up or Move down. Hiding all programs hides the section.
- **Custom sections.** Choose Add section, enter a heading and content or an image, then select Show after. Standard Card is the default. Highlighted Card uses a warm background and colored edge. Plain Section keeps a simple divider. The controls are available on Home and About.
- **Slideshow.** Upload, reorder or remove photos on Home. Multiple photos rotate every 30 seconds. One photo is static. Removing all photos leaves a text banner.
- **Annual celebrations.** One editor controls the homepage cards and the Events stories. Check both previews before publishing. Resources uses its own category editor.

### What Save does

| Choice | Result |
| --- | --- |
| Save draft | Replaces the shared draft. Saving a new draft cancels a pending page schedule. |
| Publish now | Makes the selected page’s edits live together. |
| Schedule | Uses Houston time. On subsequent requests, the due draft becomes the effective content. No separate publishing job is required. |
| Discard draft | Returns the editor to the live page. Confirm the correct page before discarding. |

### News and events

Posts have a single stored version. Saving a published post as a draft removes it from public view. Choose **Keep publication time** to retain the date while editing. News also allows a custom publication date, including a past date. The upcoming event list uses the end time when present and otherwise removes the event at its start time.

Use `America/Chicago` when comparing dates. Homepage preview and rich-text editing use `public/page-editor.js` and the generated `public/visual-editor.js`. The server formats Markdown through `pages.mjs` and `posts.mjs`.

## 07 · Admin endpoints and member records

All paths below use the `/admin` prefix. The HTML shell is public so staff can sign in. Session checks protect records and changes. Responses containing admin data should never be cached by a shared proxy.

| Request | Contract |
| --- | --- |
| GET `/session` | Returns session and setup information. Hosted responses identify hosted mode. |
| POST `/login` or `/logout` | Sign in with email and password or end the session. |
| GET `/list/:section` | Returns events, news, applications, members or messages. Accounts are local only. |
| POST `/save` | Multipart post editor. Handles event or news text, publication mode, date and optional photo. |
| GET `/content/:page` | Loads the editable content, field definitions, draft state and version. |
| POST `/content/:page` | JSON, up to 512 KB. Modes include preview, draft, schedule, publish and discard. Preview returns rendered HTML. |
| POST `/page-images` | Raw image bytes as `application/octet-stream`. Returns an image ID. |
| GET `/page-images/:id` | Authorized preview of a stored image. |
| POST `/members/new` or `/members/:id` | JSON, up to 16 KB. Adds or updates a record. Existing records require the version. |
| POST `/remove/:section/:id` | Removes a supported record. Member deletion requires the current version. |
| POST `/setup` or `/accounts` | Local administrator setup and account creation only. |

### From application to directory

A public application starts **Pending**. Staff can review, edit, decline or approve it. Declined applications stay in the applications list. Approval moves a record to **Active** and sets the Houston membership date. Staff can also create members directly.

The directory shows Active members by default. Search by name, email or phone, or switch to Inactive or all statuses. The browser filters the fetched list before paging it into groups of 20. The eye button reveals the address visually. The full record is already available to the signed-in browser.

Use Inactive when retaining a member’s history is appropriate. Delete permanently removes the database row. If an update returns 409, refresh the record and compare changes before retrying.

## 08 · Zeffy and search visibility

### Payment handoff

The public website links to two different Zeffy campaigns. Check both the link text and destination on the homepage, membership form and navigation. The administrator portal has no payment ledger, Zapier receiver or automated fee reconciliation.

| Purpose | External checkout | Return URL to configure in Zeffy |
| --- | --- | --- |
| Membership fees | [Membership campaign](https://www.zeffy.com/en-US/donation-form/tigray-community-houstons-memberships) | [Membership thank-you page](https://tigraycommunityhouston.org/thank-you/membership) |
| General gifts | [Donation campaign](https://www.zeffy.com/en-US/donation-form/make-a-difference-for-houston-tigray-community) | [Donation thank-you page](https://tigraycommunityhouston.org/thank-you/donation) |

**Confirm payments in Zeffy.** Anyone can open either return page. A visit supplies no proof of payment and changes no membership status. Both pages strip query strings with a redirect and send no-store, no-referrer and noindex directives. Do not include personal data in return URLs.

The shared `views/thank-you.html` template supports embedded and standalone visits. Home and Upcoming Events target the top window. Only the donation page includes `views/campaign-share.html`. WhatsApp, Facebook, email and Copy Link use the original campaign URL. If clipboard access fails, the page offers a selectable link.

### Search and discovery

`seo.mjs` sets page descriptions, titles, canonical URLs, sharing metadata and homepage Organization and WebSite structured data. It includes the alternate name Houston Tigray Community. Keep the Google verification tag in place when changing the homepage head.

- [robots.txt](https://tigraycommunityhouston.org/robots.txt) points to the [sitemap](https://tigraycommunityhouston.org/sitemap.xml). The sitemap lists seven primary paths plus published news and unexpired events.
- Keep admin pages, thank-you routes, drafts and future posts out of the sitemap. The admin and thank-you routes return noindex headers. Hosted nonproduction responses through the application also set noindex.
- When adding a public page, update the metadata map, route, navigation where appropriate, and tests. A domain change also requires reviewing canonical URLs, host settings, external return URLs and Search Console verification.

## 09 · Testing and release

### Preflight from the project root

Use a local `.env` for the database suites. They create temporary tables. The admin suite and thank-you tests launch Edge. The cloud suite uses simulated Supabase Auth and Storage.

```powershell
npm.cmd run check
npm.cmd run check:cloud
node --env-file=.env check-admin.mjs
node check-thank-you.mjs
npm.cmd run build:vercel
```

| Check | What to verify |
| --- | --- |
| Syntax | `npm run check` checks listed modules only. Run `node --check` on other changed scripts. No project-wide lint script is configured. |
| Hosted simulation | Auth, restricted endpoints, images, form submissions, metadata and sitemap rules. |
| Admin browser | Publishing, preview, programs, display styles, membership actions and account behavior. |
| Zeffy browser | Both return pages, phone layouts, embedding, sharing targets and clipboard fallback. |
| Build | Expected CSS, scripts and images appear in `dist/`. Check for obsolete files after renames because the build copies assets without cleaning the directory. |

If `rich-editor.mjs` changes, run `npm.cmd run build:editor` before the checks. Review the generated `public/visual-editor.js`. The Vercel asset build does not regenerate that bundle.

### Release checklist

1. Review the changes and exclude private files. Record the previously working deployment and any database changes. Confirm the CLI is linked to `tigraycommunityofhouston`.
2. Test a protected preview using separate settings. Check navigation, images, drafts, admin sign-in, mobile layout and forms with synthetic records.
3. After release approval, run `vercel.cmd deploy --prod` from the linked root. Check that the production domain points to the new deployment.
4. Check Home, About, Events, News, Resources, Contact, membership and the sitemap. Verify that signed-out record requests return 401. Avoid creating test records in production.
5. Record the deployment identifier, checks, date and any outstanding issues. If Windows requires its trust store, use `$env:NODE_USE_SYSTEM_CA="1"` for the current PowerShell process.

## 10 · Migration, backups and recovery

### Existing production site

Use reviewed incremental database changes for an existing hosted project. Neither the local initializer nor the fresh-project migration is an upgrade procedure for the live database. Test on an isolated copy and check compatibility with the previous release before changing the schema.

### Fresh hosted environment only

1. Prepare an empty Supabase project, confirmed staff users, an unprivileged `tch_app` login and a private `community-photos` bucket for WebP. Disable public signup. Follow the project-specific checklist in `cloud/README.md`.
2. Review data scope with `npm.cmd run cloud:inventory`. Inspect configuration separately from the data. Confirm the destination project reference and the backups before writing.
3. Run the following command only for an approved copy into an empty project. It connects to both the local source and the hosted destination.

```powershell
node --env-file=.env --env-file=.env.migration cloud/migrate.mjs --apply
```

By default the copy includes site pages, drafts, schedules, posts and media. Local administrator credentials are excluded. Adding `--include-submissions` also transfers applications, directory records and messages. Use this option only for an expressly authorized transfer of that entire dataset.

The database copy uses a transaction. A rollback does not remove already uploaded Storage objects. Inspect the destination after any failure before attempting another copy.

### Recommended recovery procedure

- **Before changes.** Confirm recoverable PostgreSQL backups and a separate copy of the private photo bucket. Record the relevant deployment, database schema, Auth setup, allowed administrator IDs and environment configuration in approved secure storage.
- **Code regression.** Restore the last compatible Vercel deployment. Check both public pages and authenticated workflows. Rolling back code does not revert content edits.
- **Data loss.** Limit writes, preserve new submissions and restore into an isolated environment first. Reconcile database image IDs with Storage objects. Compare counts, dates, published pages and samples of media before cutover.
- **After recovery.** Check sign-in, draft privacy, forms, sitemap and redirects. Record missing or reconciled changes and the recovery point.

This guide does not certify a backup schedule or a successful recovery drill. Verify both with the hosting administrators.

## 11 · Troubleshooting and source map

### First checks

| Symptom | Investigation and response |
| --- | --- |
| Local members or applications fail | Verify Compose health and database target. Compare `membership_applications` with `db/schema.sql`, especially `status` and `member_since`. Apply the reviewed local initializer. Existing rows without status default to Pending. |
| Admin page loads but records fail | The shell can load before authentication. Check session expiry, allowed UUIDs, server logs and database connectivity. A 403 can indicate an origin mismatch. |
| Changes are missing | Verify environment, draft state, Houston time, page version and visibility. A scheduled event can disappear once its end time passes. |
| Image is missing | Check file size, upload response, publication status, private bucket and referenced object. An unpublished image may correctly return 404 publicly. |
| Form gives 429 or 503 | For 429, wait for the request window to reset. For 503, check service availability and database connectivity. Check for an existing record before retrying. |
| Sitemap fetch fails | Test the canonical URL for HTTP 200 and XML. Check the host allowlist, robots file, published-post query and request logs. Review the details in Search Console. |

### Where to make changes

| Files | Responsibility |
| --- | --- |
| `community-app.mjs`, `api/index.mjs`, `server.mjs` | Routes and hosted or local startup. |
| `pages.mjs`, `posts.mjs`, `views/` | Page templates, editable fields, rendering, publication and program defaults. |
| `admin.mjs`, `membership.mjs` | Administrator APIs, record validation and lifecycle. |
| `public/dashboard.js`, `public/page-editor.js` | Dashboard navigation, forms, preview and publication controls. |
| `public/style.css`, `public/admin.css` | Public and administrative appearance. |
| `seo.mjs`, `public/campaign-share.js` | Search metadata, sitemap and donation sharing. |
| `db/`, `cloud/`, `vercel.json` | Initialization, hosting adapters, migration, build and deployment configuration. |

When reporting an incident, include the environment, timestamp, path, HTTP status and reproduction steps. Redact member details, authorization headers, cookies and connection strings.
