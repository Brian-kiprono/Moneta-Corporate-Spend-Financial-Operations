export type SubscriptionTier = 'FREE' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';

export interface PlanEntitlements {
  tier: SubscriptionTier;
  name: string;
  audience: string;
  monthlyPriceUsd: number | null;
  maxMembers: number;
  maxWorkflows: number;
  storageLimitMb: number;
  auditRetentionDays: number;
  advancedReporting: boolean;
  multiEntity: boolean;
  customIntegrations: boolean;
}

export const SUBSCRIPTION_PLANS: Record<SubscriptionTier, PlanEntitlements> = {
  FREE: {
    tier: 'FREE',
    name: 'Free',
    audience: 'For early evaluation',
    monthlyPriceUsd: 0,
    maxMembers: 5,
    maxWorkflows: 1,
    storageLimitMb: 250,
    auditRetentionDays: 30,
    advancedReporting: false,
    multiEntity: false,
    customIntegrations: false,
  },
  STARTER: {
    tier: 'STARTER',
    name: 'Starter',
    audience: 'For early-stage teams',
    monthlyPriceUsd: 149,
    maxMembers: 25,
    maxWorkflows: 5,
    storageLimitMb: 5120,
    auditRetentionDays: 180,
    advancedReporting: true,
    multiEntity: false,
    customIntegrations: false,
  },
  BUSINESS: {
    tier: 'BUSINESS',
    name: 'Business',
    audience: 'For scaling operations',
    monthlyPriceUsd: 499,
    maxMembers: 150,
    maxWorkflows: 25,
    storageLimitMb: 51200,
    auditRetentionDays: 730,
    advancedReporting: true,
    multiEntity: true,
    customIntegrations: true,
  },
  ENTERPRISE: {
    tier: 'ENTERPRISE',
    name: 'Enterprise',
    audience: 'For multi-entity finance teams',
    monthlyPriceUsd: null,
    maxMembers: 5000,
    maxWorkflows: 500,
    storageLimitMb: 512000,
    auditRetentionDays: 2555,
    advancedReporting: true,
    multiEntity: true,
    customIntegrations: true,
  },
};

export function checkMemberEntitlement(tier: SubscriptionTier, currentMemberCount: number): { allowed: boolean; limit: number } {
  const plan = SUBSCRIPTION_PLANS[tier];
  return {
    allowed: currentMemberCount < plan.maxMembers,
    limit: plan.maxMembers,
  };
}

export function checkWorkflowEntitlement(tier: SubscriptionTier, currentWorkflowCount: number): { allowed: boolean; limit: number } {
  const plan = SUBSCRIPTION_PLANS[tier];
  return {
    allowed: currentWorkflowCount < plan.maxWorkflows,
    limit: plan.maxWorkflows,
  };
}
