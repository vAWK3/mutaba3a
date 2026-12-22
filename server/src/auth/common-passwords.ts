/**
 * MUT-2244: a password that is on every breach list is refused when it is set or changed, on top of the length rule
 * (NIST SP 800-63B §5.1.1.2). A small local list, so no password ever leaves the server to be checked; the names
 * the passwords above 12 characters that attackers try first, compared without case, spaces or separators.
 */
const COMMON = [
  'password1234', 'password12345', 'password123456', 'passwordpassword', 'passw0rd1234', 'p@ssw0rd1234', 'p@ssword1234',
  'qwertyuiop12', 'qwertyuiopas', 'qwertyuiop123', 'qwerty123456', 'qwerty1234567', 'qwertyqwerty', 'asdfghjkl123', 'asdfghjklqwe', 'zxcvbnm12345',
  '123456789012', '1234567890123', '12345678901234', '123456123456', '123123123123', '111111111111', '000000000000', '1q2w3e4r5t6y', '1qaz2wsx3edc', '1q2w3e4r5t6y7u',
  'iloveyou1234', 'iloveyouiloveyou', 'letmein123456', 'welcome12345', 'welcome123456', 'administrator', 'admin1234567', 'admin123456789', 'changeme1234', 'changemechangeme',
  'monkey123456', 'dragon123456', 'football1234', 'baseball1234', 'superman1234', 'trustno1trustno1', 'abcdefghijkl', 'abcd12345678', 'abc123456789', 'sunshine1234',
  'mutaba3a1234', 'mtb3a1234567', 'barmajiyat1234', 'malafat123456', 'israel123456', 'palestine1234', 'falastin1234', 'ahlansahlan', 'marhaba12345', 'shalom123456',
  '123456789abc', 'abcdefg12345', 'lovelovelove', 'passwordadmin', 'adminpassword', 'letmeinletmein', 'welcomewelcome', 'iloveyou12345',
] as const;

const normalize = (password: string): string => password.toLowerCase().replace(/[\s._-]/g, '');

const COMMON_SET: ReadonlySet<string> = new Set(COMMON.map(normalize));

/** One character repeated, or a run of consecutive digits or letters: guessed before anything else. */
function isTrivialPattern(value: string): boolean {
  if (/^(.)\1+$/u.test(value)) return true;
  const codes = Array.from(value).map((ch) => ch.codePointAt(0)!);
  const step = codes[1]! - codes[0]!;
  return Math.abs(step) === 1 && codes.every((code, i) => i === 0 || code - codes[i - 1]! === step);
}

/** True when the password is on the list of passwords refused outright. */
export function isCommonPassword(password: string): boolean {
  const value = normalize(password);
  return COMMON_SET.has(value) || isTrivialPattern(value) || /^(.{1,4})\1+$/u.test(value);
}

/** The `details.reason` of a 422 VALIDATION_FAILED for a common password (published in VALIDATION_REASONS). */
export const COMMON_PASSWORD_REASON = 'PASSWORD_COMMON';

/**
 * MUT-2244: the answer's details for a validation failure. A common password carries its own reason and the fields it
 * names (so a client words it), beside the validator's issues; any other failure keeps the plain list of issues.
 */
export function validationDetails(issues: ReadonlyArray<{ path?: ReadonlyArray<PropertyKey>; params?: unknown }>): unknown {
  const isCommon = (issue: (typeof issues)[number]) => (issue.params as { reason?: unknown } | undefined)?.reason === COMMON_PASSWORD_REASON;
  // A password that is also too short or too long is told its length first: the common-password reason stands alone.
  const common = issues.filter((issue) => isCommon(issue) && !issues.some((other) => !isCommon(other) && String(other.path) === String(issue.path)));
  if (common.length === 0) return issues;
  const fields = common.flatMap((issue) => (typeof issue.path?.[0] === 'string' ? [issue.path[0]] : []));
  return { reason: COMMON_PASSWORD_REASON, fields, issues };
}
