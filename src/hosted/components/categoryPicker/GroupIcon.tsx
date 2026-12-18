import type { ComponentType } from 'react';
import { AnimalsIcon, BoxesIcon, BoxesRtlIcon, BriefcaseIcon, DevicesIcon, EmployeesIcon, FeesIcon, FeesRtlIcon, MegaphoneIcon, MegaphoneRtlIcon, TagIcon, ToolsIcon, TruckIcon, TruckRtlIcon, WorkplaceIcon } from '../../../components/icons/generated';
import type { IconProps } from '../../../components/icons/generated/types';
import { useDirection } from '../../../lib/i18n/core';

/** MUT-2138: a group header's icon, by the key the server sends (`icon`); the drawings that point sideways have a right-to-left twin. */
const ICONS: Record<string, { ltr: ComponentType<IconProps>; rtl?: ComponentType<IconProps> }> = {
  workplace: { ltr: WorkplaceIcon },
  employees: { ltr: EmployeesIcon },
  truck: { ltr: TruckIcon, rtl: TruckRtlIcon },
  devices: { ltr: DevicesIcon },
  fees: { ltr: FeesIcon, rtl: FeesRtlIcon },
  megaphone: { ltr: MegaphoneIcon, rtl: MegaphoneRtlIcon },
  boxes: { ltr: BoxesIcon, rtl: BoxesRtlIcon },
  briefcase: { ltr: BriefcaseIcon },
  animals: { ltr: AnimalsIcon },
  tools: { ltr: ToolsIcon },
  tag: { ltr: TagIcon },
};

export function GroupIcon({ name }: { name: string }) {
  const dir = useDirection();
  const entry = ICONS[name];
  if (!entry) return null;
  const Icon = dir === 'rtl' ? (entry.rtl ?? entry.ltr) : entry.ltr;
  return (
    <span aria-hidden="true" className="hp-group-icon">
      <Icon size={16} />
    </span>
  );
}
