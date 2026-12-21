# Supabase Setup

These files prepare the Shaadi Nyota Supabase backend used by the MVP app.

The current Supabase project is already being used for development and testing. You do not need to create a fresh Supabase project right now.

The setup order below is for future reproducibility and production-readiness testing. Before production launch, run through it on a fresh Supabase project to confirm the documented setup works end to end.

## Setup Order

1. Run `supabase/schema.sql`
2. Run `supabase/rls_policies.sql`
3. Run `supabase/seed.sql`
4. For an existing project, run `supabase/security_hardening_phase_1.sql`
5. Run `supabase/data_integrity_phase_2.sql`
6. Apply the feature migrations required by the deployed frontend
7. Run `supabase/guest_autosave_and_save_reliability.sql` after those migrations because its dashboard RPC references the current wedding-settings and event columns
8. Run `supabase/add_normal_invitation_invitee_display_modes.sql` to persist the All-versus-number choice for personalized invitations
9. Create the `wedding-assets` Storage bucket and run `supabase/storage_policies.sql`
10. Run `supabase/production_security_hotfix.sql` on an existing production project.
11. Run `supabase/verify_production_security_hotfix.sql` and confirm every check passes.
12. Run `supabase/add_admin_delete_wedding.sql` to enable the Admin Panel permanent-delete action.
13. Add local env vars
14. Configure Auth settings, including Confirm Email behavior
15. Apply `supabase/fix_onboarding_plan_and_rsvp_retries.sql` after the feature migrations and before deploying the corresponding frontend. It protects wedding creation, plan access, previously published addresses, and repeated group RSVP submissions. The unique owner index must be applied to a database without duplicate owners; the migration does not delete or merge existing weddings.
16. For the restricted production Paddle checkout, apply `supabase/add_paddle_live_payments.sql` after the onboarding migration. The migration creates a private receipt ledger and a dedicated database role with no direct wedding-write permission. Set a secure password and enable login for `shaadi_paddle_live` using the database's password management workflow. The role's payment functions record provider confirmation and change the wedding entitlement in a single transaction.

### Paddle production test accounts

Configure the Production values in `.env.example` through Vercel. Both the frontend and server enable flags must be true, and the comma-separated `PADDLE_LIVE_TEST_WEDDING_IDS` list must contain only the designated test weddings. The server requires an exact authorized wedding match regardless of the frontend flag. The three prices must be active one-time INR prices with tax included (₹1,000 Basic, ₹5,000 Pro, ₹4,000 Basic-to-Pro upgrade).

Use `https://www.shaadinyota.com/checkout` as Paddle's default payment link and `https://www.shaadinyota.com/api/paddle-webhook` as the live notification URL. Subscribe to transaction.created, transaction.paid, transaction.completed, transaction.canceled, transaction.payment_failed, adjustment.created, and adjustment.updated. Use the signing secret from that live destination.

`PADDLE_LIVE_TEST_ZERO_COST=true` applies a private, transaction-specific 100% test discount. Set it to false only when a real INR payment is intentionally being tested. Disabling checkout prevents new requests while the signed webhook remains able to reconcile already-created payments. Refunds and disputes are recorded for administrator review. Keep sandbox and live receipts separate.

For the launch discount, apply `supabase/add_paddle_live_launch_discount.sql` after the original Paddle migration. Configure `PADDLE_LIVE_PROMO_CODE` and `PADDLE_LIVE_PROMO_DISCOUNT_ID` together. For real-charge Pro pilots set `PADDLE_LIVE_PROMO_TEST_WEDDING_IDS` to comma-separated wedding UUIDs. The legacy single-wedding `PADDLE_LIVE_PROMO_TEST_WEDDING_ID` is also supported. Each designated wedding can enter an optional code and uses paid checkout while other authorised test weddings retain their existing zero-cost configuration. The configured catalog discount must reduce the full Pro price from INR 5,000 to INR 3,000; it is restricted to new Pro purchases and 20 reservations or completed redemptions. Canceled or rejected transactions release their reservation. The code is entered in the wedding dashboard, where the server attaches the configured Paddle discount to the transaction. Historical receipts retain their original amount and discount association.

