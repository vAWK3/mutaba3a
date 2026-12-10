import { describe, expect, it } from 'vitest';
import { deviceDigest, deviceFamily, deviceLabel } from '../device.js';

/** MUT-1151 (ADR-420): a device is the session kind with the browser and OS families, never their versions. */
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const SAFARI_MAC_NEXT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0';
const DART = 'Dart/3.5 (dart:io)';
const APP_IOS = 'MTB3A/0.8.2 (iOS 18.1)';
const APP_IOS_NEXT = 'MTB3A/0.9.0 (iOS 18.2)';
const APP_ANDROID = 'MTB3A/0.8.2 (Android 14)';
const P = 'p'.repeat(32);

describe('sign-in devices (MUT-1151)', () => {
  it('reads the browser and OS families', () => {
    expect(deviceFamily('cookie', SAFARI_MAC)).toEqual({ browser: 'Safari', os: 'macOS' });
    expect(deviceFamily('cookie', CHROME_WIN)).toEqual({ browser: 'Chrome', os: 'Windows' });
    expect(deviceFamily('cookie', EDGE_WIN)).toEqual({ browser: 'Edge', os: 'Windows' });
    expect(deviceFamily('cookie', CHROME_IPHONE)).toEqual({ browser: 'Chrome', os: 'iOS' });
    expect(deviceFamily('cookie', FIREFOX_ANDROID)).toEqual({ browser: 'Firefox', os: 'Android' });
    expect(deviceFamily('device', DART)).toEqual({ browser: 'MTB3A', os: null });
  });

  it('labels what the alert shows', () => {
    expect(deviceLabel('cookie', SAFARI_MAC)).toBe('Safari · macOS');
    expect(deviceLabel('device', DART)).toBe('MTB3A');
    expect(deviceLabel('cookie', null)).toBe('Browser');
  });

  it('MUT-1168: the phone app names its platform; a second phone of another platform is a new device, an update is not', () => {
    expect(deviceFamily('device', APP_IOS)).toEqual({ browser: 'MTB3A', os: 'iOS' });
    expect(deviceFamily('device', APP_ANDROID)).toEqual({ browser: 'MTB3A', os: 'Android' });
    expect(deviceLabel('device', APP_ANDROID)).toBe('MTB3A · Android');
    expect(deviceDigest(P, 'device', APP_IOS)).toBe(deviceDigest(P, 'device', APP_IOS_NEXT));
    expect(deviceDigest(P, 'device', APP_IOS)).not.toBe(deviceDigest(P, 'device', APP_ANDROID));
    // An older build's Dart agent is neither platform.
    expect(deviceDigest(P, 'device', DART)).not.toBe(deviceDigest(P, 'device', APP_IOS));
  });

  it('keeps a browser update the same device; another browser, OS or session kind is another', () => {
    expect(deviceDigest(P, 'cookie', SAFARI_MAC)).toBe(deviceDigest(P, 'cookie', SAFARI_MAC_NEXT));
    expect(deviceDigest(P, 'cookie', SAFARI_MAC)).not.toBe(deviceDigest(P, 'cookie', CHROME_WIN));
    expect(deviceDigest(P, 'cookie', CHROME_WIN)).not.toBe(deviceDigest(P, 'cookie', EDGE_WIN));
    expect(deviceDigest(P, 'device', DART)).toBe(deviceDigest(P, 'device', 'Dart/3.6 (dart:io)'));
    expect(deviceDigest(P, 'device', DART)).not.toBe(deviceDigest(P, 'device', 'QA second device'));
    expect(deviceDigest(P, 'device', DART)).not.toBe(deviceDigest(P, 'cookie', DART));
    expect(deviceDigest(P, 'cookie', SAFARI_MAC)).not.toBe(deviceDigest('q'.repeat(32), 'cookie', SAFARI_MAC));
    expect(deviceDigest(P, 'cookie', SAFARI_MAC)).toMatch(/^[0-9a-f]{64}$/);
  });
});
