# Local security checks

Run npm start with the local PostgreSQL container running. The setup connection applies migrations and grants access to a separate local login. The server closes the setup connection before listening. The setup URL remains sensitive. Keep .env and .local-security private. Anyone controlling the local machine or the setup credentials can bypass these safeguards.

Owners can open Security activity from the dashboard navigation. The categorized tables show 20 completed requests per page with search, result and date filters. Both dates are inclusive in the browser's time zone and carry across security tabs. The audit records member additions, edits and deletions, staff account changes, sign-ins and denied access. Successful hosted authentication is counted once after MFA. Failed logins show as unverified. The log excludes raw request bodies and session tokens. Member changes include names, record IDs and the before and after values of changed profile fields. The application writes these values in the same transaction as the change. Owners can open a row to view details. Deletion retains previous values in the audit history, including contact information. Historical entries without snapshots cannot be reconstructed. The runtime login cannot directly update or delete log rows. A restricted database function deletes only rows older than 15 days (360 hours), including attempts and member change details. The local server calls it before accepting requests and hourly while running. The dashboard and detail endpoint hide expired rows immediately. New local backups exclude audit rows. Existing backup files follow their original rotation schedule.

Routine views, sign-outs, content edits and rate-limit responses are excluded. There is no bulk download button or export API. Require fresh authentication and a separate permission before adding one. Directory request rate limiting is disabled. Sign-in and password confirmation limits remain active. Owners see recent failures during session checks every 30 seconds. No alerts leave the machine.

Sessions expire after 15 minutes idle or eight hours total. Staff and member deletion requires signing in within five minutes and confirming the current password. Local login uses a password. Production authentication runs separately.

## Verification

- npm run check and npm run check:security check syntax and cryptographic helpers.
- npm run check:runtime creates and removes a disposable local database and login.
- npm run check:admin runs the browser flow with temporary tables and synthetic records.

## Before any hosted rollout

- Verify MFA and recovery access for Supabase, Vercel and GitHub owners in their respective account consoles.
- Inventory external integrations before disabling the Data API. The app uses PostgreSQL directly plus Supabase Auth and Storage. Check integrations outside this repository separately.
- Review live table, view, function and role grants. Test changes in staging with the hosted login and MFA flow, including separate audit permissions and shared rate limits across instances.
- Set retention and review procedures for activity records. Confirm backup recovery and approve any external notification recipients.