## 1. Create A Supabase Project

1. Go to the Supabase dashboard.
2. Create a new project.
3. Wait for the project database to finish provisioning.

## 2. Run The Schema

Open the Supabase SQL editor, paste the full contents of `supabase/schema.sql`, and run it.

The schema creates:

- `profiles`
- `weddings`
- `wedding_settings`
- `events`
- `guests`
- `guest_event_invites`
- `rsvp_responses`
- `themes`
- `reveal_variations`
- `music_options`

It also adds primary keys, foreign keys, check constraints, indexes, comments, and the `updated_at` trigger helper.

## 3. Run RLS Policies

Open a new SQL editor tab, paste the full contents of `supabase/rls_policies.sql`, and run it.

If a published public or personalized invite link does not load while logged out
or in incognito, run `supabase/public_invite_access_fix.sql`. It reapplies the
public published-read policies and explicit `anon`/`authenticated` grants needed
by the public invite routes.

This enables row level security and creates policies for:

- users reading/updating their own profile
- admins reading all profiles
- couples creating, reading, and updating their own weddings
- admins reading/updating all weddings
- couples managing their own settings, events, guests, and guest-event invites
- admins managing all events, guests, and guest-event invites
- couples reading RSVP responses for their own weddings
- admins reading all RSVP responses
- public invite routes reading published wedding data
- public personalized invites submitting RSVP responses for valid published guest-event combinations

## 4. Run The Seed

Open another SQL editor tab, paste the full contents of `supabase/seed.sql`, and run it.

The seed adds minimal setup data:

- Theme: `palace-door-opening`
- Reveal variation: default Ganesha reveal
- Music option: `Din Shagna Da`

It does not seed full weddings, guests, or RSVP responses.

## 5. Configure Storage For Wedding Assets

Dashboard image uploads use the reusable wedding-scoped media library in the Supabase Storage bucket `wedding-assets`.

Create the bucket in Supabase Storage:

- Bucket ID: `wedding-assets`
- Public bucket: enabled

Then run `supabase/storage_policies.sql`.

Optional SQL for creating or repairing the bucket:

```sql
insert into storage.buckets (id, name, public)
values ('wedding-assets', 'wedding-assets', true)
on conflict (id) do update set public = true;
```

If the bucket is missing, the dashboard shows: "Image upload is not configured yet. Please create the wedding-assets Supabase Storage bucket and run the storage policies."

## 6. Add Local Env Vars

Copy `.env.example` to `.env` and fill in:

