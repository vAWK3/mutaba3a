import type { HelpLanguage } from '../../../content/help/types.ts';

/**
 * MUT-2020, 2021, 2022: the website's tools, feature pages and blog posts as content, so adding one is adding an
 * entry (the registry, sitemap, hreflang and prerender follow, as for the help centre). Pure.
 */

export type SiteText = Readonly<Record<HelpLanguage, string>>;
export type SiteSteps = Readonly<Record<HelpLanguage, readonly [string, string, string]>>;

export const TOOL_SLUGS = ['vat-calculator', 'payment-due-date'] as const;
export type ToolSlug = (typeof TOOL_SLUGS)[number];
/** The `tool` property of the landing_tool_* events. */
export const TOOL_EVENT_NAME: Readonly<Record<ToolSlug, 'vat' | 'due_date'>> = { 'vat-calculator': 'vat', 'payment-due-date': 'due_date' };

/**
 * The production flags that are on today (config in server/infrastructure/terraform/production.tfvars). A feature page
 * whose `flag` is not listed here is not built (MUT-2021: nothing unbuilt is described). Update at each release,
 * with docs/operations/before-release.md.
 */
export const PRODUCTION_FLAGS_ON: readonly string[] = [];

export interface FeatureContent {
  slug: string;
  /** A flag that must be on in production for the page to ship; none = always available. */
  flag?: string;
  title: SiteText;
  line: SiteText;
  steps: SiteSteps;
  /** A help page (slug) that explains it further, linked when the help centre has it in the page's language. */
  help?: string;
}

export const FEATURES: readonly FeatureContent[] = [
  {
    slug: 'issue-documents',
    title: { ar: 'إصدار المستندات من الهاتف', en: 'Issue documents from your phone', he: 'הפקת מסמכים מהטלפון' },
    line: { ar: 'فاتورة ضريبية، إيصال، فاتورة ضريبية/إيصال.', en: 'Tax invoice, receipt, tax invoice/receipt.', he: 'חשבונית מס, קבלה, חשבונית מס/קבלה.' },
    steps: {
      ar: ['اختر نوع المستند.', 'اختر الزبون وأضف البنود.', 'أصدره وشاركه.'],
      en: ['Pick the document type.', 'Pick the customer and add the lines.', 'Issue it and share it.'],
      he: ['בוחרים את סוג המסמך.', 'בוחרים לקוח ומוסיפים שורות.', 'מפיקים ומשתפים.'],
    },
    help: 'which-document-when',
  },
  {
    slug: 'receipts-by-sharing',
    title: { ar: 'إيصالات بالمشاركة', en: 'Receipts by sharing', he: 'קבלות בשיתוף' },
    line: { ar: 'من واتساب أو الصور، دفعة واحدة.', en: 'From WhatsApp or Photos, many at once.', he: 'מוואטסאפ או מהתמונות, כמה בבת אחת.' },
    steps: {
      ar: ['افتح الإيصال في واتساب أو الصور.', 'شاركه إلى متابعة.', 'راجع المصروف الذي امتلأ.'],
      en: ['Open the receipt in WhatsApp or Photos.', 'Share it to MTB3A.', 'Check the expense that filled in.'],
      he: ['פותחים את הקבלה בוואטסאפ או בתמונות.', 'משתפים ל-MTB3A.', 'בודקים את ההוצאה שהתמלאה.'],
    },
  },
  {
    slug: 'receipts-from-email',
    title: { ar: 'إيصالات من البريد', en: 'Receipts from your email', he: 'קבלות מהמייל' },
    line: { ar: 'حوِّل الرسالة إلى عنوانك في متابعة.', en: 'Forward the mail to your MTB3A address.', he: 'מעבירים את המייל לכתובת שלכם ב-MTB3A.' },
    steps: {
      ar: ['انسخ عنوانك في متابعة.', 'حوِّل رسالة الإيصال إليه.', 'يظهر المصروف للمراجعة.'],
      en: ['Copy your MTB3A address.', 'Forward the receipt mail to it.', 'The expense appears for review.'],
      he: ['מעתיקים את הכתובת שלכם ב-MTB3A.', 'מעבירים אליה את מייל הקבלה.', 'ההוצאה מופיעה לבדיקה.'],
    },
    help: 'forward-receipts-by-email',
  },
  {
    slug: 'customer-statement',
    title: { ar: 'كشف حساب لزبونك', en: 'A statement for your customer', he: 'דף חשבון ללקוח' },
    line: { ar: 'رابط واحد يرى فيه زبونك ما عليه.', en: 'One link where your customer sees what is open.', he: 'קישור אחד שבו הלקוח רואה מה פתוח.' },
    steps: {
      ar: ['افتح صفحة الزبون.', 'شارك رابط كشف الحساب.', 'يرى ما عليه ويدفع.'],
      en: ['Open the customer.', 'Share the statement link.', 'They see what is open and pay.'],
      he: ['פותחים את הלקוח.', 'משתפים את הקישור לדף החשבון.', 'הלקוח רואה מה פתוח ומשלם.'],
    },
  },
  {
    slug: 'your-accountant',
    title: { ar: 'محاسبك يرى ما يحتاجه', en: 'Your accountant sees what they need', he: 'רואה החשבון רואה מה שצריך' },
    line: { ar: 'دعوة واحدة، دون إرسال ملفات.', en: 'One invite, no files to send.', he: 'הזמנה אחת, בלי לשלוח קבצים.' },
    steps: {
      ar: ['افتح ملفك التجاري.', 'ادعُ محاسبك ببريده.', 'يرى سجلاتك دون ملفات.'],
      en: ['Open your profile.', 'Invite your accountant by email.', 'They see your records, no files.'],
      he: ['פותחים את הפרופיל.', 'מזמינים את רואה החשבון במייל.', 'הוא רואה את הרשומות, בלי קבצים.'],
    },
    help: 'keep-receipts-for-your-accountant',
  },
  {
    slug: 'cheques',
    flag: 'cheques',
    title: { ar: 'الشيكات', en: 'Cheques', he: 'שיקים' },
    line: { ar: 'من الاستلام إلى الإيداع والصرف.', en: 'From received to deposited and cleared.', he: 'מקבלה דרך הפקדה ועד פירעון.' },
    steps: {
      ar: ['سجّل الشيك عند استلامه.', 'علّمه مودَعًا.', 'علّمه مصروفًا عند صرفه.'],
      en: ['Record the cheque when it arrives.', 'Mark it deposited.', 'Mark it cleared.'],
      he: ['רושמים את השיק כשהוא מתקבל.', 'מסמנים כהופקד.', 'מסמנים כנפרע.'],
    },
  },
  {
    slug: 'expense-from-bank-text',
    title: { ar: 'مصروف من رسالة البنك', en: 'Expenses from bank texts', he: 'הוצאה מהודעת הבנק' },
    line: { ar: 'الصق رسالة البطاقة، يُملأ المصروف.', en: 'Paste the card text, the expense fills in.', he: 'מדביקים את הודעת הכרטיס, וההוצאה מתמלאת.' },
    steps: {
      ar: ['انسخ رسالة البنك.', 'الصقها في متابعة.', 'راجع المصروف واحفظه.'],
      en: ['Copy the bank text.', 'Paste it into MTB3A.', 'Check the expense and save.'],
      he: ['מעתיקים את הודעת הבנק.', 'מדביקים ב-MTB3A.', 'בודקים את ההוצאה ושומרים.'],
    },
    help: 'log-expense-from-bank-text',
  },
];

