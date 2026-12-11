# Production WhatsApp pilot

The pilot uses the approved English invitation from the Shaadi Nyota sender. One Supabase admin can send it to one opted-in test recipient. It waits for an inbound message from that number to confirm that Meta can reach the production webhook.

## Supabase

Use the existing project. Apply [the pilot migration](../supabase/add_whatsapp_pilot.sql) in SQL Editor. It creates a private schema and a dedicated login role with login disabled. Connect as the database owner using the verified TLS pooler connection. Use psql's interactive password command to set a strong, unique password, then enable login.

```sql
\password shaadi_whatsapp_pilot
ALTER ROLE shaadi_whatsapp_pilot LOGIN;
```

Use the transaction pooler hostname and its verified certificate chain. The application uses port 6543 and the username format `shaadi_whatsapp_pilot.<PROJECT_REF>`.

## Vercel

Add these to **Production** in the Shaadi Nyota project before deploying this branch. Keep the values marked Secret in Vercel and do not paste them into chat or Git.

| Variable | Value |
| --- | --- |
| `WHATSAPP_PILOT_ENABLED` | `true` when ready to run the pilot. |
| `WHATSAPP_ACCESS_TOKEN` | The long-lived Meta token already saved. It needs WhatsApp messaging and management access for the production account. |
| `WHATSAPP_APP_SECRET` | The App Secret of the Shaadi Nyota Meta app. Secret. |
| `WHATSAPP_VERIFY_TOKEN` | A new random token. Enter the same value in the production callback configuration. Secret. |
| `WHATSAPP_PILOT_OPERATOR_ID` | The Supabase Auth user UUID of the admin running the pilot. |
| `WHATSAPP_PILOT_RECIPIENT` | The single opted-in test phone in international format, including `+`. Secret. |
| `WHATSAPP_PILOT_GUEST_NAME` | The name to display in the invitation greeting. Secret. |
| `WHATSAPP_PILOT_COUPLE_NAMES` | The couple’s names to display in the message signature. |
| `WHATSAPP_PILOT_INVITE_PATH` | The path of a published test guest invitation, in the form `/<wedding-slug>/invite/<guest-code>`. Secret. |
| `WHATSAPP_PILOT_DB_POOLER_HOST` | Transaction pooler hostname from Supabase Connect. |
| `WHATSAPP_PILOT_DB_PASSWORD` | Password for the restricted pilot role. Secret. |
| `WHATSAPP_PILOT_DB_CA_PEM` | Verified certificate chain in PEM format if the default CA store does not verify the pooler. |

The existing Supabase URL and anon key stay in the current Production settings. Keep the production and preview secrets scoped to their respective environments.

## Meta and live test

1. After deploying, subscribe the Shaadi Nyota app for `messages` on the production Messaging Account `4530886293895206`. Set its [account-specific webhook override](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override) to `https://www.shaadinyota.com/api/whatsapp-webhook` and verify it using `WHATSAPP_VERIFY_TOKEN`. Keep the app-wide callback used by the preview.
2. Open [WhatsApp pilot](https://www.shaadinyota.com/admin/whatsapp-pilot) as the configured admin. Confirm the last four digits of the recipient and open the test guest’s invitation from the pilot page. Send `Hi` from that phone to the production sender and click **Refresh status**. Check for **Production webhook confirmed**.
3. Confirm the recipient opted in and click **Send pilot invitation**. Check that delivery is reported and that **View Invitation & RSVP** opens the test guest’s personalised invitation. Use the approved template with two numbered body variables and `https://www.shaadinyota.com/{{1}}` as the first button URL.
4. Reply normally and check the automatic reply. Then reply `STOP` and refresh. The dashboard should report **Opted out** and the send button should be disabled.
5. If the send outcome is unconfirmed, check the recipient phone before investigating. The API reserves the invitation and does not resubmit an ambiguous send.

## Dashboard sending for selected weddings

Apply `supabase/add_whatsapp_dashboard_sending.sql` after the production pilot migration. It uses the existing WhatsApp database role and the same production number, webhook and Meta credentials. The feature is available to owners and admins of selected paid, published RSVP-plan weddings.

Set `WHATSAPP_DASHBOARD_WEDDING_IDS` in Production to the selected weddings’ Supabase UUIDs, separated by commas. Set `WHATSAPP_DASHBOARD_DAILY_LIMIT` to the maximum number of dashboard sends to attempt in a rolling 24-hour window across all selected weddings. Start with one test wedding and a limit of one while checking the live flow. Meta applies its own account limits.

After deployment, open **Invitations**, find a saved test guest with a valid phone number, and choose **Send with Shaadi Nyota**. Confirm the guest agreed to receive the wedding invitation from this sender. Refresh status for delivery updates. The shared production webhook records STOP for future dashboard sends across enabled weddings. Set the daily limit to `0` to pause sending while keeping webhook processing active.

The English template with the dynamic RSVP button must be Active in Meta for both the admin pilot and dashboard sending.

## RSVP reminders for selected weddings

Apply [the reminder migration](../supabase/add_whatsapp_dashboard_reminders.sql) after the dashboard sending migration. Meta must approve the English template named `shaadi_nyota_rsvp_reminder_en` with two numbered body variables and `https://www.shaadinyota.com/{{1}}` as the first button. The dashboard looks it up on the same messaging account.

In Individual Invitations, choose **Remind with Shaadi Nyota** for a guest who was already invited and has an unanswered RSVP. Confirm that they agreed to receive a reminder on WhatsApp. The dashboard sends one reminder per guest, tracks its delivery, and applies the same daily quota and STOP opt-outs as invitations. To send a batch, select guests in Individual Invitations and click **Send WhatsApp reminders to selected**. Review the recipients and confirm their consent before sending.
