/**
 * Read the plan tier from its raw entitlement value. Aether sends values as raw
 * JSON: limits and flags as numbers, only the `tier` key as a string, so a tier
 * is read only from a string naming a known tier
 */

import type { EntitlementValue } from "@omnidotdev/providers";

/** Known plan tiers (anything else resolves to `free`) */
const TIERS = ["free", "pro", "team", "enterprise"] as const;

/** Plan tier */
export type Tier = (typeof TIERS)[number];

const isTier = (value: string): value is Tier =>
  (TIERS as readonly string[]).includes(value);

/** The plan tier named by a `tier` value, `free` for any other shape or name */
export const tierValue = (value: EntitlementValue | undefined): Tier => {
  if (typeof value !== "string") return "free";

  const name = value.trim().toLowerCase();

  return isTier(name) ? name : "free";
};
