/**
 * First-party Omni products that may be granted a project. Each declares the
 * audience a member token it relays must carry (the product's own API, so a
 * token minted for any other service is refused) and the Gatekeeper service
 * user its tasks and comments are authored by
 */

export interface FirstPartyProduct {
  id: string;
  /** Display name shown in project settings */
  name: string;
  /** The only `aud` a member token relayed by this product is accepted with */
  memberTokenAudience: string;
  /** Gatekeeper service user the product's tasks are authored by */
  serviceUser: {
    /** Pinned Gatekeeper `sub` (gatekeeper-app's service-user seed) */
    identityProviderId: string;
    name: string;
    email: string;
  };
}

export const FIRST_PARTY_PRODUCTS: Record<string, FirstPartyProduct> = {
  halcyon: {
    id: "halcyon",
    name: "Halcyon",
    memberTokenAudience: "https://api.halcyon.omni.dev",
    serviceUser: {
      identityProviderId: "02ee38fc-a0c9-4804-b931-535e72bee6fb",
      name: "Halcyon",
      email: "halcyon-forge@omni.dev",
    },
  },
};

/** A registered product by id, or null */
export const firstPartyProduct = (id: string): FirstPartyProduct | null =>
  Object.hasOwn(FIRST_PARTY_PRODUCTS, id)
    ? (FIRST_PARTY_PRODUCTS[id] ?? null)
    : null;
