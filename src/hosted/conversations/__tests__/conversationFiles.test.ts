import { describe, expect, it } from 'vitest';
import { MAX_FILES_PER_PICK, hasChecking, isImage, planPick, sizeParts, typeLabel } from '../conversationFiles';

const file = (name: string, type = 'application/pdf', size = 1024) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('planPick (MUT-1999)', () => {
  it('keeps files that pass the receipt rules, in order', () => {
    const plan = planPick([file('a.pdf'), file('b.png', 'image/png'), file('c.jpg', 'image/jpeg')]);
    expect(plan.accepted.map((f) => f.name)).toEqual(['a.pdf', 'b.png', 'c.jpg']);
    expect(plan.problems).toEqual([]);
    expect(plan.overCap).toBe(0);
  });

  it('names a file over 10 MB, one of another type, an empty one and an unsafe name', () => {
    const plan = planPick([file('big.pdf', 'application/pdf', 10 * 1024 * 1024 + 1), file('a.docx', 'application/msword'), file('e.pdf', 'application/pdf', 0), file('../x.pdf')]);
    expect(plan.accepted).toEqual([]);
    expect(plan.problems).toEqual([
      { name: 'big.pdf', problem: 'tooLarge' },
      { name: 'a.docx', problem: 'invalidType' },
      { name: 'e.pdf', problem: 'empty' },
      { name: '../x.pdf', problem: 'badName' },
    ]);
  });

  it('takes five at most and counts the rest', () => {
    const plan = planPick(Array.from({ length: 8 }, (_, i) => file(`f${i}.pdf`)));
    expect(plan.accepted).toHaveLength(MAX_FILES_PER_PICK);
    expect(plan.overCap).toBe(3);
  });

  it('counts the files already waiting against the five', () => {
    expect(planPick([file('a.pdf'), file('b.pdf')], 4).accepted).toHaveLength(1);
  });
});

describe('how a file reads', () => {
  it('names the type', () => {
    expect([typeLabel('application/pdf'), typeLabel('image/jpeg'), typeLabel('image/png')]).toEqual(['PDF', 'JPEG', 'PNG']);
    expect(isImage('image/png')).toBe(true);
    expect(isImage('application/pdf')).toBe(false);
  });

  it('sizes in MB with one decimal, or whole KB', () => {
    expect(sizeParts(1_887_437)).toEqual({ value: '1.8', unit: 'mb' });
    expect(sizeParts(10 * 1024 * 1024)).toEqual({ value: '10', unit: 'mb' });
    expect(sizeParts(245_000)).toEqual({ value: '239', unit: 'kb' });
    expect(sizeParts(10)).toEqual({ value: '1', unit: 'kb' });
  });

  it('knows when a message is still being checked', () => {
    const f = { id: 'x', filename: 'a.pdf', mimeType: 'application/pdf' as const, sizeBytes: 1 };
    expect(hasChecking([{ file: null }, { file: { ...f, state: 'ready' } }])).toBe(false);
    expect(hasChecking([{ file: { ...f, state: 'checking' } }])).toBe(true);
  });
});
