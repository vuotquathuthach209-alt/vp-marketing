# SaaS Sonder Occupancy Desk

Status: approved product direction, Phase 0 in progress.

> Naming decision: the codebase and contracts use **SaaS Sonder**. There is no
> separate SSA service or contract in the workspace, so `SSA` must not become a
> new public acronym or API namespace.

## Product promise

Turn a high-intent accommodation enquiry into a confirmed commercial outcome:

```text
enquiry -> qualified need -> live PMS context -> quote -> hold/deposit
        -> booking or CHDV contract -> PMS operations
```

The app is not a generic marketing suite. Its primary job is to reduce vacant
room/unit days and grow attributable direct revenue for hotels and serviced
apartments using Sonder.

## North-star metric

Confirmed direct room revenue created or recovered by the product per property
per rolling 30 days.

Supporting operating metric: vacant room/unit days prevented or filled.

Vanity metrics such as generated posts, impressions, captions and message count
must not be used as the primary success measure.

## System boundaries

### Marketing / Occupancy Desk owns

- Channel ingestion and conversation references.
- Lead qualification and human-assigned follow-up.
- Intent fields required to prepare a quote.
- Drafting responses with AI as a copilot.
- Commercial outcome attribution.
- Reliable delivery of signed marketing events to Sonder.

### PMS owns

- Hotels, room types, units, availability and rate truth.
- Holds, bookings, guests, folios, payments and operational status.
- The final availability and price re-check before any state-changing command.

### Sonder Web / CHDV owns

- Public property and booking surfaces.
- CHDV contracts, rent, deposits and tenant operations.

Marketing must never write directly to PMS, OTA or CHDV production databases.
Cross-system mutations use versioned, authenticated and idempotent APIs.

## Existing integration contract

The first supported write is already defined by Sonder Platform:

- Event envelope: `MarketingEventV1`.
- Lead payload: `MktLeadV1`.
- Receiver: `POST /api/inbound/marketing-event` on PMS.
- Authentication: `X-Mkt-Signature = HMAC-SHA256(raw body, MKT_API_SECRET)`.
- Idempotency: `envelope.idempotency_key`.

Marketing reads public property context through the official bot-context HTTPS
API using `BOT_API_SECRET`. Direct PostgreSQL access and the legacy OTA database
editor are outside the target architecture.

## Phase 1 product surface

Only three primary work areas are required:

1. **Needs attention**: new or overdue enquiries assigned to staff.
2. **Opportunities**: qualified -> quoted -> viewing/hold -> awaiting deposit -> won/lost.
3. **Results**: direct revenue, conversion, response time, recovered occupancy and loss reasons.

The first channel-independent capability is a trackable, expiring Smart Quote
Link. Staff can share it through any approved business channel before channel
APIs are automated.

## Build / integrate / freeze

### Build now

- Tenant-safe lead and opportunity model.
- Runtime `MktLeadV1` delivery with durable retry/outbox.
- PMS-context adapter for property, room type, rate and availability.
- Quote draft, expiry, follow-up, deposit state and outcome attribution.
- Human approval before sending price, discount or booking confirmation.

### Integrate instead of rebuilding

- Official Facebook Page/Instagram, Zalo OA, TikTok Business, WhatsApp
  Business, Google Business Profile, YouTube and web transports, one provider
  at a time after OAuth/app review approval.
- Payment/VietQR providers.
- Generic media generation and social scheduling tools.

### Preserve as a supporting capability

- First-party Sonder Web SEO: public pages, published blog, robots, sitemaps,
  canonical/indexability and structured-data health.
- Monitoring is read-only. Fixes and publishing require explicit human review;
  the system does not scrape Google or auto-publish AI articles.

### Freeze and remove from the primary navigation

- Generic SEO/blog content factory, keyword-rank vanity tooling and automatic
  publishing. This does not freeze the first-party Web SEO capability above.
- V5/V5T footage and video studio.
- Generic campaign, trend, hashtag and social-audit tooling.
- Copyright scanner and standalone reputation management.
- Direct OTA database configuration, schema browser and booking PII viewer.
- Global AI-secret, bank and infrastructure administration in tenant UI.

Freeze means no new investment and no exposure in the primary workflow. It does
not require deleting historical code during Phase 0.

## Release gates

No pilot with customer data may begin until all of these are true:

- Public self-signup cannot create an unrestricted owner session.
- Every admin/config/PII route enforces explicit authorization and tenant scope.
- SSRF-capable URL fetches are deny-by-default for private and local networks.
- Credentials previously committed to Git are rotated and history is purged.
- No default JWT/admin secret is accepted in production.
- PMS prices and availability are deterministic; AI cannot invent or override them.
- Webhooks are signature-verified, idempotent, auditable and retryable.

## 90-day decision gates

- At least 3 of 5 design partners agree to pay after seeing real outcomes.
- Attributable contribution value is at least 5x the monthly software fee.
- More than 90% of accepted enquiries receive a final outcome state.
- Zero cross-tenant exposure, wrong-price confirmation or double booking.
- A second automated channel is not started until the first is reliable.

## Scope-control rule

A proposed feature enters active development only when it answers all four:

1. Which booking, renewal or vacant day does it improve?
2. Which design partner has demonstrated the need?
3. Which measurable outcome should move within two weeks?
4. When will the feature be removed or frozen if it does not work?
