/**
 * MUT-1563 (ADR-747 d6): where a question opens. The portal reads the thread and opens its record with the question on it,
 * or the thread alone when the record is gone, so one address serves every kind of record.
 */
export const clientInquiryLink = (origin: string, organizationId: string, threadId: string): string => `${origin}/p/${organizationId}?inquiry=${threadId}`;
export const accountantInquiryLink = (origin: string, organizationId: string, threadId: string): string => `${origin}/client-books/${organizationId}?inquiry=${threadId}`;
