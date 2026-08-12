# Sales contracts — expand/contract draft

Status: design draft. This document does not authorize a production API or a
database write. Existing `MarketingEventV1` remains supported during migration.

## Ownership

- Marketing captures channel demand and sends normalized inbound events.
- Sonder Core owns opportunities, quote snapshots and conversion state.
- PMS owns nightly inventory, holds, bookings, folios and deposits.
- CHDV owns viewings, rental proposals and contracts.

## SalesOpportunityV1

```ts
type SalesOpportunityV1 = {
  id: string;
  hotel_id: string;
  stay_kind: 'nightly' | 'monthly';
  source: {
    channel: 'facebook' | 'zalo' | 'instagram' | 'tiktok' | 'web' | 'email' | 'other';
    account_id?: string;
    conversation_id: string;
    message_id?: string;
  };
  contact: {
    name?: string;
    phone?: string;
    email?: string;
    consent?: { purpose: 'sales_follow_up'; captured_at: string };
  };
  need:
    | {
        kind: 'nightly';
        check_in?: string;
        check_out?: string;
        guests?: number;
        rooms?: number;
        budget_total?: number;
        room_type_id?: string;
      }
    | {
        kind: 'monthly';
        move_in_date?: string;
        stay_months?: number;
        occupants?: number;
        budget_monthly?: number;
        unit_type_id?: string;
      };
  status: 'new' | 'qualified' | 'quoted' | 'follow_up' | 'deposit_pending' | 'won' | 'lost';
  assigned_to?: string;
  next_action_at?: string;
  lost_reason?: string;
  attribution?: {
    campaign_id?: string;
    content_id?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
  };
  created_at: string;
  updated_at: string;
};
```

Only contact fields needed for follow-up cross the Marketing → Core boundary.
Identity documents, payment credentials and full transcripts do not belong in
analytics or outcome events.

## QuoteV1

```ts
type QuoteV1 = {
  id: string;
  version: number;
  opportunity_id: string;
  hotel_id: string;
  stay_kind: 'nightly' | 'monthly';
  options: Array<{
    inventory_id: string;
    name: string;
    quantity: number;
    price_snapshot: {
      subtotal: number;
      discount: number;
      tax: number;
      total: number;
      currency: 'VND';
      source: 'pms';
      calculated_at: string;
    };
  }>;
  deposit_required: number;
  currency: 'VND';
  valid_until: string;
  status: 'draft' | 'sent' | 'viewed' | 'accepted' | 'expired' | 'cancelled';
  hold_id?: string;
  hold_expires_at?: string;
  created_at: string;
  updated_at: string;
};
```

The public quote token is a secret bearer capability. It must not be included in
marketing analytics, logs or outcome events.

## Event vocabulary

Use separate directions instead of expanding the old generic event indefinitely:

- `SalesInboundEventV1`: Marketing → Sonder Core.
- `SalesOutcomeEventV1`: Core → Marketing attribution.

Initial event types:

- `opportunity.captured`, `opportunity.qualified`, `opportunity.assigned`.
- `quote.created`, `quote.sent`, `quote.viewed`, `quote.accepted`, `quote.expired`.
- `hold.created`, `hold.expired`, `hold.released`.
- `deposit.requested`, `deposit.paid`, `deposit.failed`.
- `conversion.booking_created`, `conversion.contract_signed`, `conversion.lost`.

Every event requires:

```ts
type SalesEventEnvelopeV1 = {
  source: 'bot-mkt' | 'pms' | 'web' | 'chdv';
  type: string;
  idempotency_key: string;
  correlation_id: string;
  causation_id?: string;
  occurred_at: string;
  contract_version: 'v1';
};
```

The idempotency key is derived from the stable source event identifier. Retrying
delivery must reuse it; generating a fresh random key during retry is invalid.

## Non-negotiable invariants

- AI may extract needs and draft language, but PMS/CHDV calculates price.
- Availability is rechecked atomically when a hold or conversion is created.
- Holds have persisted TTL and deterministic release/expiry processing.
- Outcome events contain identifiers, value and attribution only—not CCCD or
  unnecessary guest PII.
- New contracts ship by expand/contract: accept old and new, migrate producers,
  observe, then retire the old version.
