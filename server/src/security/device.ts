import { createHmac } from 'node:crypto';
import type { SessionKind } from '../auth/sessions.js';

/**
 * MUT-1151 (ADR-420): a "device" is the session kind plus the browser and OS families read from the user agent, with
 * no versions, so a browser update isn't a new device. The phone app is one device per platform. Kept as a keyed
 * digest; the label is what the alert shows ("Safari on macOS").
 */
const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/\bEdgA?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\bCriOS\/|\bChrome\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/\biPhone\b|\biPad\b|\biOS\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bMac OS X\b|\bMacintosh\b|\bmacOS\b/, 'macOS'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
];

export interface DeviceFamily {
  browser: string | null;
  os: string | null;
}

export function deviceFamily(sessionKind: SessionKind, userAgent: string | null): DeviceFamily {
  const ua = userAgent ?? '';
  const os = SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? null;
  if (sessionKind === 'device') return { browser: 'MTB3A', os };
  return { browser: BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null, os };
}

export function deviceLabel(sessionKind: SessionKind, userAgent: string | null): string {
  const { browser, os } = deviceFamily(sessionKind, userAgent);
  if (browser && os) return `${browser} · ${os}`;
  return browser ?? os ?? (sessionKind === 'device' ? 'MTB3A' : 'Browser');
}

/**
 * The families when both are known; otherwise the agent itself without its version numbers (an older phone build's
 * Dart agent names no OS, so its builds are one device, and another client is another). MUT-1168: the phone app now
 * sends `MTB3A/<version> (iOS|Android <os version>)`, read here as the MTB3A family on that OS: a second phone of
 * another platform is a new device, an app update on the same phone is not.
 */
export function deviceDigest(pepper: string, sessionKind: SessionKind, userAgent: string | null): string {
  const { browser, os } = deviceFamily(sessionKind, userAgent);
  const shape = browser && os ? `${browser}:${os}` : `ua:${(userAgent ?? '').replace(/[\d.]+/g, '').trim().slice(0, 120)}`;
  return createHmac('sha256', pepper).update(`sign-in-device:${sessionKind}:${shape}`).digest('hex');
}
