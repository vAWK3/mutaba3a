/** The plain text of a mail as a person reads it: without the marks the shared design puts around each value so it keeps its own direction. */
export const readable = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');
