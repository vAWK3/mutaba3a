// MUT-1332 (ADR-462): proves the image's native renderers load and draw on node:22-alpine (musl): a one-page PDF
// (pdf-lib, made here) through pdfjs + @napi-rs/canvas, and a PNG (sharp), each in the worker-thread sandbox, as the
// API runs them. Run by the Dockerfile's runtime stage; exits non-zero (failing the build) on anything but READY.
import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { createRenderSandbox } from '../dist/receipts/thumbnails/sandbox.js';

const doc = await PDFDocument.create();
const page = doc.addPage([400, 600]);
page.drawText('Receipt 42.00 ILS', { x: 40, y: 540, size: 24, font: await doc.embedFont(StandardFonts.Helvetica) });
const pdf = await doc.save();
const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#88aacc' } }).png().toBuffer();

const render = createRenderSandbox();
for (const [name, bytes, mime] of [['pdf', pdf, 'application/pdf'], ['png', png, 'image/png']]) {
  const result = await render(new Uint8Array(bytes), mime);
  if (result.kind !== 'READY') {
    console.error(`thumbnail smoke: ${name} ${result.kind} ${result.code}`);
    process.exit(1);
  }
  console.log(`thumbnail smoke: ${name} ${result.width}x${result.height}`);
}
