/**
 * A conservative, side-effect-free preflight guard for outbound social actions.
 *
 * This is a product safety boundary, not a substitute for live provider policy,
 * permission, token, template-status, or API eligibility checks at send time.
 */

export const MESSAGING_PROVIDERS = [
  'facebook',
  'instagram',
  'zalo',
  'tiktok',
  'whatsapp',
  'google_business',
  'youtube',
] as const;

export type MessagingProvider = (typeof MESSAGING_PROVIDERS)[number];
export type MessagingAction = 'draft' | 'reply' | 'template' | 'post';
export type MessagingActor = 'human' | 'ai';
export type MessagingAccountType =
  | 'business'
  | 'creator'
  | 'page'
  | 'organization'
  | 'personal'
  | 'unknown';

export const MESSAGING_POLICY_REASON = {
  ALLOWED_WITHIN_24H: 'ALLOWED_WITHIN_24H',
  HUMAN_REPLY_ALLOWED: 'HUMAN_REPLY_ALLOWED',
  DRAFT_ALLOWED: 'DRAFT_ALLOWED',
  POST_ALLOWED: 'POST_ALLOWED',
  INSTAGRAM_HUMAN_EXTENSION_ALLOWED: 'INSTAGRAM_HUMAN_EXTENSION_ALLOWED',
  WHATSAPP_TEMPLATE_ALLOWED: 'WHATSAPP_TEMPLATE_ALLOWED',
  INVALID_NOW: 'INVALID_NOW',
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_PROVIDER: 'INVALID_PROVIDER',
  INVALID_ACTOR: 'INVALID_ACTOR',
  INVALID_ACCOUNT_TYPE: 'INVALID_ACCOUNT_TYPE',
  INVALID_INBOUND_TIMESTAMP: 'INVALID_INBOUND_TIMESTAMP',
  FUTURE_INBOUND_TIMESTAMP: 'FUTURE_INBOUND_TIMESTAMP',
  PERSONAL_ACCOUNT_PROHIBITED: 'PERSONAL_ACCOUNT_PROHIBITED',
  BUSINESS_AUTHORIZATION_REQUIRED: 'BUSINESS_AUTHORIZATION_REQUIRED',
  PROVIDER_ACCOUNT_TYPE_REQUIRED: 'PROVIDER_ACCOUNT_TYPE_REQUIRED',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  OPTED_OUT: 'OPTED_OUT',
  INBOUND_CONTEXT_REQUIRED: 'INBOUND_CONTEXT_REQUIRED',
  REPLY_WINDOW_EXPIRED: 'REPLY_WINDOW_EXPIRED',
  APPROVED_TEMPLATE_REQUIRED: 'APPROVED_TEMPLATE_REQUIRED',
  PROVIDER_ELIGIBILITY_REQUIRED: 'PROVIDER_ELIGIBILITY_REQUIRED',
  EXPLICIT_APPROVAL_REQUIRED: 'EXPLICIT_APPROVAL_REQUIRED',
  HUMAN_APPROVAL_REQUIRED: 'HUMAN_APPROVAL_REQUIRED',
  AI_AUTO_SEND_PROHIBITED: 'AI_AUTO_SEND_PROHIBITED',
  UNSUPPORTED_ACTION: 'UNSUPPORTED_ACTION',
} as const;

export type MessagingPolicyReasonCode =
  (typeof MESSAGING_POLICY_REASON)[keyof typeof MESSAGING_POLICY_REASON];

export interface MessagingPolicyInput {
  provider: MessagingProvider;
  action: MessagingAction;
  lastInboundAt?: Date | string | number | null;
  optedOut: boolean;
  consent: boolean;
  actor: MessagingActor;
  approvedTemplate: boolean;
  explicitApproval: boolean;
  accountType: MessagingAccountType;
  businessAuthorized: boolean;

  /** A current provider-side entitlement/eligibility check supplied by the connector. */
  providerEligibility?: boolean;

  /** Required for Instagram's human-agent extension after the normal window. */
  nonPromotional?: boolean;
}

export interface MessagingPolicyDecision {
  allow: boolean;
  reasonCode: MessagingPolicyReasonCode;
  needsTemplate: boolean;

