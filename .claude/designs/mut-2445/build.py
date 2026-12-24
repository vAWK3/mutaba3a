"""Builds wireframes.html from template.html, strings.json and the phone's own icons.
Usage: python3 build.py <mutaba3a-flutter/mutaba3a>/assets/icons/source"""
import json, re, sys, pathlib
here = pathlib.Path(__file__).parent
src = pathlib.Path(sys.argv[1])
names = 'home income expense add special trip bell keypad calendar visibility visibility-off person briefcase lock close back edit receipt offline statement workplace swap-horizontal check'.split()
icons = {n: re.sub(r'\s+', ' ', re.search(r'<svg[^>]*>(.*)</svg>', (src / f'{n}.svg').read_text(), re.S)[1]).replace(' id="nuqta"', '').strip() for n in names}
icons = {k: re.sub(r' id="[^"]*"', '', v) for k, v in icons.items()}
strings = json.loads((here / 'strings.json').read_text())
html = (here / 'template.html').read_text()
used = set(re.findall(r"\btt?\('([a-z0-9]+)'\)", html))
missing = used - strings.keys()
assert not missing, missing
html = html.replace('/*STRINGS*/', json.dumps(strings, ensure_ascii=False)).replace('/*ICONS*/', json.dumps(icons))
(here / 'wireframes.html').write_text(html)
print(len(html), 'bytes')
