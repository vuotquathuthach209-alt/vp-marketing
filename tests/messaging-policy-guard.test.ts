import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateMessagingPolicy,
  MESSAGING_POLICY_REASON as REASON,
  type MessagingPolicyInput,
} from '../src/services/messaging-policy-guard';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (milliseconds: number) => Date.now() - milliseconds;

function accountType(provider: MessagingPolicyInput['provider']): MessagingPolicyInput['accountType'] {
  if (provider === 'facebook') return 'page';
  if (provider === 'instagram' || provider === 'youtube') return 'creator';
  if (provider === 'google_business') return 'organization';
  return 'business';
}

function input(overrides: Partial<MessagingPolicyInput> = {}): MessagingPolicyInput {
  const provider = overrides.provider || 'facebook';
  return {
    provider,
    action: 'reply',
    lastInboundAt: ago(HOUR),
    optedOut: false,
    consent: true,
    actor: 'human',
    approvedTemplate: false,
    explicitApproval: false,
    accountType: accountType(provider),
    businessAuthorized: true,
    ...overrides,
  };
}

test('rejects invalid/future time, personal accounts, missing authorization, opt-out and missing consent', () => {
  const cases: Array<[Partial<MessagingPolicyInput>, string]> = [
    [{ lastInboundAt: 'not-a-date' }, REASON.INVALID_INBOUND_TIMESTAMP],
    [{ lastInboundAt: Date.now() + 60_000 }, REASON.FUTURE_INBOUND_TIMESTAMP],
    [{ accountType: 'personal' }, REASON.PERSONAL_ACCOUNT_PROHIBITED],
    [{ businessAuthorized: false }, REASON.BUSINESS_AUTHORIZATION_REQUIRED],
    [{ accountType: 'unknown' }, REASON.BUSINESS_AUTHORIZATION_REQUIRED],
    [{ optedOut: true }, REASON.OPTED_OUT],
    [{ consent: false }, REASON.CONSENT_REQUIRED],
  ];
  for (const [overrides, reasonCode] of cases) {
    const result = evaluateMessagingPolicy(input(overrides));
    assert.equal(result.allow, false);
    assert.equal(result.reasonCode, reasonCode);
  }
});

test('runtime validation fails closed for values that bypass TypeScript', () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ provider: 'linkedin' }, REASON.INVALID_PROVIDER],
    [{ action: 'send-anything' }, REASON.UNSUPPORTED_ACTION],
    [{ actor: 'system' }, REASON.INVALID_ACTOR],
    [{ accountType: 'profile' }, REASON.INVALID_ACCOUNT_TYPE],
    [{ consent: 'yes' }, REASON.INVALID_INPUT],
    [{ providerEligibility: 'yes' }, REASON.INVALID_INPUT],
  ];
  for (const [overrides, reason] of cases) {
    const result = evaluateMessagingPolicy({ ...input(), ...overrides } as any);
    assert.equal(result.allow, false);
    assert.equal(result.reasonCode, reason);
  }
});

test('uses the server clock and normalizes provider Unix-second timestamps', () => {
  const inboundTwoDaysAgoSeconds = Math.floor(ago(2 * DAY) / 1000);
  const result = evaluateMessagingPolicy(input({ lastInboundAt: inboundTwoDaysAgoSeconds }));
  assert.equal(result.allow, false);
  assert.equal(result.reasonCode, REASON.REPLY_WINDOW_EXPIRED);
  assert.equal('now' in input(), false, 'untrusted request input must not provide the policy clock');
});

test('enforces the official business account type for each provider', () => {
  const wrong = [
    ['facebook', 'creator'], ['instagram', 'page'], ['zalo', 'creator'],
    ['tiktok', 'organization'], ['whatsapp', 'page'], ['google_business', 'creator'],
    ['youtube', 'page'],
  ] as const;
  for (const [provider, type] of wrong) {
    const result = evaluateMessagingPolicy(input({ provider, accountType: type }));
    assert.equal(result.allow, false);
    assert.equal(result.reasonCode, REASON.PROVIDER_ACCOUNT_TYPE_REQUIRED);
  }
});

test('local drafts are allowed but always remain pending human approval', () => {
  const result = evaluateMessagingPolicy(input({
    provider: 'google_business', accountType: 'organization', action: 'draft', actor: 'ai', lastInboundAt: null,
  }));
  assert.deepEqual(result, {
    allow: true, reasonCode: REASON.DRAFT_ALLOWED, needsTemplate: false, humanApproval: true,
  });
});