```bash
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Use the project URL and anon public key from Supabase project settings.

Do not commit `.env`. It is ignored by git.

## 7. Auth Notes

- Confirm Email can be disabled for local MVP testing.
- Signup passes `full_name` through Supabase Auth user metadata.
- The frontend does not insert into `public.profiles` during signup.
- The `public.handle_new_user()` database trigger should create the `profiles` row after a new auth user signs up.
- `supabase/security_hardening_phase_1.sql` creates or replaces this trigger and
  backfills missing profile rows from `auth.users`.
- New profiles should default to `role = 'couple'`.
- To test admin access locally, manually update the test user's `profiles.role` to `admin` in Supabase.

## 8. Runtime Notes

- Active purchasable plans are `basic` (Basic, ₹1,000) and `rsvp` (Pro, ₹5,000).
- A legacy package value remains in the schema only for existing records and is not shown as an active purchasable plan.
- Public invites require both `weddings.status = 'published'` and
  `weddings.payment_status = 'paid'`.
- Run `supabase/add_public_wedding_route_status.sql` on existing projects so
  public routes can distinguish a reserved/private wedding slug from an invalid
  URL without exposing wedding or payment data. Until the RPC is installed, the
  frontend safely falls back to the existing invite loader and shows a generic
  unavailable message when the route cannot be resolved.
- Personalized invite lookup uses `public.get_public_invite_by_code(slug, code)`.
  Anonymous users cannot directly select guests, guest-event assignments, or
  RSVP responses.
- Public RSVP submission uses `public.submit_guest_rsvp(slug, code, responses,
  meal_preference)`, which validates plan access and every submitted event
  against that guest.
- Couple payment verification requests use
  `public.request_payment_verification(wedding_id)`. A database trigger blocks
  couples from directly changing package, payment, publication, or ownership
  fields while preserving admin controls.
- Manual payment verification requests use `weddings.payment_status = 'manual_pending'`. The dashboard labels this as "Verification Requested". If an older database still only allows `unpaid` and `paid`, run `supabase/add_manual_payment_status.sql`.
- Basic dashboards show Guests and RSVP Dashboard as locked upgrade panels. Admin editing remains unrestricted.
- Dashboard section save buttons say "Save All Changes" because every save button persists the full builder payload: wedding shell, settings, events, guests, and guest-event assignments.
- "Discard Unsaved Changes" clears the local draft and reloads the last saved Supabase version. It does not delete saved wedding data.
- Event reordering uses existing `events.sort_order`; the dashboard updates local order immediately and persists the order on Save All Changes.
- Guest invite, preview, CSV export, and WhatsApp guest actions continue to build links from `window.location.origin`, so local URLs use localhost and production/custom domains use the current deployed origin.
- Guest WhatsApp actions open `wa.me` links only. They do not send messages automatically.
- RSVP analytics now use each guest/family `invited_count` as the primary people count. Family/group counts remain visible as secondary metrics.
- Dashboard/admin builder saves depend on the latest `wedding_settings` columns. If saving settings fails with a missing-column or schema-cache error, run `supabase/add_builder_settings_columns.sql`.
- Dashboard/admin event saves need current event columns plus authenticated insert/update/delete privileges. If saving Events fails with an RLS or permission error, run `supabase/fix_admin_events.sql`.
- To repair all dashboard/admin section editing permissions and current builder columns in one pass, run `supabase/fix_dashboard_admin_permissions.sql`.
- Draft weddings are visible in the couple dashboard and admin panel but not on public invite routes.
- Suspended weddings show an unavailable message on public invite routes.
- Admin pages rely on `public.is_admin()` in RLS policies.
- The app still keeps local development fallback support for legacy sample routes when Supabase is unavailable.

## Production Security Hardening Phase 1

For an existing Supabase project, run:

1. `supabase/security_hardening_phase_1.sql`
2. `supabase/data_integrity_phase_2.sql`
3. Refresh the PostgREST schema cache if Supabase does not detect the RPCs.
4. Deploy the frontend that calls the new RPCs.
5. Run the anonymous, couple, and admin checks listed below.

The migration removes anonymous direct access to `guests`,
`guest_event_invites`, and `rsvp_responses`. Do not rerun an older public-access
script that restores those policies. The current `public_invite_access_fix.sql`
is safe after Phase 1 and preserves RPC-only personalized invite access.

Manual checks:

- An anonymous request to `guests`, `guest_event_invites`, or `rsvp_responses`
  returns no rows/access denied.
- A valid paid and published invite code loads only its matching guest/events.
- An invalid code, unpaid wedding, draft wedding, and suspended wedding do not
  return personalized invite data.
- A couple cannot directly update `package_type`, `payment_status`, `status`,
  `published_at`, `owner_id`, or `created_by`.
- Admin payment, package, publish, suspend, guest, and RSVP controls still work.

## Production Security Hotfix

For the currently linked production project, apply this only after the latest
Phase 1, Phase 2, feature, and wedding-media migrations:

1. Open the Supabase SQL Editor.
2. Run the complete contents of `supabase/production_security_hotfix.sql`.
3. Run `supabase/verify_production_security_hotfix.sql` in a new query.
4. Confirm every row in the first result set is `PASS`.
5. Confirm both detail result sets return zero rows.

The hotfix is idempotent. It:

- prevents authenticated couples from changing `profiles.role`;
- removes browser-role `TRUNCATE`, `REFERENCES`, and `TRIGGER` grants;
- removes stale direct public guest, invite, and RSVP policies;
- keeps personalized invite lookup and RSVP submission behind invite-code
  validated SECURITY DEFINER RPCs;
- consolidates duplicate event/guest/invite ownership policies;
- limits catalog tables to read-only active rows; and
- prevents anonymous Storage metadata listing while preserving exact public
  image URLs from the public `wedding-assets` bucket.

After applying it, test a couple login/save, admin editing, a paid public invite,
a personalized guest invite, RSVP submission, and media upload/removal. If
PostgREST temporarily reports a missing function after the migration, wait for
the included schema reload notification or reload the schema cache from the
Supabase dashboard.

## Data Integrity Hardening Phase 2

Run `supabase/data_integrity_phase_2.sql` after Phase 1. It adds
transactional RPCs for destructive dashboard operations:

- `save_wedding_relational_data(wedding_id, events, guests, mode)` saves event
  rows, guest rows, guest-event assignments, and intentional deletions in one
  transaction.
- `save_wedding_guests_transactional(wedding_id, guests, mode)` powers CSV
  append/replace imports without deleting current guests before validation.
- `replace_guest_event_invites_transactional(wedding_id, guest_id, event_ids, event_counts)`
  validates event ownership before replacing one guest's assignments and stores
  per-event invited counts.
- `delete_wedding_event_transactional(wedding_id, event_id)` validates ownership
  and reports how many guest assignments/RSVP responses will be removed by FK
  cascade.
- `delete_wedding_guests_transactional(wedding_id, guest_ids)` deletes selected
  guests atomically after validating every ID.

These RPCs require the current authenticated user to own the wedding or be an
admin. Existing foreign-key cascades still intentionally remove event/guest
assignments and RSVP rows when the corresponding event or guest is deleted.

For existing projects that already ran an older Phase 2 script, run
`supabase/add_event_invited_counts.sql`. It adds `events.event_show_invited_count`,
`guest_event_invites.invited_count`, initializes old guest-event assignments from
`guests.invited_count`, refreshes `get_public_invite_by_code`, and recreates the
transactional guest/event save RPCs.

Manual checks:

- Full dashboard save with event edits and guest invite edits either fully
  succeeds or leaves prior guests/invites intact.
- CSV replace with an invalid event column or duplicate invite code leaves the
  existing guest list unchanged.
- CSV append with a duplicate invite code shows an error and makes no partial
  inserts.
- Guest event checkbox changes do not clear old assignments when validation
  fails.
- Deleting an event shows the guest/RSVP impact warning and cascades only after
  confirmation.
- Bulk guest delete validates all selected guests before deleting any of them.
## Guest Capacity And Pagination

Run `supabase/add_guest_limits_and_pagination.sql` after the Phase 2 data-integrity
SQL and the latest event-field migrations. It adds:

- A default limit of 2,000 guest/family entries per wedding.
- A default limit of 10,000 people, calculated from guest `Family Size` values.
- A maximum Family Size of 20 per guest entry.
- Admin-only per-wedding overrides up to 10,000 guest entries and 100,000 people.
- Database validation for direct guest writes, CSV append/replace, and full dashboard saves.
- `save_wedding_relational_data_limited`, which validates the final guest payload
  before calling the existing Phase 2 transaction.

The Guests tab keeps the complete guest list in memory for transactional-save
compatibility, but renders 50 rows by default with 25/50/100 row options. This
reduces table rendering cost without risking deletion of unloaded guest records.
Server-side pagination should be added only after guest persistence is separated
from the dashboard's global replace save.

Manual checks:

- Add Guest becomes unavailable at either capacity limit.
- CSV append and replace reject payloads above the configured limits without
  changing existing guests.
- Couples cannot raise limits from the dashboard or direct API calls.
- Admin Manage controls can raise limits for an individual wedding.
- Pagination, search, cross-page selection, and bulk delete remain consistent.
## Opening Reveal Skip Image Migration

Opening Reveal can skip the post-video reveal image with `wedding_settings.hero_skip_reveal_image`. For existing projects, run `supabase/add_skip_reveal_image.sql` before expecting this setting to persist.
## WhatsApp Messages And Invitation Link Preview

For an existing Supabase project, run
`supabase/add_whatsapp_message_and_preview_settings.sql` once. It adds the
saved invite template, reminder template, link-preview title, description, and
image fields to `wedding_settings`, then refreshes the PostgREST schema cache.

The Dashboard WhatsApp editor supports variables, emoji, and line breaks for
both invitation and reminder templates. The invitation link preview can use a
visual preset or a JPG, PNG, or WebP upload of up to 5 MB. Uploaded preview
images use the existing public `wedding-assets` bucket and the path convention
`weddings/{weddingId}/whatsapp-preview/{timestamp}-{filename}`.

Personalized invite routes are served through `api/invite-preview.js` on
Vercel so WhatsApp receives server-rendered Open Graph metadata before the
React app loads. Ensure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are
available to the Vercel function. Normal public wedding routes and dashboard
previews keep their existing routing behavior.

## Wedding Media Library

Run `supabase/add_wedding_media_library.sql` once for an existing Supabase project. The migration creates the `wedding_media` metadata table, configures the public `wedding-assets` bucket, applies owner/admin RLS and Storage policies, and enforces the limits in the database.

Current upload rules:

- 15 uploaded images per wedding.
- 50 MB total optimized media per wedding.
- 5 MB maximum source file.
- JPG, PNG, and WebP inputs only.
- Browser-generated WebP master and thumbnail files.
- Storage path: `weddings/{weddingId}/media/{mediaId}/image.webp` and `thumbnail.webp`.
- One uploaded image can be reused across Opening Reveal, Our Story, Events, RSVP, Closing Gallery, and WhatsApp preview.
- Removing an in-use image clears every matching section reference and deletes the file only after the wedding save succeeds.

The database migration is authoritative for quotas and ownership. The browser checks provide faster feedback, but cannot bypass the trigger or RLS rules. Existing preset paths and older Storage URLs remain valid.
## Password Recovery

Password recovery uses Supabase Auth and does not require a database migration.
Before testing production recovery emails, configure Supabase Dashboard > Authentication > URL Configuration:

- Site URL: `https://www.shaadinyota.com`
- Additional Redirect URL: `https://www.shaadinyota.com/reset-password`
- Local Redirect URL: `http://localhost:5173/reset-password`

