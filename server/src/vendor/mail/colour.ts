const channel = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const light = (hex: string) => [1, 3, 5].reduce((n, i, k) => n + channel(parseInt(hex.slice(i, i + 2), 16)) * [0.2126, 0.7152, 0.0722][k]!, 0);
/** White or black on the brand's colour, whichever reads better: one of them is always above 4.5 to 1. */
export const textOn = (hex: string): string => (1.05 / (light(hex) + 0.05) >= (light(hex) + 0.05) / 0.05 ? '#ffffff' : '#000000');
