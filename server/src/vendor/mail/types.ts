import type { BrandKey, Locale } from '../brand/index.js';

/** A text with values in it: the author's words, and each value with its direction. A plain string is all words. */
export type Filled = Array<{ literal: string } | { value: string; ltr: boolean }>;
export type Words = string | Filled;

export type Block =
  | { type: 'heading' | 'text' | 'note'; text: Words }
  /** The one fact the mail is opened for, under its label. */
  | { type: 'lead'; label: Words; value: Words }
  | { type: 'rows'; rows: Array<{ label: Words; value: Words }> }
  | { type: 'list'; items: Array<{ title: Words; detail?: Words; link?: string }>; more?: number }
  | { type: 'code'; value: string }
  | { type: 'button' | 'link'; label: Words; link: string };

/** The wireframes' types (docs/bar-357). The type decides the footer and the drawing. */
export const MAIL_TYPES = ['code', 'security', 'invite', 'welcome', 'milestone', 'action', 'customer', 'reminder', 'digest', 'receipt', 'unpaid', 'offer'] as const;
export type MailType = (typeof MAIL_TYPES)[number];
/** Nobody can turn these off, so they never carry a way to (docs/bar-357/legal-wording.md). */
export const ESSENTIAL_TYPES: readonly MailType[] = ['code', 'security', 'invite', 'receipt', 'unpaid'];

/** An app with no record in `@barmajiyat/brand`: no signature art, no drawings. */
export interface GuestApp { name: Record<Locale, string>; accent: { light: string; dark?: string | undefined }; logo?: { url: string; width?: number | undefined } | undefined }

export interface MailInput {
  type: MailType;
  /** The sending app. */
  app: BrandKey | GuestApp;
  locale: Locale;
  subject: string;
  preheader?: string | undefined;
  blocks: Block[];
  /** The business whose mail this is: the top of a `customer` mail, which needs it. `logo` is an https picture. */
  business?: { name: string; logo?: string | undefined } | undefined;
  /** A picture in the app's place at the top: an organization's own, on mail to its own people. */
  logo?: { url: string; width?: number | undefined; alt: string } | undefined;
  /** `invite`: who added this address. */
  addedBy?: string | undefined;
  /** The privacy page, on `invite`. Only one that exists. */
  privacy?: string | undefined;
  /** The way out, on optional mail. It must answer a one-click POST. Ignored on `ESSENTIAL_TYPES`. A sent `offer` always has one. */
  stop?: string | undefined;
  /** `customer`: where the reader reports the request (Makhzan). */
  report?: string | undefined;
  /** `offer`: the advertiser's contact address. */
  contact?: string | undefined;
  /** Where the logos and drawings are served from, ending in `/`. */
  assets?: string | undefined;
}

export interface MailOutput {
  /** The subject, with the advertising prefix on an `offer`. */
  subject: string;
  html: string;
  text: string;
  /** One-click unsubscribe, when the mail carries a way out. */
  headers: Record<string, string>;
}
