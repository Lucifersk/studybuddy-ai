export const REFERRAL_CONFIG = {
  attributionDays: 30,
  rewardCredits: 5,
  maxReferrerRewardsPerUtcMonth: 10,
  codeLength: 10,
  profileCreatesPerHour: 5,
  attributionAttemptsPerHour: 20,
  qualificationAttemptsPerHour: 10,
  visitsPerHour: 60,
} as const;

export const REFERRAL_COOKIE = "buddy_referral";
export const REFERRAL_SESSION_COOKIE = "buddy_referral_session";
