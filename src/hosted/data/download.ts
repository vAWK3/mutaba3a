/**
 * How long a download's object URL stays valid. Generous on purpose: Safari
 * (iOS above all, behind its "Download?" prompt) reads the URL only once the
 * person accepts, and a URL revoked before then fails the download.
 */
const OBJECT_URL_RELEASE_MS = 60_000;

/**
 * Saves a Blob as a file named `filename`: a hidden `<a download>` on a
 * temporary object URL, clicked from the document and released later. Never a
 * navigation or a preview (ADR-028). Used by every portal download that has
 * the bytes in hand, Your data's records file among them.
 */
export function saveBlobAs(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), OBJECT_URL_RELEASE_MS);
  }
}

/**
 * Documents and receipts download, never render inside the portal (ADR-028;
 * hosted-portal.md §7.3): a top-level navigation to the server's 15-minute
 * signed URL (`Content-Disposition: attachment`). An object, so tests can
 * replace `open` without a real navigation.
 */
export const downloadNavigator = {
  open(url: string): void {
    window.location.assign(url);
  },
};