test('Facebook, Instagram and WhatsApp permit normal replies only inside 24 hours', () => {
  for (const provider of ['facebook', 'instagram', 'whatsapp'] as const) {
    const result = evaluateMessagingPolicy(input({ provider, accountType: accountType(provider) }));
    assert.equal(result.allow, true);
    assert.equal(result.reasonCode, REASON.ALLOWED_WITHIN_24H);
  }
  assert.equal(evaluateMessagingPolicy(input({ lastInboundAt: ago(23 * HOUR) })).allow, true);
  const expired = evaluateMessagingPolicy(input({ lastInboundAt: ago(25 * HOUR) }));
  assert.equal(expired.allow, false);
  assert.equal(expired.reasonCode, REASON.REPLY_WINDOW_EXPIRED);
});

test('unsupervised AI sends require explicit human approval in ordinary windows', () => {
  const pending = evaluateMessagingPolicy(input({ actor: 'ai' }));
  assert.equal(pending.allow, false);
  assert.equal(pending.reasonCode, REASON.EXPLICIT_APPROVAL_REQUIRED);
  assert.equal(evaluateMessagingPolicy(input({ actor: 'ai', explicitApproval: true })).allow, true);
});

test('Instagram extension is capped at seven days and limited to human non-promotional replies', () => {
  const eligible = evaluateMessagingPolicy(input({
    provider: 'instagram', accountType: 'creator', lastInboundAt: ago(6 * DAY), nonPromotional: true,
  }));
  assert.equal(eligible.reasonCode, REASON.INSTAGRAM_HUMAN_EXTENSION_ALLOWED);
  for (const overrides of [
    { nonPromotional: false },
    { actor: 'ai' as const, nonPromotional: true, explicitApproval: true },
    { action: 'template' as const, nonPromotional: true, approvedTemplate: true },
    { lastInboundAt: ago(8 * DAY), nonPromotional: true },
  ]) {
    assert.equal(evaluateMessagingPolicy(input({
      provider: 'instagram', accountType: 'creator', lastInboundAt: ago(6 * DAY), ...overrides,
    })).allow, false);
  }
});

test('WhatsApp outside 24 hours requires a consented approved template', () => {
  const expired = evaluateMessagingPolicy(input({ provider: 'whatsapp', accountType: 'business', lastInboundAt: ago(2 * DAY) }));
  assert.equal(expired.reasonCode, REASON.APPROVED_TEMPLATE_REQUIRED);
  const allowed = evaluateMessagingPolicy(input({
    provider: 'whatsapp', accountType: 'business', action: 'template', approvedTemplate: true, lastInboundAt: null,
  }));
  assert.equal(allowed.reasonCode, REASON.WHATSAPP_TEMPLATE_ALLOWED);
  assert.equal(evaluateMessagingPolicy(input({
    provider: 'whatsapp', accountType: 'business', action: 'template', approvedTemplate: true, consent: false, lastInboundAt: null,
  })).reasonCode, REASON.CONSENT_REQUIRED);
});

test('Zalo and TikTok deny outbound until connector eligibility is explicit', () => {
  for (const provider of ['zalo', 'tiktok'] as const) {
    assert.equal(evaluateMessagingPolicy(input({ provider, accountType: 'business' })).reasonCode, REASON.PROVIDER_ELIGIBILITY_REQUIRED);
    assert.equal(evaluateMessagingPolicy(input({ provider, accountType: 'business', providerEligibility: true })).allow, true);
  }
});

test('Google Business and YouTube replies require explicit human approval', () => {
  const google = input({ provider: 'google_business', accountType: 'organization' });
  assert.equal(evaluateMessagingPolicy(google).reasonCode, REASON.EXPLICIT_APPROVAL_REQUIRED);
  assert.equal(evaluateMessagingPolicy({ ...google, explicitApproval: true }).reasonCode, REASON.HUMAN_REPLY_ALLOWED);
  assert.equal(evaluateMessagingPolicy({ ...google, actor: 'ai', explicitApproval: true }).reasonCode, REASON.AI_AUTO_SEND_PROHIBITED);

  const youtube = input({ provider: 'youtube', accountType: 'creator' });
  assert.equal(evaluateMessagingPolicy({ ...youtube, actor: 'ai', explicitApproval: true }).reasonCode, REASON.HUMAN_APPROVAL_REQUIRED);
  assert.equal(evaluateMessagingPolicy({ ...youtube, explicitApproval: true }).reasonCode, REASON.HUMAN_REPLY_ALLOWED);
});

test('all publishing actions are blocked until a dedicated provider-specific guard exists', () => {
  for (const provider of ['facebook', 'instagram', 'zalo', 'tiktok', 'whatsapp', 'google_business', 'youtube'] as const) {
    const result = evaluateMessagingPolicy(input({
      provider,
      accountType: accountType(provider),
      action: 'post',
      explicitApproval: true,
      providerEligibility: true,
    }));
    assert.equal(result.allow, false);
    assert.equal(result.reasonCode, REASON.UNSUPPORTED_ACTION);
  }
  assert.equal(evaluateMessagingPolicy(input({ lastInboundAt: null })).reasonCode, REASON.INBOUND_CONTEXT_REQUIRED);
});
