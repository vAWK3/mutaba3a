import json, re, sys
exec(open(sys.argv[1]).read())
OUT = sys.argv[2]

def fix(n):
    return re.sub(r';\s+(\w)', lambda m: '. ' + (m.group(1).upper() if m.group(1).isascii() else m.group(1)), n)

for t in TERMS:
    t['note'] = fix(t['note'])

# superset of he-glossary.json
he = json.load(open(OUT + '/docs/i18n/he-glossary.json'))
def L(t):
    v = t['legacy']
    return [] if not v else (v if isinstance(v, list) else [v])
legacy = {x for t in TERMS for x in L(t)}
missing = [g['term'] for g in he if g['term'] not in legacy]
assert not missing, missing
# every he-glossary ruled-out word is kept in avoid or replaces, except the ones S2/S9 reverse
REVERSED = {'חשבונית מס/קבלה', 'חייבים'}
byleg = {}
for t in TERMS:
    for x in L(t):
        byleg.setdefault(x, []).append(t)
lost = []
for g in he:
    for w in g['ruledOut']:
        if w in REVERSED:
            continue
        if not any(w in ' '.join(t['avoid']['he'] + t['replaces']['he']) for t in byleg[g['term']]):
            lost.append((g['term'], w))
assert not lost, lost

js = []
for t in TERMS:
    o = {'id': t['id'], 'en': t['en'], 'ar': t['ar'], 'he': t['he'], 'register': t['register'], 'official': t['official'],
         'replaces': t['replaces'], 'avoid': t['avoid']}
    if t['surfaces']:
        o['surfaces'] = t['surfaces']
    o['section'] = t['section']
    if t['shared']:
        o['personal'] = 'shared'
    if L(t):
        o['heGlossaryTerms'] = L(t)
    if t['note']:
        o['note'] = t['note']
    if t.get('arSource'):
        o['arSource'] = t['arSource']
    if t.get('officialDocumentName'):
        o['officialDocumentName'] = True
    js.append(o)
# slash rule (Basel 2026-12-14): a slash only inside a term marked officialDocumentName
bad = [(t['id'], k) for t in TERMS for k in ('en', 'ar', 'he') if re.search(r'\S/\S', t[k]) and not t.get('officialDocumentName')]
assert not bad, bad
json.dump(js, open(OUT + '/docs/i18n/glossary.json', 'w'), ensure_ascii=False, indent=2)
open(OUT + '/docs/i18n/glossary.json', 'a').write('\n')

def cell(x):
    return x.replace('|', '\\|')

def lst(d):
    parts = []
    for k in ('ar', 'he', 'en'):
        if d[k]:
            parts.append(k + ': ' + ', '.join(d[k]))
    return cell(' · '.join(parts)) or '-'

def off(o):
    o = re.sub(r'(https?://\S+)', r'<\1>', o)
    return cell(o)

def arsrc(t):
    a = t.get('arSource')
    if not a:
        return '-'
    return a['tier'] + (' ⚠ needs a gov.il browser check' if a['needsBrowserCheck'] else '')

rows = []
for sec in SECTIONS:
    ts = [t for t in TERMS if t['section'] == sec]
    rows.append(f'\n### {sec} ({len(ts)})\n')
    rows.append('| id | en | ar | he | register | ar source | official source | replaces (ships today) | avoid | note |')
    rows.append('|---|---|---|---|---|---|---|---|---|---|')
    for t in ts:
        idc = t['id'] + (' (P)' if t['shared'] else '')
        rows.append(f"| {idc} | {cell(t['en'])} | {cell(t['ar'])} | {cell(t['he'])} | {t['register']} | {arsrc(t)} | {off(t['official'])} | {lst(t['replaces'])} | {lst(t['avoid'])} | {cell(t['note'])} |")
table = '\n'.join(rows)
counts = '\n'.join(f'| {s} | {sum(1 for t in TERMS if t["section"] == s)} |' for s in SECTIONS)
md = open(sys.argv[3]).read().replace('{{TABLE}}', table).replace('{{COUNTS}}', counts).replace('{{TOTAL}}', str(len(TERMS)))
open(OUT + '/docs/i18n/glossary.md', 'w').write(md)
print(len(TERMS), 'terms;', len(he), 'he-glossary terms all mapped')
