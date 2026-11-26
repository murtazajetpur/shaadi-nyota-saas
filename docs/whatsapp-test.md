# WhatsApp Cloud API test setup

This preview sends English test messages from Meta's test sender to one configured phone. The invitation opens Shaadi Nyota's existing public personalized demo. Meta's `hello_world` template opens the test conversation. Reply from the phone to give the API a 24-hour window for the sample invitation. See [Meta's Cloud API quickstart](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) and [service messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages).

## 1. Prepare a test Supabase project

Use a separate test Supabase project with the app's auth, profiles, and `is_admin()` set up. See [Supabase setup](../supabase/README.md) if the project is new. Give the test operator the app's admin role and copy their user UUID from **Authentication → Users**. In this same project, run [add_whatsapp_test.sql](../supabase/add_whatsapp_test.sql) in the SQL Editor. The two test tables are limited to server-side access.

## 2. Configure the Vercel preview

In **Vercel → Project → Settings → Environment Variables**, scope these settings to **Preview** and to the WhatsApp test branch if available. Use the same test Supabase project for all Supabase values.

| Setting | Where to get it |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Test Supabase project URL and browser-safe anon key. |
| `VITE_WHATSAPP_TEST_ENABLED`, `WHATSAPP_TEST_ENABLED` | Set both to `true` for the test preview. |
| `WHATSAPP_TEST_SUPABASE_URL`, `WHATSAPP_TEST_SUPABASE_SERVICE_ROLE_KEY` | Same test project URL and its private service-role key. |
| `WHATSAPP_TEST_OPERATOR_ID` | UUID of the test admin, from step 1. |
| `WHATSAPP_TEST_PHONE_NUMBER_ID` | Meta's numeric **Phone Number ID**, with the test sender selected. |
| `WHATSAPP_TEST_MESSAGING_ACCOUNT_ID` | Meta's **Messaging account ID** (WABA ID) from the same screen. |
| `WHATSAPP_TEST_RECIPIENT` | The one phone verified under Meta's **To** setting, in international format beginning with `+`. |
| `WHATSAPP_TEST_ACCESS_TOKEN` | Click **Generate token** on the Meta test sender screen. Enter it here when the preview is ready. Generate a fresh one if it expires and redeploy the preview. |
| `WHATSAPP_TEST_APP_SECRET` | Meta app **App settings → Basic → App Secret**. |
| `WHATSAPP_TEST_VERIFY_TOKEN` | A new random secret, also entered in Meta's webhook configuration. |

Treat the access token, App Secret, service-role key, and webhook verification token as private server-side secrets. Deploy or redeploy the preview after setting the variables. Server handlers require Vercel's `preview` environment and the server flag.

## 3. Connect the Meta webhook

In the Meta app, open **Use cases → Connect on WhatsApp → Configuration** and configure the callback as `https://your-preview-domain/api/whatsapp-test-webhook`. Put the same value from `WHATSAPP_TEST_VERIFY_TOKEN` in Meta's **Verify token** field. Verify the callback and subscribe the test messaging account to the app and the **messages** webhook field. The endpoint validates the raw request signature using the app secret on each event. See [Meta's webhook setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview).

Meta must be able to reach the callback independently of the operator's Vercel login. For a protected preview, use a dedicated Vercel test project if you configure [Vercel's Automation Bypass](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation#method-2-query-parameter). The bypass secret applies to the entire Vercel project. Store the callback URL with the bypass value only in Meta and keep it out of screenshots and source control.

## 4. Run the test

1. Sign in to the preview as the test admin and open **Admin → WhatsApp test**.
2. Click **Send welcome message**. Reply on the test phone and click **Refresh status** until the chat is ready.
3. Click **Send test invite**. Open its sample link on your phone, then refresh status to check the **Delivered** event. **Accepted by Meta** only confirms Meta acknowledged the request.
4. Reply to the test invite once to verify the informational auto-reply. Then reply `STOP` and refresh to verify **Opted out** and blocked sends. Test opt-out lasts for that sender and number in the test project.

If Meta reports an unconfirmed outcome, check the phone and refresh message history before sending again. Automatic retries are avoided when the API outcome is uncertain. Each test uses the test sender and demo invitation. Production sender registration and approval of production templates are later steps.
