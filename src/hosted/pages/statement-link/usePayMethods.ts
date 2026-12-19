import { useEffect, useRef } from 'react';
import { api, type Schemas } from '../../api/client';
import { isHttps, type PayAction, type PayEvent, type PayMethodName } from './payRules';

/** The page's beacon: the server records it; a failure never reaches the person. */
function beacon(body: PayEvent) {
  void api.statementPayEvent(body).catch(() => {});
}

/** The jump button's and the section's shared state: whether anything is shown, and the beacon (opened once, then each use). */
export function usePayMethods(token: string, pay: Schemas['LiveStatement']['pay']) {
  const methods = (pay?.methods ?? []).filter((m) => m.kind !== 'PAY_LINK' || isHttps(m.url));
  const has = methods.length > 0;
  const sent = useRef(false);
  useEffect(() => {
    if (!has || sent.current) return;
    sent.current = true;
    beacon({ token, event: 'opened' });
  }, [has, token]);
  const used = (method: PayMethodName, action: PayAction) => beacon({ token, event: 'used', method, action });
  return { methods, has, used };
}

