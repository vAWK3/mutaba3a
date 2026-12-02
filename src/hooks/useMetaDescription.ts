import { useEffect } from 'react';

/**
 * Keeps `<meta name="description">` in step with `description` (MUT-1046), as `useDocumentTitle` does for the tab's
 * title: the public pages pass a translated line, and index.html keeps the Arabic default for crawlers.
 */
export function useMetaDescription(description: string): void {
  useEffect(() => {
    let meta = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = description;
  }, [description]);
}
