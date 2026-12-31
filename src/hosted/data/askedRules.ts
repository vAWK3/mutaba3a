import type { Schemas } from '../api/client';

/** MUT-2690: what the client's side of a document request reads off the server's answer, and the file checks. */
export type OwnRequest = Schemas['OwnDocumentRequest'];
export type OwnDocument = Schemas['OwnRequestedDocument'];

export const MAX_FILES = 20;
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_SIDE = 2500;
export const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/jpeg,image/png,image/heic,image/heif';

export type DocState = 'asked' | 'sentBack' | 'checking' | 'received' | 'toSign' | 'sealing' | 'signed' | 'cantSign';

export function docState(doc: OwnDocument): DocState {
  if (doc.kind === 'SIGN') {
    if (doc.status === 'SIGNED') return 'signed';
    if (doc.status === 'SUBMITTED') return 'sealing';
    return doc.tooLate ? 'cantSign' : 'toSign';
  }
  // Sent and being scanned: the server leaves the status as it was, and nothing more is to be sent.
  if (doc.checking) return 'checking';
  if (doc.status === 'REJECTED') return 'sentBack';
  return doc.status === 'PENDING' ? 'asked' : 'received';
}

export const isOpen = (request: Pick<OwnRequest, 'status'>): boolean => request.status === 'PENDING' || request.status === 'IN_PROGRESS';
const toDo = (doc: OwnDocument): boolean => ['asked', 'sentBack', 'toSign'].includes(docState(doc));
export const leftCount = (request: OwnRequest): number => request.documents.filter(toDo).length;
export const needsSending = (doc: OwnDocument): boolean => doc.kind === 'UPLOAD' && toDo(doc);

export type FileRefusal = 'tooMany' | 'wrongKind' | 'tooBig';

type Kind = 'pdf' | 'jpeg' | 'convert';
function kindOf(file: File): Kind | null {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (file.type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  return file.type === 'image/png' || file.type === 'image/heic' || file.type === 'image/heif' || ext === 'png' || ext === 'heic' || ext === 'heif' ? 'convert' : null;
}

/** A PNG or HEIC picture as a JPEG of at most MAX_SIDE a side; null where this browser cannot read it (HEIC outside Safari). */
async function toJpeg(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    // A PNG's clear parts would turn black in a JPEG.
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' }) : null;
  } catch {
    return null;
  }
}

/** The files as they will be sent, or why none are: count and kind first, the size after pictures were converted. */
export async function prepareFiles(files: readonly File[]): Promise<{ files: File[] } | { refusal: FileRefusal | 'unreadable' }> {
  if (files.length > MAX_FILES) return { refusal: 'tooMany' };
  if (files.some((file) => kindOf(file) === null)) return { refusal: 'wrongKind' };
  const ready: File[] = [];
  for (const file of files) {
    const next = kindOf(file) === 'convert' ? await toJpeg(file) : file;
    if (!next) return { refusal: 'unreadable' };
    ready.push(next);
  }
  return ready.reduce((sum, file) => sum + file.size, 0) > MAX_BYTES ? { refusal: 'tooBig' } : { files: ready };
}
