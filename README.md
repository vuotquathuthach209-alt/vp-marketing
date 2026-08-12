# Sonder Occupancy Desk

Occupancy Desk is the Marketing-side revenue inbox for SaaS Sonder. It captures
high-intent accommodation demand and delivers a minimal, signed lead event to
PMS. PMS remains the source of truth for inventory, price, holds, bookings,
folios and payments.

This repository is no longer developed as a generic all-in-one marketing
suite. Legacy content factories, automatic SEO publishing, media and campaign
modules remain in the source for safe transition, but they are frozen and
hidden from the primary workflow.

Sonder Web SEO is deliberately preserved: the public website, published blog,
robots/sitemaps and technical crawl health remain active. Occupancy Desk may
monitor those first-party surfaces, but it does not scrape Google, fabricate
rankings or auto-publish AI content.

## Supported Phase 0 flow

```text
approved business channel
  -> tenant-scoped lead capture
  -> durable outbox + stable idempotency key
  -> HMAC-signed PMS event
  -> PMS Needs Attention inbox
  -> claimed/contacted/won/lost outcome
```

AI may extract intent and draft language. It must never invent availability,
price, discount or booking confirmation.

Phase 1 also exposes a tenant-safe, no-secret inventory for seven official
business channels and a read-only Sonder Web SEO health view. OAuth initiation
is intentionally disabled until each provider app, callback and review process
is implemented; the UI never creates a fake connected state.

## Local verification

```bash
npm ci
npm run build
npm test
```

`npm test` includes a current-tree credential scan and deterministic regression
tests for authorization, tenant boundaries, SSRF controls, the PMS bridge,
privacy retention and the focused Occupancy Desk UI.

## Production stop-lines

Do not deploy or connect real customer channels until all of these are done:

- Rotate every credential that was previously committed, disable password-based
  root SSH, and purge leaked values from Git history.
- Apply the required PMS migrations before deploying either runtime.
- Configure `SALES_BRIDGE_REQUIRED=true`, `PMS_INBOUND_URL` and a strong shared
  `MKT_API_SECRET` in the secret manager.
- Run live smoke tests against a staging PostgreSQL/PMS receiver, including
  duplicate delivery and verified data erasure.
- Confirm operators can see, claim and close a captured lead in PMS.

See [docs/SAAS-OCCUPANCY-DESK.md](docs/SAAS-OCCUPANCY-DESK.md) for product
boundaries and [docs/SALES-CONTRACT-V1-DRAFT.md](docs/SALES-CONTRACT-V1-DRAFT.md)
for the expand/contract API direction.
