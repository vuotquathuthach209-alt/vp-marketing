# Privacy erasure v1 — Marketing → PMS

## Guarantee

A verified deletion is reported `completed` only after:

1. Marketing deletes local subject data, cancels unsent lead payloads and writes a one-way tombstone.
2. Every explicitly mapped canonical PMS property acknowledges `privacy-erasure.v1` as `completed`.
3. PMS deletes matching `mkt_leads`, scrubs PII from matching `mkt_events`, and commits durable property-scoped tombstones.

If PMS is unavailable, Marketing reports `downstream_pending`/`retrying`. The erasure outbox retains the raw provider id only for retry, then clears `payload_json` immediately after the completion acknowledgement.

## Scope and race safety

- Marketing sends its explicit OTA property id. PMS resolves each id through exactly one active `hotel_id_map` row; missing or ambiguous mappings fail closed. Lead rows, tombstones, locks and deletes use the resolved canonical PMS id. Event scrubbing uses the original external scope stored in the event payload.
- Multiple properties are allowed only when each came from an explicit historical mapping.
- PMS lead ingestion and erasure take the same per-property/subject PostgreSQL advisory lock.
- PMS checks the durable tombstone inside the lead transaction. A late/replayed lead is acknowledged with `erased: true`, its event is immediately scrubbed, and no `mkt_leads` projection is created.
- PMS audit rows contain keyed hashes and counts, not the raw subject id or raw property list.

## Keys

- `MKT_API_SECRET`: transport authentication; may be rotated normally on both services.
- `MKT_PRIVACY_SUBJECT_HASH_SECRET`: stable Marketing-only keyed-hash key for local tombstones.
- `PRIVACY_SUBJECT_HASH_SECRET`: stable PMS-only keyed-hash key, at least 32 bytes, independent from the transport key.
- The current hash key version is `v1`. Never rotate either privacy key in place. A future rotation must add a new version and dual-read/dual-write migration so old tombstones remain effective. The two privacy keys and the transport key must remain independent.

## Manual requests

The public form only creates a pending request. It cannot delete or verify identity.

Superadmin workflow:

- `GET /api/data-deletion/admin/requests`
- `POST /api/data-deletion/admin/requests/:code/verify` with a Meta-verified PSID and evidence reference
- `POST /api/data-deletion/admin/requests/:code/execute`
- or `POST /api/data-deletion/admin/requests/:code/reject`

The list deliberately omits raw subject identifiers. Verification and rejection record reviewer, evidence/reference and timestamp.

## Release order

1. Generate and securely store a new PMS-only `PRIVACY_SUBJECT_HASH_SECRET`.
2. Apply PMS migration `apps/pms/migrations/20260812_marketing_privacy_erasure_v1.sql`.
3. Preflight every pilot property has exactly one active `hotel_id_map(ota_hotel_id → pms_hotel_id)` row.
4. Deploy PMS receiver with `MKT_API_SECRET` and `PRIVACY_SUBJECT_HASH_SECRET`; verify raw-body capture for both Marketing endpoints.
5. Run PMS focused and full Jest suites.
6. Deploy Marketing with `PMS_INBOUND_URL` and the matching transport `MKT_API_SECRET`.
7. Run one test-property deletion and verify: local `downstream_pending` → PMS `completed` → local `completed`; outbox `payload_json` becomes `NULL`.

Rollback Marketing first by stopping the sender/scheduler. Keep the PMS tombstones and receiver in place; removing them would reopen the late-lead race.
