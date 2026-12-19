# Tigray Community of Houston

See the [technical guide](docs/Technical-Guide.md) for architecture, administration, testing, deployment and recovery.

For hosted previews, data migration and launch checks, see [Vercel and Supabase setup](cloud/README.md). The instructions below are for local development only.

This local website introduces the community, highlights community programs and events, and accepts contact and volunteer inquiries. The contact form stores submissions directly in PostgreSQL.

## Run locally

Use Node.js 22 or newer. The project includes a standalone PostgreSQL 17 setup for Docker Desktop.

```powershell
npm.cmd ci
Copy-Item .env.example .env
```

Choose a password in `.env` and use it in both `TIGRAY_DB_PASSWORD` and `DATABASE_URL`. URL-encode any special characters in the URL. Start PostgreSQL, initialize the schema, and start the website.

```powershell
docker compose up -d --wait
npm.cmd run db:init
npm.cmd start
```

Open [the local site](http://127.0.0.1:3004). The homepage also works before the database is configured.

## Manage community content

Open [the dashboard](http://127.0.0.1:3004/admin) on this computer and create the first administrator. Anyone with local access can claim the first account until setup is complete. Keep this local server off public tunnels and reverse proxies. Sessions expire after eight hours or a server restart.

Choose Events or News and create an entry. Save defaults to a private draft. Select Publish now or Schedule before saving to make an entry public. Times use Houston local time. If an event has no end time, it leaves the upcoming list at its start. Images are stored in PostgreSQL. Include the database in backups.

All administrators can access membership applications and contact messages, add or remove other administrators and publish or delete entries. There is no email password recovery. Keep your login in a password manager.

Run `node --env-file=.env check-admin.mjs` with Microsoft Edge installed to test using temporary tables.

### Editing Home and About

In [Home](http://127.0.0.1:3004/admin/pages/home), expand **Homepage slideshow** to upload photos, describe them, reorder them or remove them. Choose **Publish now** and **Save page** to update the public slideshow. Two or more photos rotate every 30 seconds. Visitors can pause or resume rotation. Reduced-motion preferences start the slideshow paused. With one photo the banner is static, and with none it is text only.

Open [Pages](http://127.0.0.1:3004/admin/pages) and choose Home or About. Expand a section to edit it. Use **Add section** for additional headings, formatted paragraphs, lists and links. Choose the preceding section under **Show after**. Move up and down changes the order within that position.

Save draft keeps the public version unchanged. Publish now replaces the entire selected page's editable content. Schedule uses Houston time. Each page has one shared draft, so saving another draft replaces any pending schedule. Discard draft restores the live copy in the editor. Running `npm.cmd run db:init` adds missing pages without replacing edits. News and Events listings still come from their own dashboard tabs.

Select text in a description or custom section to format it. Custom sections also support lists and one JPEG, PNG or WebP image up to 5 MB. Describe each image for screen readers. Uploads are stored privately in PostgreSQL before saving. Only images referenced by the published version are public. Removing an image from a page does not erase the stored file.

**Show preview** displays unsaved edits in a separate pane. Links and scripts are disabled in previews. Use **View live page** to check the published site. Run `npm.cmd run build:editor` after changing `rich-editor.mjs` to update the local browser bundle.

To use an existing standalone PostgreSQL server, create a dedicated database, grant the application role permission to create tables there, and set `DATABASE_URL` to that database. Run the schema and website commands above.

## Community content

Edit `public/index.html` to update program descriptions and publish confirmed event dates. To review form submissions locally, query the `contact_messages` table in PostgreSQL.

Membership applications are submitted at `/become-a-member/` and stored in the `membership_applications` table. Run `npm.cmd run db:init` after updating an existing installation to create the membership table.