  /** True when human approval is still required before an outbound API call. */
  humanApproval: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const INSTAGRAM_HUMAN_EXTENSION_MS = 7 * DAY_MS;

function decision(
  allow: boolean,
  reasonCode: MessagingPolicyReasonCode,
  options: Partial<Pick<MessagingPolicyDecision, 'needsTemplate' | 'humanApproval'>> = {},
): MessagingPolicyDecision {
  return {
    allow,
    reasonCode,
    needsTemplate: options.needsTemplate ?? false,
    humanApproval: options.humanApproval ?? false,
  };
}

function timestamp(value: Date | string | number): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return Number.NaN;
    // Provider APIs commonly emit Unix seconds while JavaScript emits
    // milliseconds. Normalize plausible epoch-second values conservatively.
    return Math.abs(value) < 100_000_000_000 ? value * 1_000 : value;
  }
  return Date.parse(value);
}

function requiresExplicitHumanApproval(input: MessagingPolicyInput): MessagingPolicyDecision | null {
  if (!input.explicitApproval) {
    return decision(false, MESSAGING_POLICY_REASON.EXPLICIT_APPROVAL_REQUIRED, {
      humanApproval: true,
    });
  }
  return null;
}

function evaluateGoogleBusiness(input: MessagingPolicyInput): MessagingPolicyDecision {
  if (input.action !== 'reply') {
    return decision(false, MESSAGING_POLICY_REASON.UNSUPPORTED_ACTION);
  }
  if (input.actor === 'ai') {
    return decision(false, MESSAGING_POLICY_REASON.AI_AUTO_SEND_PROHIBITED, {
      humanApproval: true,
    });
  }
  const approval = requiresExplicitHumanApproval(input);
  return approval ?? decision(true, MESSAGING_POLICY_REASON.HUMAN_REPLY_ALLOWED);
}

function evaluateYouTube(input: MessagingPolicyInput): MessagingPolicyDecision {
  if (input.action !== 'reply') {
    return decision(false, MESSAGING_POLICY_REASON.UNSUPPORTED_ACTION);
  }
  if (input.actor !== 'human') {
    return decision(false, MESSAGING_POLICY_REASON.HUMAN_APPROVAL_REQUIRED, {
      humanApproval: true,
    });
  }
  const approval = requiresExplicitHumanApproval(input);
  return approval ?? decision(true, MESSAGING_POLICY_REASON.HUMAN_REPLY_ALLOWED);
}

function validProviderAccountType(
  provider: MessagingProvider,
  accountType: MessagingAccountType,
): boolean {
  const allowed: Record<MessagingProvider, MessagingAccountType[]> = {
    facebook: ['page'],
    instagram: ['business', 'creator'],
    zalo: ['business', 'organization'],
    tiktok: ['business'],
    whatsapp: ['business'],
    google_business: ['business', 'organization'],
    youtube: ['business', 'creator', 'organization'],
  };
  return allowed[provider].includes(accountType);
}