/** The feature pages that ship: those with no flag, or whose flag is on in production. */
export function liveFeatures(flagsOn: readonly string[] = PRODUCTION_FLAGS_ON): FeatureContent[] {
  return FEATURES.filter((feature) => !feature.flag || flagsOn.includes(feature.flag));
}

export interface PostContent {
  slug: string;
  title: SiteText;
  lead: SiteText;
  /** YYYY-MM-DD. */
  publishedOn: string;
  /** The tool the post embeds, when it has one. */
  tool?: ToolSlug;
  /** The accountant who reviewed it; a post without one is not published (MUT-2022: no anonymous tax claims). */
  reviewer: { name: string; role: SiteText } | null;
  lastReviewedOn: string | null;
}

/** Drafts: written, waiting for the pilot accountant's name and review date (MUT-2022). */
export const POSTS: readonly PostContent[] = [
  {
    slug: 'end-of-month-60',
    title: { ar: 'جاري+60: متى يُدفع المبلغ؟', en: 'End of month + 60: when is it paid?', he: 'שוטף+60: מתי משלמים?' },
    lead: {
      ar: 'جاري+60 يعني 60 يومًا تبدأ من آخر يوم في شهر الفاتورة.',
      en: 'End of month + 60 means 60 days counted from the last day of the invoice month.',
      he: 'שוטף+60 הוא 60 ימים שנספרים מהיום האחרון בחודש החשבונית.',
    },
    publishedOn: '2026-12-14',
    tool: 'payment-due-date',
    reviewer: null,
    lastReviewedOn: null,
  },
  {
    slug: 'vat-18',
    title: { ar: 'ضريبة القيمة المضافة 18%: كيف تحسبها', en: 'VAT at 18%: how to work it out', he: 'מע״מ 18%: איך מחשבים' },
    lead: {
      ar: 'من مبلغ قبل الضريبة تضرب في 18%، ومن مبلغ شامل تقسم على 1.18.',
      en: 'From a pre-VAT amount multiply by 18%; from an inclusive amount divide by 1.18.',
      he: 'מסכום לפני מע״מ מכפילים ב-18%; מסכום כולל מחלקים ב-1.18.',
    },
    publishedOn: '2026-12-03',
    tool: 'vat-calculator',
    reviewer: null,
    lastReviewedOn: null,
  },
];

/** The posts that ship: only those with a named reviewer and a review date. */
export function publishedPosts(posts: readonly PostContent[] = POSTS): PostContent[] {
  return posts.filter((post) => post.reviewer !== null && post.lastReviewedOn !== null);
}
