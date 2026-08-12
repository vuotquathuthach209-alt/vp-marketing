# Sonder Revenue / Occupancy Desk — Project Rules

Read and follow this file for every task in this repository. The canonical
product scope is [docs/SAAS-OCCUPANCY-DESK.md](docs/SAAS-OCCUPANCY-DESK.md).

## Product objective

Convert high-intent accommodation demand into attributable bookings, renewals
and recovered occupied nights for hotels and serviced apartments using Sonder.

The application is **not** a generic all-in-one marketing suite. Its primary
surface contains only:

1. **Cần xử lý** — new, failed or overdue demand requiring action.
2. **Cơ hội** — qualified need through quote/deposit to won or lost.
3. **Kết quả** — booked/renewed room-nights and attributable net revenue.

The North Star is confirmed direct room revenue created or recovered per
property per rolling 30 days. Posts, reach, impressions and generated content
are not success metrics.

## System ownership

Marketing owns approved channel capture, conversation references, intent
extraction, attribution and reliable signed delivery to Sonder.

PMS owns property mapping, inventory, rates, availability, holds, bookings,
folios, payments and operational state. Sonder Web / CHDV owns public booking
surfaces and monthly-rental contracts.

- Never write directly to PMS, OTA or CHDV databases.
- Cross-system writes use authenticated, versioned and idempotent APIs.
- AI may extract, summarize, translate and draft. AI must never invent or
  override availability, price, discounts or booking confirmation.
- Customer handling belongs in the PMS Revenue Inbox; do not build a second CRM
  source of truth in Marketing.

## Build now

- Tenant-safe lead capture and stable source deduplication.
- Durable HMAC-signed outbox delivery to PMS.
- Official PMS context for property, availability, rate and policy.
- Short workflow: new → qualified → quoted → deposit pending → won/lost.
- Human-reviewed response/quote drafts.
- Quote expiry, follow-up, loss reason and attribution.
- Privacy consent, retention/erasure and audit evidence.
- Mobile notifications and one-tap actions only after the PMS operator inbox is
  complete.

## Frozen scope

Do not expose, repair or extend these legacy modules unless the user explicitly
reverses the product decision:

- Generic SEO article/keyword/content factories. First-party Web SEO health,
  crawlability and the published Sonder blog remain active and read-only by
  default; publishing still requires an explicit human action.
- Content calendar, trend/viral research and generic campaigns.
- Auto-post/cross-post, creative studio, V5/V5T image/video pipelines.
- Follower/reach/like dashboards and generic social analytics.
- Ads manager, newsletter/broadcast, affiliate, loyalty and reputation suites.
- Generic chatbot/persona/multi-agent builders.
- Direct OTA database editor/schema/PII viewer.
- Global AI keys, banking and infrastructure settings in tenant UI.

Keep legacy source and tables during the transition for rollback and historical
data. Do not mount them in focused production mode and do not drop tables without
an approved migration, verified backup and retention decision.

## Runtime contract

`OCCUPANCY_DESK_MODE=true` is the production default and must:

- expose only the focused UI and required auth/occupancy/privacy/blog contracts,
  official channel readiness, and first-party Web SEO health;
- avoid importing or starting legacy Telegram, auto-post, SEO content-generation,
  campaign or media schedulers;
- keep sales/privacy outbox retry, local verified backup and PII retention jobs;
- return 404 for frozen admin/API surfaces.

The legacy runtime is a rollback path for development only. Production config
must reject `OCCUPANCY_DESK_MODE=false`.

## Security and data rules

- Never commit credentials, tokens, passwords, private keys or customer PII.
- Never log raw lead payloads or identifiers after delivery/erasure.
- Every tenant read/write derives scope from the authenticated identity; never
  default to property/hotel 1.
- Remote URL fetches must use the shared SSRF-safe validator.
- Public channel callbacks require official signatures; retries use the same
  idempotency key.
- Previously exposed credentials remain compromised until rotated/revoked and
  removed from Git history; redaction alone is not remediation.

## Quality and release gates

Run before every handoff:

```bash
npm run build
npm test
```

Do not activate a new channel or autonomous response until:

- the first channel has reliable capture, dedupe and human handoff;
- PMS property mapping and price/availability are verified;
- operators can claim, contact and close the lead;
- booking/deposit outcomes return with attribution;
- cross-tenant, wrong-price and duplicate-booking tests are green.

A feature enters active development only if it identifies the booking, renewal
or vacant day it improves, the operator who needs it, the metric expected to
move, and the condition under which it will be frozen or removed.
