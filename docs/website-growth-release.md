# Shaadi Nyota website growth release

## Release A · Discovery, demo and acquisition tracking

The production audit found that both crawler endpoints returned the HTML app shell and the homepage had no initial body content. Chrome and HTTP requests with Googlebot, Bingbot, OAI-SearchBot and Claude-SearchBot identifiers got the same response type. The existing market quote, wedding setup presets, authenticated onboarding and Paddle ledger are reused.

- Render the public homepage in the built HTML. Serve plain-text production robots rules and a generated XML sitemap. Preserve private app and invite boundaries with response headers and keep private routes out of the sitemap.
- Use fictional Sharma and Mehta families in all three catalogue demos. Entry pages retain three opening styles, allow skipping and comparing families, and carry the selected theme and optional plan into wedding setup.
- Record consented public activity and protected first-party buyer milestones. Preserve the first source and latest non-direct evidence. GA4 receives an allowlisted public subset only.
- Deploy using the normal review process after applying [the attribution migration](../supabase/add_growth_attribution.sql). Use a database owner connection for the migration and set the generated role password using `\password shaadi_growth_ingest` from a connected psql session. Store it as a sensitive server variable. Use the existing database project.

## Release B · Planning guides and acquisition reports

- Publish [the guide on inviting families to different functions](https://www.shaadinyota.com/guides/invite-different-families-to-wedding-events) and [the guide on counting RSVPs by event](https://www.shaadinyota.com/guides/track-wedding-rsvp-by-event) with the release. Verify both URLs after deployment. Add guide URLs to the generated sitemap, with canonical and breadcrumb markup.
- Run [the reporting migration](../supabase/add_growth_reports.sql) after Release A’s migration and the existing Paddle migrations. Take a standard Supabase backup before production database changes.
- In the admin dashboard choose **Acquisition reports** or open `/admin/acquisition`. Choose the date range in IST, view the weekly breakdown and download **Daily CSV** and **Sources CSV**. Import into the existing private tracker under Daily A:H and Sources A:H. Preserve Daily I:J. The exports use original currencies, and a session appears in one source bucket even when multiple currencies are reported.
- Revenue comes from verified live Paddle records. Count the first paid purchase per wedding, record upgrades as receipts, subtract approved refunds, report fully refunded weddings separately and show receipts before fees. Sandbox, zero-cost, and configured internal test transactions are excluded. Manually verified payments with no Paddle receipt are outside the reported revenue total. The optional discovery answer is reported separately and does not add another sale.
- A synthetic example is one measured Instagram `palace_story` visit, one paid USD wedding and a self-reported ChatGPT answer. The export has one sale under Instagram and the discovery table has one ChatGPT response. An upgrade adds USD receipts with no second sale.

## Vercel Production settings

| Variable | Value or source |
| --- | --- |
| `VITE_GROWTH_PRODUCTION` | `true` to enable consent UI and first-party tracking. |
| `VITE_GA4_MEASUREMENT_ID` | `G-9HDEC69BWC` from the existing stream. |
| `VITE_GA4_MANUAL_EVENTS_READY` | `true` only after the stream check below. Deploy again after changing build-time flags. |
| `GROWTH_DATABASE_PASSWORD` | Password of the restricted database role, set after the Release A migration. |
| `GROWTH_RATE_SECRET` | New random secret of at least 32 characters, stored as sensitive. |
| `GROWTH_DB_POOLER_HOST` and `GROWTH_DB_CA_PEM` | Supply only if the existing live Paddle or WhatsApp pooler host and CA variables cannot be reused. Use the current Supabase project’s pooler and certificate. |
| `GROWTH_EXCLUDED_WEDDING_IDS` | Optional comma-separated UUIDs for historical test weddings outside the current Paddle test configuration. Use the admin record IDs. |

The existing Supabase URL and anonymous key and the current Paddle configuration are reused. In Supabase **Authentication → URL Configuration**, verify that the current redirects cover `https://www.shaadinyota.com/create-wedding` and add the exact URL if it is missing. Keep the existing recovery redirect. No GA API key, new Google property, new analytics vendor or Sheet credential is needed.

## Owner verification after approval

1. In the existing Google Analytics account open **Admin → Data streams → the Web stream for G-9HDEC69BWC**. Turn off **Enhanced measurement** for this manually measured stream. This also disables automatic history pageviews, outbound clicks, form interactions and site search. Confirm Google Signals and ad features remain off for this integration. Set the Vercel readiness flag only after these checks.
2. On the approved deployment open a clean browser profile, decline optional analytics and verify no Google tag or acquisition requests. On a separate clean session allow analytics, then open the homepage, a guide and a catalogue demo. Confirm one manual pageview per navigation, canonical URLs with no query strings, sanitized referrers, the correct stream ID and no private-route requests. Withdraw from **Analytics preferences** and confirm subsequent requests stop. Use GA4 **Reports → Realtime** and **Admin → DebugView** with Tag Assistant, if authorized. The first-party report is the source for verified revenue.
3. In [the existing Search Console domain property](https://search.google.com/search-console?resource_id=sc-domain%3Ashaadinyota.com), confirm verified ownership in **Settings → Ownership verification**. After confirming [the live sitemap](https://www.shaadinyota.com/sitemap.xml) is valid XML, open **Sitemaps → Add a new sitemap** and submit the full URL if the domain property asks for it. In **URL Inspection**, inspect the homepage and both guides. Record live fetch, submission and indexed state individually. Existing verification records should stay in place.
4. Use a fixture or designated internal wedding for fresh mobile referral, signup email, draft and checkout checks. From the live homepage check the approved market quote before signup and again in onboarding, the dashboard and checkout. India is ₹1,000 Basic / ₹5,000 Pro; all other markets are US$19 Basic / US$99 Pro. Older weddings retain their existing checkout currency. Do not charge real customers for release verification.
5. Check both CSVs against the report before importing to the existing private tracker. Keep workbook access limited to authorized users. Verify crawler rules, sitemap, canonical URLs and guest noindex on the live host and verify preview crawl prevention separately.

## Rollback and retention

Redeploy the previous application release to roll back UI or routing. Set the two enable flags to false and rebuild to stop the new tracking. Keep the separate growth schema intact during rollback to preserve collected data. The migration does not change verified payments or guest records. Use a database-owner connection to run `select shaadi_growth.prune_events();` periodically if reporting retention is enabled. It deletes event and journey details after 180 days and rate data after two days, leaving wedding attribution snapshots and payment records available. Review any data deletion against the backup and retention requirements.

## Verification status

- Before rollout, live HTTP confirmed the missing crawler documents and empty homepage body. The production quote endpoint returned the approved USD pricing for this connection.
- Local release build, lint and markup checks passed. All 52 tests passed across the general run and separate runs for the 15 database-dependent cases. These included payment verification, invitation privacy, onboarding, typography and WhatsApp regression fixtures. The disposable PostgreSQL test verified that the two migrations can be reapplied, and exercised source attribution, refunds, original currencies and admin/owner permissions. The existing Paddle disposable integration checked trusted callbacks, duplicate prevention, upgrades and refunds without a real charge.
- In Chrome, verified the prerendered desktop homepage, 390 px Classic Envelope family switch and corresponding event list, 360 px Palace Door Pro and theme handoff, the normal Scroll reveal, and the 360 px RSVP guide. The built Vite preview exposes the regional quote retry because Vercel functions are absent. Chrome also showed both correct market price pairs through the development fixture and a retry with no price shown for an invalid quote. Automated Paddle tests cover the market rules and upgrade checkout.
- Browser analytics were exercised with a simulated browser environment and no calls to Google. Still required after production approval are deployment-route and response-header verification, actual GA4 Realtime and DebugView, Search Console submission and indexing, authenticated email confirmation through a saved draft, live report access with an existing admin, and a safe real guest-link smoke test. No release migration, customer payment, Google account setting or production change was made for this work.
