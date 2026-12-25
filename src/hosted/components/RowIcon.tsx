import type { ComponentType } from 'react';
import type { IconProps } from '../../components/icons/generated/types';

/** MUT-2620: a Settings row's mark, always one of the product's own icons; the row's label says what it is. */
export function RowIcon({ icon: Icon }: { icon: ComponentType<IconProps> }) {
  return (
    <span className="hp-you-row-icon" aria-hidden="true">
      <Icon size={22} />
    </span>
  );
}
