/**
 * MUT-2768: the public billing names card networks print, and the processors and words that are not a vendor. Public
 * names only, never anyone's data. A name here is certain: it is saved on the expense in place of the bank's text.
 */
export const KNOWN_BILLING_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bMSBILL\b|\bMSFT\b|^MICROSOFT(?![\p{L}])(?=\s*(?:[#*]|$))/iu, 'Microsoft'],
  [/\bAPPLE\.COM\/BILL\b/iu, 'Apple'],
  [/\bAMZN\b|\bAMAZON\s*(?:MKTPL|MARKETPLACE|PRIME)/iu, 'Amazon'],
  [/\bAWS EMEA\b|\bAMAZON WEB SERVICES\b|\bAMAZON AWS\b/iu, 'Amazon Web Services'],
  [/\bGOOGLE\s*\*\s*ADS/iu, 'Google Ads'],
  [/\bGOOGLE\s*\*\s*(?:GSUITE|WORKSPACE)/iu, 'Google Workspace'],
  [/\bFACEBK\b/iu, 'Meta'],
  [/\bNETFLIX\.COM\b/iu, 'Netflix'],
  [/\bZOOM\.US\b/iu, 'Zoom'],
  [/\bOPENAI\b/iu, 'OpenAI'],
  [/\bDROPBOX\*/iu, 'Dropbox'],
  [/\bADOBE\s*\*/iu, 'Adobe'],
  [/חברת החשמל/u, 'חברת החשמל'],
  [/شركة الكهرباء/u, 'شركة الكهرباء'],
];

/** The country and town a card line ends with: public names, taken off the end only, and only when a name is left. */
export const TRAILING_PLACES: readonly RegExp[] = [
  /\s+(?:IL|ISR|ISRAEL)$/iu,
  /\s+(?:TEL[ -]?AVIV(?:[ -]YAFO)?|HAIFA|JERUSALEM|NAZARETH|BEER[ -]?SHEVA|NETANYA|RAMALLAH|תל[ -]אביב(?:[ -]יפו)?|חיפה|ירושלים|נצרת|באר[ -]שבע|נתניה|تل[ -]ابيب|تل[ -]أبيب|حيفا|القدس|الناصرة|بئر السبع|رام الله)$/iu,
];

/** A processor's name, then a separator, then the vendor it charged for. */
export const PROCESSORS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:PAYPAL|PP)\s*\*\s*/iu, 'PayPal'],
  [/^(?:SQ|SQUARE)\s*\*\s*/iu, 'Square'],
  [/^SUMUP\s*\*\s*/iu, 'SumUp'],
  [/^GOOGLE\s*\*\s*/iu, 'Google'],
  [/^PADDLE(?:\.NET)?\s*\*\s*/iu, 'Paddle'],
  [/^PAYPAL\s+-\s+/iu, 'PayPal'],
  [/^(?:ביט|BIT)\s*[-*:]\s*/iu, 'Bit'],
  [/^(?:פייבוקס|PAYBOX)\s*[-*:]\s*/iu, 'PayBox'],
  [/^(?:פייפאל|باي ?بال)\s*[-*:]\s*/u, 'PayPal'],
];

/** Words that alone name no vendor: a processor, a way of paying, a bank's own line. */
export const NOT_A_VENDOR: ReadonlySet<string> = new Set([
  'paypal', 'pp', 'sq', 'square', 'sumup', 'paddle', 'bit', 'paybox', 'atm', 'cash', 'cheque', 'check', 'chq', 'transfer', 'fee', 'pos', 'purchase', 'card', 'visa', 'mastercard',
  'ביט', 'פייבוקס', 'פייפאל', 'שיק', 'צק', 'המחאה', 'העברה', 'משיכה', 'מזומן', 'עמלה', 'עמלת', 'כספומט', 'כרטיס', 'קניה', 'בנקאית',
  'شيك', 'حواله', 'تحويل', 'سحب', 'نقدي', 'عموله', 'بطاقه', 'باي بال', 'بيت', 'صراف', 'الي',
]);
