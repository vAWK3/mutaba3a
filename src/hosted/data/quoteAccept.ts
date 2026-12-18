/** MUT-2214 (MUT-2010): small pure helpers of the quote's accept link. */

/** wa.me without a number: the person picks the chat. */
export const whatsappQuote = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;

export const mailtoQuote = (subject: string, body: string): string => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Mark as accepted: a day not before the quote's date, not after today (the server's rule). */
export function acceptanceDayLimits(quoteDate: string, now: Date = new Date()): { min: string; max: string } {
  const max = dayOf(now);
  return { min: quoteDate > max ? max : quoteDate, max };
}