The login page links to `/forgot-password`. Supabase sends the recovery email back to `/reset-password`, where the recovery session is validated before a new password can be submitted. Configure custom SMTP before launch for reliable branded email delivery.

## Guest Phone Validation

- Run `supabase/add_guest_phone_validation.sql` once on an existing Supabase project.
- Guest CSV import and manual guest editing share the same international phone validator.
- The plus sign is optional. Spaces, hyphens, brackets, and spreadsheet-safe apostrophes are removed automatically.
- Ten-digit Indian mobile numbers default to `+91`; non-Indian numbers must include their country calling code.
- Valid numbers are stored in canonical E.164 format, while shared family phone numbers produce warnings rather than blocking import.
- The database trigger validates and normalizes every new guest phone write. Existing rows are not bulk-modified by the migration.

## Guest Draft And Reliable Dashboard Saves

Run `supabase/guest_autosave_and_save_reliability.sql` once on the existing project after the current Phase 2, guest-phone, wedding-settings, and event-field migrations. The migration:

- Adds `guests.phone_input` so incomplete or invalid phone input can be retained as a draft while `guests.phone` remains canonical E.164 only when valid.
- Adds `guests.client_ref` so retries for a newly added guest are idempotent.
- Adds `save_wedding_guest_draft`, which saves one guest and that guest's event assignments atomically without replacing unrelated guests.
- Adds `save_wedding_dashboard_transactional`, which saves the wedding shell, wedding settings, and existing event edits in one transaction.
- Validates wedding ownership/admin access, event ownership, capacity limits, unique invite codes, and optimistic `updated_at` values.

