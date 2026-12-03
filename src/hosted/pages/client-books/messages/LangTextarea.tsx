import { forwardRef, type TextareaHTMLAttributes } from 'react';

/** A message body in one language: left to right for English, right to left for Arabic and Hebrew (the direction follows the language tab, not the page). */
export const LangTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { lang: string }>(function LangTextarea(props, ref) {
  return props.lang === 'en' ? <textarea {...props} ref={ref} dir="ltr" /> : <textarea {...props} ref={ref} dir="rtl" />;
});
