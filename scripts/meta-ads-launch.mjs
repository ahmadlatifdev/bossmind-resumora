#!/usr/bin/env node
/**
 * Offline Meta ads launch readiness (no live publish, no payment).
 * Validates the single Canada Sales/Purchase campaign, assets, proposed
 * startup funding (CA$10 max), proposed 40/50/10/0 split simulation, and
 * Google Display Pay-for-Conversions readiness. All campaigns stay PAUSED.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const metaCampaign = require('../functions/lib/metaCampaign.js');
const { evaluateStartupFunding, buildMetaStartupProposal } = require('../functions/lib/metaStartupFunding.js');
const { simulateProposedAllocation } = require('../functions/lib/advertisingAllocation.js');
const { assessGoogleDisplayPfcEligibility } = require('../functions/lib/googleDisplayPfc.js');
const { getMetaAdsConfig } = require('../functions/lib/metaAdsClient.js');

const config = metaCampaign.getDefaultMetaCampaignConfig();
const validation = metaCampaign.validateMetaCampaignConfig(config);
const missingAssets = [];
for (const ad of config.ads) {
  for (const key of ['verticalVideo', 'beforeAfterSquare', 'beforeAfterVertical']) {
    const p = ad.assets && ad.assets[key] && ad.assets[key].path;
    if (!p || !existsSync(p)) missingAssets.push(`${ad.id}:${key}:${p || 'missing'}`);
  }
}
const plan = metaCampaign.buildMetaCampaignPlan(config, {
  promo: { active: true, times_redeemed: 0, max_redemptions: 20, coupon_valid: true },
  nowMs: Date.now(),
});
const proposal = buildMetaStartupProposal();
const startup = evaluateStartupFunding({ startup: proposal, metaAccount: null, fxUsdCad: 0 });
const allocationAtGlobalCeiling = simulateProposedAllocation({
  ceilingUsd: 10,
  fxUsdCad: 0,
  activeSplit: { google: 0.4, meta: 0.35, linkedin: 0.25, tiktok: 0 },
});
const pfc = assessGoogleDisplayPfcEligibility({
  conversionHistory: { verifiedWithGoogle: false },
  accountEligibility: { verifiedWithGoogle: false, eligible: false, payForConversionsBillingAvailable: false },
  campaign: { type: 'DISPLAY', biddingStrategy: 'TARGET_CPA', payForConversions: false, sharedBudget: false, portfolioBidStrategy: false },
  conversionAction: { category: 'PURCHASE', verifiedWithGoogle: false },
  financials: { verifiedNetRevenueUsd: 0, purchases: 0, availableAdvertisingFundsUsd: 0 },
  safetyHoldActive: true,
  fundingConfirmed: false,
  ownerApproved: false,
  campaignApproved: false,
});
const metaConfig = getMetaAdsConfig(process.env);

console.log('=== Meta campaign offline readiness (PAUSED; no publish/payment) ===');
console.log(`campaign: ${plan.campaign.name} objective=${plan.campaign.objective} conversion=${plan.campaign.conversionEvent} geo=${plan.campaign.geo}`);
console.log(`languages: ${plan.creatives.map((c) => c.language).join('/')} placements: facebook+instagram feed/story/reels sharedBudget=${plan.campaign.sharedBudget}`);
console.log(`promotion: LAUNCH20 active (simulation) status=${plan.campaign.status} willPublish=${plan.willPublish}`);
console.log(`validation: ${validation.ok ? 'OK' : 'FAILED'} errors=${validation.errors.length}`);
if (!validation.ok) console.log('errors:', validation.errors.join('; '));
console.log(`assets: ${missingAssets.length ? 'MISSING ' + missingAssets.join(', ') : 'all 9 present'}`);
console.log(`credentials: META_ADS_ACCESS_TOKEN=${metaConfig.missing.includes('META_ADS_ACCESS_TOKEN') ? 'MISSING' : 'present'} META_AD_ACCOUNT_ID=${metaConfig.missing.includes('META_AD_ACCOUNT_ID') ? 'MISSING' : 'present'} apiVersion=${metaConfig.apiVersion}`);
console.log(`startup funding: status=${startup.status} proposedMax=CA$${startup.proposedMaxDepositCad} available=CA$${startup.availableCad} accountVerified=${startup.accountVerified} ownerApproved=${startup.ownerApproved} autoRenew=${startup.autoRenew} autoRecharge=${startup.autoRecharge} personalIsRevenue=${startup.personalFundingIsBusinessRevenue}`);
console.log(`minimum viable campaign: ${startup.minimumViableCampaignCad === null ? 'UNVERIFIED (needs authorized Meta account min budget)' : `CA$${startup.minimumViableCampaignCad}`} requiredAdditionalApproval=${startup.requiredAdditionalApprovalCad ?? 'none'}`);
console.log(`proposed split simulation (not activated): Google ${allocationAtGlobalCeiling.effectiveAllocationUsd.google} / Meta ${allocationAtGlobalCeiling.effectiveAllocationUsd.meta} / LinkedIn ${allocationAtGlobalCeiling.effectiveAllocationUsd.linkedin} / TikTok ${allocationAtGlobalCeiling.effectiveAllocationUsd.tiktok} at ceiling $${allocationAtGlobalCeiling.ceilingUsd}; metaMinSatisfied=${allocationAtGlobalCeiling.metaMinimumSatisfied}; ceilingUnchanged=${allocationAtGlobalCeiling.ceilingUnchanged}`);
console.log(`Google Display PFC: status=${pfc.status} billing=${pfc.billingMode} genuineOnly=${pfc.genuinePayForConversionsOnly} reasons=${pfc.reasons.join(',')}`);
console.log('No campaign was published, no payment was made, no budget was increased.');
if (!validation.ok || missingAssets.length) process.exit(1);