Guest text edits remain local while typing and save when the check icon or Enter confirms the field. Family Size and invited-event changes save immediately. Adding a guest performs one initial draft write for a stable UUID, and **Save All Changes** remains a fallback for dirty guest rows plus website edits. Incomplete rows can remain saved drafts, but WhatsApp invitation actions stay disabled until the guest has a valid phone, name, persisted ID, Family Size, at least one event, and no unsaved row edits. Existing CSV replace imports remain validate-first and transactional.

## Normal Invitation Invitee Display Modes

Run `supabase/add_normal_invitation_invitee_display_modes.sql` after the guest autosave migration. It stores an explicit **All family members** or **Specific number** override for each guest-event assignment and returns that choice through personalized invitation links. Without an override, matching groups of one or two display the number, matching groups of three or more display **All**, and event counts below Family Size display the number. CSV `All` values preserve the All mode, while numeric CSV values preserve the numeric mode even when the number equals Family Size.
## Open Invitations

Run `supabase/add_open_invitations.sql` once after
`supabase/guest_autosave_and_save_reliability.sql`. The migration creates the
Open Invitation tables, adds `guests.open_invitation_id`, and installs
owner/admin management RPCs plus public lookup and submission RPCs.

Existing projects that already ran `add_open_invitations.sql` must also run
`supabase/add_open_invitation_rsvp_preferences.sql` once.
Projects that used the earlier optional total-capacity setting must run
`supabase/remove_open_invitation_total_capacity.sql` to clear stored caps and
install the current RPC behavior. To add the per-link invitee-count visibility
setting to an existing Open Invitations install, run
`supabase/add_open_invitation_invitee_count_visibility.sql`. Then run
`supabase/upsert_open_invitation_rsvp.sql` so a respondent can safely update a
response created by the same Open Invitation from another device.

