/**
 * Builds the Decision Index of .claude/DECISIONS.md from each ADR's own
 * heading and Status line (ADR cleanup, 2026-12-15). `npm run decisions:index`
 * writes it; `npm run decisions:index -- --check` fails when it is stale.
 */

export interface AdrEntry {
  id: string;
  title: string;
  status: string;
  date: string;
}

const HEADING = /^## (ADR-\d+): (.+)$/;
const STATUS = /(?:\*\*Status\*\*:|\*\*Status:\*\*|(?:^|\s)Status:)\s*(.*)$/;
const DATE_LINE = /(?:\*\*Date\*\*:|\*\*Date:\*\*|(?:^|\s)Date:)\s*(\d{4}-\d{2}(?:-\d{2})?)/;
const DATE = /\d{4}-\d{2}(?:-\d{2})?/g;
const START = '<!-- index:start -->';
const END = '<!-- index:end -->';
const MAX_STATUS = 160;

/** The status itself: cut at the next inline field (`· **Date:**`, `**Number:**`), bold removed. */
function cleanStatus(raw: string): string {
  const text = raw.split(/\s·\s|\s\*\*[A-Z][A-Za-z]*\*\*:|\s\*\*[A-Z][A-Za-z]*:\*\*/)[0].replace(/\*\*/g, '').trim();
  return text.length > MAX_STATUS ? `${text.slice(0, MAX_STATUS - 1)}…` : text;
}

function lastDate(text: string): string {
  const all = text.match(DATE);
  return all ? all[all.length - 1] : '';
}

export function parseAdrs(markdown: string): AdrEntry[] {
  const lines = markdown.split('\n');
  const adrs: AdrEntry[] = [];
  lines.forEach((line, i) => {
    const heading = HEADING.exec(line);
    if (!heading) return;
    const section: string[] = [];
    for (let j = i + 1; j < lines.length && !lines[j].startsWith('## '); j++) section.push(lines[j]);
    const statusLine = section.map((l) => STATUS.exec(l)).find(Boolean);
    const dateLine = section.map((l) => DATE_LINE.exec(l)).find(Boolean);
    const status = statusLine ? statusLine[1] : '';
    adrs.push({
      id: heading[1],
      title: heading[2].trim(),
      status: cleanStatus(status),
      date: lastDate(heading[2]) || (dateLine ? dateLine[1] : '') || lastDate(status),
    });
  });
  return adrs;
}

export function indexProblems(adrs: AdrEntry[]): string[] {
  const counts = new Map<string, number>();
  adrs.forEach((a) => counts.set(a.id, (counts.get(a.id) ?? 0) + 1));
  const duplicates = [...counts].filter(([, n]) => n > 1).map(([id, n]) => `${id} is used ${n} times`);
  const unstated = adrs.filter((a) => !a.status).map((a) => `${a.id} has no Status line`);
  return [...duplicates, ...unstated];
}

const cell = (text: string) => text.replace(/\|/g, '\\|');

export function renderIndex(adrs: AdrEntry[]): string {
  const sorted = [...adrs].sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
  const rows = sorted.map((a) => `| ${a.id} | ${cell(a.title)} | ${cell(a.status)} | ${a.date} |`);
  return ['| ID | Title | Status | Date |', '|----|-------|--------|------|', ...rows].join('\n');
}

export function replaceIndex(markdown: string, table: string): string {
  const start = markdown.indexOf(START);
  const end = markdown.indexOf(END);
  if (start < 0 || end < start) throw new Error(`DECISIONS.md needs ${START} and ${END} around the index`);
  return `${markdown.slice(0, start + START.length)}\n${table}\n${markdown.slice(end)}`;
}
