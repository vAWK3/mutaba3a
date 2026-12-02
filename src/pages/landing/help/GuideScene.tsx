import type { ComponentType } from 'react';
import type { SceneArtProps } from '../../../components/illustrations/generated/types';
import { GuideTaxHeroScene } from '../../../components/illustrations/generated/GuideTaxHeroScene';
import { GuideTaxHeroRtlScene } from '../../../components/illustrations/generated/GuideTaxHeroRtlScene';
import { GuideTax1Scene } from '../../../components/illustrations/generated/GuideTax1Scene';
import { GuideTax1RtlScene } from '../../../components/illustrations/generated/GuideTax1RtlScene';
import { GuideTax2Scene } from '../../../components/illustrations/generated/GuideTax2Scene';
import { GuideTax2RtlScene } from '../../../components/illustrations/generated/GuideTax2RtlScene';
import { GuideTax3Scene } from '../../../components/illustrations/generated/GuideTax3Scene';
import { GuideTax3RtlScene } from '../../../components/illustrations/generated/GuideTax3RtlScene';
import { GuideTax4Scene } from '../../../components/illustrations/generated/GuideTax4Scene';
import { GuideTax4RtlScene } from '../../../components/illustrations/generated/GuideTax4RtlScene';
import { GuideInvoiceHeroScene } from '../../../components/illustrations/generated/GuideInvoiceHeroScene';
import { GuideInvoiceHeroRtlScene } from '../../../components/illustrations/generated/GuideInvoiceHeroRtlScene';
import { GuideInvoice1Scene } from '../../../components/illustrations/generated/GuideInvoice1Scene';
import { GuideInvoice1RtlScene } from '../../../components/illustrations/generated/GuideInvoice1RtlScene';
import { GuideInvoice2Scene } from '../../../components/illustrations/generated/GuideInvoice2Scene';
import { GuideInvoice3Scene } from '../../../components/illustrations/generated/GuideInvoice3Scene';
import { GuideInvoice3RtlScene } from '../../../components/illustrations/generated/GuideInvoice3RtlScene';
import { GuideInvoice4Scene } from '../../../components/illustrations/generated/GuideInvoice4Scene';
import { GuideInvoice4RtlScene } from '../../../components/illustrations/generated/GuideInvoice4RtlScene';
import { GuideAccountantHeroScene } from '../../../components/illustrations/generated/GuideAccountantHeroScene';
import { GuideAccountantHeroRtlScene } from '../../../components/illustrations/generated/GuideAccountantHeroRtlScene';
import { GuideAccountant1Scene } from '../../../components/illustrations/generated/GuideAccountant1Scene';
import { GuideAccountant1RtlScene } from '../../../components/illustrations/generated/GuideAccountant1RtlScene';
import { GuideAccountant2Scene } from '../../../components/illustrations/generated/GuideAccountant2Scene';
import { GuideAccountant2RtlScene } from '../../../components/illustrations/generated/GuideAccountant2RtlScene';
import { GuideAccountant3Scene } from '../../../components/illustrations/generated/GuideAccountant3Scene';
import { GuideAccountant3RtlScene } from '../../../components/illustrations/generated/GuideAccountant3RtlScene';
import { directionOf } from '../seo/languages';
import { useHelpLanguage } from './HelpShell';

/**
 * MUT-678: the guides' delivered art (MUT-674, Claude Design) on the website's how-to pages. Imported by name, like
 * `HelpScene`, so the help chunk carries these scenes and not the portal's whole scene map (and nothing from
 * `src/hosted`). A guide scene without an entry here shows nothing; `guideScenes.test.mjs` fails the build first.
 * Arabic and Hebrew draw the `-rtl` file where one exists. Decoration only.
 */
type Pair = readonly [ComponentType<SceneArtProps>, ComponentType<SceneArtProps>];

export const GUIDE_SCENES: Readonly<Record<string, Pair>> = {
  'guide-tax-hero': [GuideTaxHeroScene, GuideTaxHeroRtlScene],
  'guide-tax-1': [GuideTax1Scene, GuideTax1RtlScene],
  'guide-tax-2': [GuideTax2Scene, GuideTax2RtlScene],
  'guide-tax-3': [GuideTax3Scene, GuideTax3RtlScene],
  'guide-tax-4': [GuideTax4Scene, GuideTax4RtlScene],
  'guide-invoice-hero': [GuideInvoiceHeroScene, GuideInvoiceHeroRtlScene],
  'guide-invoice-1': [GuideInvoice1Scene, GuideInvoice1RtlScene],
  'guide-invoice-2': [GuideInvoice2Scene, GuideInvoice2Scene],
  'guide-invoice-3': [GuideInvoice3Scene, GuideInvoice3RtlScene],
  'guide-invoice-4': [GuideInvoice4Scene, GuideInvoice4RtlScene],
  'guide-accountant-hero': [GuideAccountantHeroScene, GuideAccountantHeroRtlScene],
  'guide-accountant-1': [GuideAccountant1Scene, GuideAccountant1RtlScene],
  'guide-accountant-2': [GuideAccountant2Scene, GuideAccountant2RtlScene],
  'guide-accountant-3': [GuideAccountant3Scene, GuideAccountant3RtlScene],
};

export function GuideScene({ name, size, className }: { name: string; size: number; className?: string }) {
  const rtl = directionOf(useHelpLanguage()) === 'rtl';
  const pair = GUIDE_SCENES[name];
  if (!pair) return null;
  const Art = pair[rtl ? 1 : 0];
  return (
    <span className={`help-scene${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Art size={size} />
    </span>
  );
}