/** Evaluate a proposed action without reading state or performing an API call. */
export function evaluateMessagingPolicy(input: MessagingPolicyInput): MessagingPolicyDecision {
  if (!(MESSAGING_PROVIDERS as readonly unknown[]).includes(input?.provider)) {
    return decision(false, MESSAGING_POLICY_REASON.INVALID_PROVIDER);
  }
  if (!(['draft', 'reply', 'template', 'post'] as readonly unknown[]).includes(input?.action)) {
    return decision(false, MESSAGING_POLICY_REASON.UNSUPPORTED_ACTION);
  }
  if (!(['human', 'ai'] as readonly unknown[]).includes(input?.actor)) {
    return decision(false, MESSAGING_POLICY_REASON.INVALID_ACTOR);
  }
  if (!(['business', 'creator', 'page', 'organization', 'personal', 'unknown'] as readonly unknown[])
    .includes(input?.accountType)) {
    return decision(false, MESSAGING_POLICY_REASON.INVALID_ACCOUNT_TYPE);
  }
  for (const value of [
    input.optedOut,
    input.consent,
    input.approvedTemplate,
    input.explicitApproval,
    input.businessAuthorized,
  ]) {
    if (typeof value !== 'boolean') return decision(false, MESSAGING_POLICY_REASON.INVALID_INPUT);
  }
  if (input.providerEligibility !== undefined && typeof input.providerEligibility !== 'boolean') {
    return decision(false, MESSAGING_POLICY_REASON.INVALID_INPUT);
  }
  if (input.nonPromotional !== undefined && typeof input.nonPromotional !== 'boolean') {
    return decision(false, MESSAGING_POLICY_REASON.INVALID_INPUT);
  }

  // The policy boundary owns the clock. Webhook/request payloads must not be
  // able to backdate "now" to reopen a provider reply window.
  const now = Date.now();

  let inbound: number | null = null;
  if (input.lastInboundAt !== undefined && input.lastInboundAt !== null) {
    inbound = timestamp(input.lastInboundAt);
    if (!Number.isFinite(inbound)) {
      return decision(false, MESSAGING_POLICY_REASON.INVALID_INBOUND_TIMESTAMP);
    }
    if (inbound > now) {
      return decision(false, MESSAGING_POLICY_REASON.FUTURE_INBOUND_TIMESTAMP);
    }
  }

  if (input.accountType === 'personal') {
    return decision(false, MESSAGING_POLICY_REASON.PERSONAL_ACCOUNT_PROHIBITED);
  }
  if (input.accountType === 'unknown' || !input.businessAuthorized) {
    return decision(false, MESSAGING_POLICY_REASON.BUSINESS_AUTHORIZATION_REQUIRED);
  }
  if (!validProviderAccountType(input.provider, input.accountType)) {
    return decision(false, MESSAGING_POLICY_REASON.PROVIDER_ACCOUNT_TYPE_REQUIRED);
  }
  if (input.optedOut) {
    return decision(false, MESSAGING_POLICY_REASON.OPTED_OUT);
  }
  if (!input.consent) {
    return decision(false, MESSAGING_POLICY_REASON.CONSENT_REQUIRED);
  }

  // Drafting is local-only. Every draft remains blocked from transmission until
  // an independently evaluated outbound action receives human approval.
  if (input.action === 'draft') {
    return decision(true, MESSAGING_POLICY_REASON.DRAFT_ALLOWED, { humanApproval: true });
  }

  if ((input.provider === 'zalo' || input.provider === 'tiktok') && input.providerEligibility !== true) {
    return decision(false, MESSAGING_POLICY_REASON.PROVIDER_ELIGIBILITY_REQUIRED);
  }

  if (input.provider === 'google_business') {
    return evaluateGoogleBusiness(input);
  }
  if (input.provider === 'youtube') {
    return evaluateYouTube(input);
  }

  // Publishing has provider-specific UX, disclosure and review rules. It is
  // outside the current Revenue Inbox guard and must fail closed.
  if (input.action === 'post') return decision(false, MESSAGING_POLICY_REASON.UNSUPPORTED_ACTION);

  if (input.action !== 'reply' && input.action !== 'template') {
    return decision(false, MESSAGING_POLICY_REASON.UNSUPPORTED_ACTION);
  }
  if (inbound === null) {
    if (input.provider === 'whatsapp' && input.action === 'template') {
      if (!input.approvedTemplate) {
        return decision(false, MESSAGING_POLICY_REASON.APPROVED_TEMPLATE_REQUIRED, {
          needsTemplate: true,
        });
      }
      const approval = input.actor === 'ai' ? requiresExplicitHumanApproval(input) : null;
      return approval ?? decision(true, MESSAGING_POLICY_REASON.WHATSAPP_TEMPLATE_ALLOWED);
    }
    return decision(false, MESSAGING_POLICY_REASON.INBOUND_CONTEXT_REQUIRED);
  }

  const age = now - inbound;
  if (age <= DAY_MS) {
    if (input.action === 'template' && !input.approvedTemplate) {
      return decision(false, MESSAGING_POLICY_REASON.APPROVED_TEMPLATE_REQUIRED, {
        needsTemplate: true,
      });
    }
    if (input.actor === 'ai') {
      const approval = requiresExplicitHumanApproval(input);
      if (approval) return approval;
    }
    return decision(true, MESSAGING_POLICY_REASON.ALLOWED_WITHIN_24H);
  }

  if (
    input.provider === 'instagram'
    && age <= INSTAGRAM_HUMAN_EXTENSION_MS
    && input.action === 'reply'
    && input.actor === 'human'
    && input.nonPromotional === true
  ) {
    return decision(true, MESSAGING_POLICY_REASON.INSTAGRAM_HUMAN_EXTENSION_ALLOWED);
  }

  if (input.provider === 'whatsapp') {
    if (input.action !== 'template' || !input.approvedTemplate) {
      return decision(false, MESSAGING_POLICY_REASON.APPROVED_TEMPLATE_REQUIRED, {
        needsTemplate: true,
      });
    }
    if (input.actor === 'ai') {
      const approval = requiresExplicitHumanApproval(input);
      if (approval) return approval;
    }
    return decision(true, MESSAGING_POLICY_REASON.WHATSAPP_TEMPLATE_ALLOWED);
  }

  return decision(false, MESSAGING_POLICY_REASON.REPLY_WINDOW_EXPIRED);
}
