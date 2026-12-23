/**
 * MUT-593 (ADR-254): the OpenAPI `security` a route declares to say who may call it. A person signed in to the portal
 * or the phone; and, for a route Malafat may call as that person, `delegated` too (default refuse: a route that
 * doesn't list it is closed to Malafat's token, and the published contract is the list).
 */
export const PERSON = [{ session: [] }, { deviceSession: [] }];

export const PERSON_OR_MALAFAT = [{ session: [] }, { deviceSession: [] }, { delegated: [] }];

/** MUT-1176: a partner app's paired device, and nothing else. */
export const DEVICE_ONLY = [{ issuingDevice: [] }];

/**
 * MUT-717 (ADR-367): a read Malafat's key may also make, on the firm its integration is connected to (the route checks
 * that; a key on any other profile is refused). Writes never take this.
 */
export const PERSON_OR_MALAFAT_KEY_READ = [...PERSON_OR_MALAFAT, { apiKey: [] }];