Open Invitations are available to Pro weddings (the internal `rsvp` package;
legacy `whatsapp` records remain compatible). A couple can choose the events,
maximum party size, optional expiry, and a per-link meal preference question for
one reusable `/{slug}/open/{code}` link. Each link can show an invitee-count
selector or hide it and register exactly one person per response. There is intentionally no link-wide
registration cap. Pausing or
regenerating the link invalidates future access. Deleting the link keeps guests and
RSVP responses already created from it.

Public submissions are one transaction: validate the published paid wedding,
link, selected events, party size, and all RSVP answers; then create or update the
guest, event assignments, and RSVP rows together. A phone number is required and
validated when any event answer is Yes or Maybe; an all-No response requires only
the guest name, but a voluntarily supplied phone is still validated and can match a
later cross-device update. A normalized phone may update only a guest created by
the same Open Invitation. A phone linked to an individual invitation or another
Open Invitation is rejected without modifying that guest. Existing private invite
codes are preserved and are never returned by the cross-device update response.

Browser roles cannot directly read or write the Open Invitation tables. A newly
created guest receives a normal personalized invite code and appears under
**Invitations > Individual Invitations**. Reusable links are managed under
**Invitations > Open Invitations**.

If an existing project reports that `gen_random_bytes(integer)` does not exist,
run `supabase/fix_open_invitation_code_generation.sql`. Supabase installs
`pgcrypto` under the `extensions` schema; the hotfix qualifies that schema in
the link default and code-generating RPCs, then reloads the API schema cache.
