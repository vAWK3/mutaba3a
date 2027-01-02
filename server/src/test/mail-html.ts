/**
 * MUT-2879: what a person can see and press in a mail's HTML, whatever markup the design uses. Mail tests ask these
 * about a mail, so the next change of the shared design is an edit here and not in every test.
 */
import { WORDS, ASSETS, COMPANY } from '../vendor/mail/words.js';
import { readable } from './mail-text.js';

export { WORDS, ASSETS, COMPANY };

/** An offer's footer names the advertiser with its address and contact (Communications Law s.30A). */
export const SENDER_LINE = `${COMPANY} · info@mtb3a.com`;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '' };
export const decoded = (s: string): string =>
  s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, e: string) => (e[0] === '#' ? String.fromCodePoint(Number(e[1] === 'x' ? `0x${e.slice(2)}` : e.slice(1))) : (NAMED[e] ?? whole)));

/** The words on screen (the hidden preview line included), on one line: no title, style, tags or direction marks. */
export const seen = (html: string): string =>
  readable(decoded(html.replace(/<title>[\s\S]*?<\/title>|<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, ' ').replace(/<br>|<\/(td|tr|p|div|h1|table)>/g, ' ').replace(/<[^>]*>/g, '')))
    .replace(/\s+/g, ' ')
    .trim();

/** Where the mail's links lead, in order. */
export const hrefsOf = (html: string): string[] => [...html.matchAll(/href="([^"]*)"/g)].map((m) => decoded(m[1]!));

/** What each link says. */
export const linksOf = (html: string): { label: string; href: string }[] =>
  [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: decoded(m[1]!), label: seen(m[2]!) }));

export const picturesOf = (html: string): string[] => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);

/** The line a mail app shows beside the subject. */
export const preheaderOf = (html: string): string => seen(html.match(/<body[^>]*><div style="display:none[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? '');

/** The mail's filled buttons (the one thing it asks for), apart from its plain links. */
export const buttonsOf = (html: string): { label: string; href: string }[] => linksOf((html.match(/<a class="btn-text"[\s\S]*?<\/a>/g) ?? []).join(''));
