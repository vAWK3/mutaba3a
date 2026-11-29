import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { api, type Me } from '../api/client';
import { ME_KEY, useMe } from '../session/me';
import { RowGroup, RowSwitch } from './YouRows';

/**
 * MUT-787 (ADR-363): You › Account's business switch, the person's own `roles.business`. It shows what /v1/me says and,
 * once saved, puts the server's answer into /v1/me so every surface that reads the role sees it at once. Hidden on an
 * API older than the roles (no `roles` on /v1/me). The accountant role is the operator's and never shows here.
 */
export function BusinessRoleSwitchRow() {
  const t = useT();
  const me = useMe();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (business: boolean) => api.setBusinessRole(business),
    onMutate: () => queryClient.cancelQueries({ queryKey: ME_KEY }),
    onSuccess: (roles) => {
      queryClient.setQueryData<Me>(ME_KEY, (current) => (current ? { ...current, user: { ...current.user, roles } } : current));
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const roles = me.user.roles as Me['user']['roles'] | undefined;
  if (!roles) return null;
  const on = change.isPending ? change.variables : roles.business;
  return (
    <RowGroup>
      <RowSwitch label={t('hosted.businessRole.row')} on={on} busy={change.isPending} onToggle={() => change.mutate(!on)} />
      {change.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.businessRole.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
