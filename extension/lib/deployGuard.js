/** Anything that is not clearly a sandbox or scratch org counts as production. */
export function orgKind(org) {
  if (!org) return "";
  if (/\.scratch\./i.test(org.instanceUrl || "")) return "Scratch";
  if (typeof org.isSandbox === "boolean") return org.isSandbox ? "Sandbox" : "Production";
  if (/\.sandbox\./i.test(org.instanceUrl || "")) return "Sandbox";
  return "Production";
}

export function productionPhrase(org) {
  // Two orgs with the same name: typing it would not prove which one is meant.
  if (org?.sharedName && org.domain) return org.domain;
  return String(org?.name || org?.label || "").trim();
}

export function productionPhraseMatches(org, typed) {
  const tidy = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  const want = tidy(productionPhrase(org));
  return Boolean(want) && tidy(typed) === want;
}

/** Salesforce only quick deploys a validation that ran Apex tests, all passing, in the last 10 days. */
export const QUICK_DEPLOY_MAX_AGE_MS = 10 * 24 * 60 * 60 * 1000;

export function canQuickDeploy(validation, now = Date.now()) {
  return Boolean(
    validation?.ok
      && validation.validationId
      && !validation.refused
      && Number(validation.testsCompleted) > 0
      && !Number(validation.testErrors)
      && now - Number(validation.at || 0) < QUICK_DEPLOY_MAX_AGE_MS
  );
}
