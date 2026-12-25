/** MUT-434: the query key of the person's connected agents (You › Account › Connect Claude). */
export const OAUTH_GRANTS_KEY = ['oauth', 'grants'] as const;
/** MUT-596: the query key of the apps acting for the person in a firm (You › Account › Connected apps). */
export const CONNECTED_APPS_KEY = ['oauth', 'connected-apps'] as const;
/** MUT-2620: the query key of the apps connected to the person's businesses (the same drawer's second list). */
export const BUSINESS_APPS_KEY = ['oauth', 'business-apps'] as const;
