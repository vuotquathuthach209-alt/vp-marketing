# Meta official connection runbook

This integration connects only business assets that an authenticated Sonder
tenant owner is authorized to manage. It does not scrape inboxes, use personal
account passwords, or send automated replies.

## Canonical public endpoints

- App origin: `https://app.sondervn.com`
- Facebook Login redirect URI:
  `https://app.sondervn.com/api/channels/oauth/meta/callback`
- Meta webhook callback: `https://app.sondervn.com/webhook/meta`
- Data deletion callback:
  `https://app.sondervn.com/data-deletion/callback`
- Data deletion status page:
  `https://app.sondervn.com/data-deletion.html`
- Privacy policy: `https://app.sondervn.com/privacy.html`
- Terms: `https://app.sondervn.com/terms.html`

These callback and legal URLs must be reachable publicly over HTTPS without an
Authelia/login challenge. Only the application dashboard itself stays behind
authentication.

## Runtime configuration

Generate every secret independently. Never paste values into source, docs, Git,
chat logs, screenshots, or deployment scripts.

```dotenv
PUBLIC_URL=https://app.sondervn.com
META_APP_ID=
META_APP_SECRET=
META_FACEBOOK_LOGIN_CONFIG_ID=
META_INSTAGRAM_LOGIN_CONFIG_ID=
META_GRAPH_VERSION=v26.0
META_WEBHOOK_VERIFY_TOKEN=
CHANNEL_TOKEN_ENCRYPTION_KEY=
```

`META_WEBHOOK_VERIFY_TOKEN` and `CHANNEL_TOKEN_ENCRYPTION_KEY` must each contain
at least 32 bytes. The application refuses to start in production when Meta is
only partially configured.

## Meta App configuration

1. Use an existing compliant Meta Business portfolio and a developer account in
   good standing. Never create or use another account to evade an enforcement.
2. Create a Business app and add Facebook Login for Business, Messenger, and
   Webhooks. Instagram uses the professional account linked to its owning
   Facebook Page.
3. Add exactly the redirect URI above and use `app.sondervn.com` as the App
   Domain.
   Enable Strict Mode and Enforce HTTPS; disable JavaScript SDK login, embedded
   browser OAuth, mobile SSO and any unused OAuth flow.
4. Subscribe the Page webhook to the messaging fields requested by the runtime.
   Separately configure the Instagram webhook object and its `messages` field in
   the App Dashboard; Page `/subscribed_apps` does not configure Instagram
   object fields.
5. Configure the data-deletion callback and public policy/terms URLs above.
6. Create two Facebook Login for Business configurations so each connector asks
   only for the permissions it uses. Configure both to return a User Access
   Token, then set their IDs separately:
   - `META_FACEBOOK_LOGIN_CONFIG_ID`: `pages_show_list`,
     `pages_manage_metadata`, `pages_messaging`
   - `META_INSTAGRAM_LOGIN_CONFIG_ID`:
     `pages_show_list`, `pages_manage_metadata`, `instagram_basic`,
     `instagram_manage_messages`
7. Complete Business Verification and App Review before serving tenants outside
   the app's own administrators/testers.

OAuth permission is not asset consent. After OAuth, the operator must explicitly
select the Page or Instagram professional account to attach to one Sonder
property. The same provider account cannot be attached to two tenants.

## Security and compliance behavior

- OAuth state is random, hashed at rest, tenant/user bound, short lived, and
  one-time. The callback also requires the same live Sonder browser actor;
  a denied callback consumes the state.
- The initiating owner and tenant are revalidated before token exchange.
- Tokens are exchanged server-side and encrypted with AES-GCM at rest. Tokens
  are never returned by inventory APIs or rendered in the browser.
- Webhooks require the exact raw-body `X-Hub-Signature-256` HMAC. Each customer
  message is mapped to its tenant and durably queued by provider message id
  before HTTP 200; the receiver never auto-replies.
- Page-linked Instagram subscriptions and removals run through the owning Page.
- Disconnect retains the encrypted credential when remote unsubscription fails,
  so an operator can retry instead of leaving an untracked subscription.
- AI send/auto-reply remains disabled. The inbound projection deduplicates by
  provider message id; any future outbound path must pass the messaging policy
  guard and a separate approval/review gate.
- Meta signed data-deletion requests validate algorithm, issue time, HMAC, and
  replay idempotency, then propagate the privacy erasure workflow.

## Required release checks

1. Resolve any Meta developer-account enforcement through the official appeal
   process, or use an already-valid authorized Business administrator. Do not
   bypass the enforcement.
2. Make the callback/legal URLs publicly reachable and verify that they return
   application content rather than an SSO page.
3. Run `npm test`, `npm run build`, and `npm run security:secrets`.
4. In Meta development mode, connect one test Page and one Page-linked Instagram
   professional account; confirm explicit asset selection, webhook verification,
   signed delivery, disconnect, and deletion callback.
5. Submit the exact reviewed permissions and screencast. Do not enable outbound
   messaging until provider approval and an end-to-end policy test both pass.

## External gate observed on 2026-08-12

The developer account used during setup was shown as suspended under Meta
Platform Terms. No appeal was submitted and no workaround was attempted. Meta
App creation and live authorization remain blocked until the account is restored
through Meta's official process or a valid authorized administrator continues
the setup.
