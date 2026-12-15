import type { ReactNode } from 'react';
import { Badge } from '../../components/ui/Badge';
import type { ChipTone } from '../pages/views/issuedStatus';

/**
 * An issued document's state chip: a `Badge` in its tone, or plain muted words when the state needs no attention
 * (MUT-1975: an open quote's "Until …", Basel's rule that a status chip shows only when something is wrong).
 */
export function StateChip({ tone, children, testId }: { tone: ChipTone; children: ReactNode; testId?: string }) {
  if (tone === 'plain')
    return (
      <span className="hp-muted" data-testid={testId}>
        {children}
      </span>
    );
  return (
    <Badge variant={tone} size="sm" data-testid={testId}>
      {children}
    </Badge>
  );
}
