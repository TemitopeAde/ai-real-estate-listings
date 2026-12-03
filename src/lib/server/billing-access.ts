import { appInstances } from "@wix/app-management";
import { auth } from "@wix/essentials";
import { resolveBillingAccess } from "../billing-access";
import { isDevelopmentEnvironment } from "./environment";

const FULL_ACCESS_EMAIL_DOMAIN = "@wix.com";
const LOOKUP_ATTEMPTS = 3;
const RETRY_DELAY_MS = 250;

type BillingAccess = ReturnType<typeof resolveBillingAccess>;

function hasFullAccessOwner(site: unknown): boolean {
  const ownerInfo = site && typeof site === "object" ? (site as { ownerInfo?: { email?: unknown } }).ownerInfo : undefined;
  const email = typeof ownerInfo?.email === "string" ? ownerInfo.email.trim().toLowerCase() : "";
  return email.endsWith(FULL_ACCESS_EMAIL_DOMAIN);
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function lookupAppInstance() {
  let lastError: unknown;
  for (let attempt = 1; attempt <= LOOKUP_ATTEMPTS; attempt += 1) {
    try {
      return await auth.elevate(appInstances.getAppInstance)();
    } catch (error) {
      lastError = error;
      if (attempt < LOOKUP_ATTEMPTS) await delay(RETRY_DELAY_MS * attempt);
    }
  }
  throw lastError;
}

export async function getBillingAccess(): Promise<BillingAccess> {
  if (isDevelopmentEnvironment()) {
    return {
      ...resolveBillingAccess(),
      planId: "business" as const,
      accessStatus: "paid" as const,
      hasAccess: true,
      isTrial: false,
      canStartTrial: false,
    };
  }

  try {
    const response = await lookupAppInstance();
    let access = resolveBillingAccess(response.instance);
    // Sites owned by Wix staff (e.g. App Market reviewers) get every Business feature.
    if (hasFullAccessOwner(response.site)) {
      access = { ...access, planId: "business", accessStatus: "paid", hasAccess: true, canStartTrial: false };
    }
    if (!access.hasAccess) {
      console.warn("App instance resolved without plan access.", {
        accessStatus: access.accessStatus,
        isFree: response.instance?.isFree,
        packageName: response.instance?.billing?.packageName,
        hasInstanceId: Boolean(response.instance?.instanceId),
      });
    }
    return access;
  } catch (error) {
    console.error("Unable to resolve app billing entitlement.", error);
    return resolveBillingAccess();
  }
}
