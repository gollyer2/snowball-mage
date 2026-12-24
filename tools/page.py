"""Makes the text for the itch.io page out of docs/ITCH.md: release/page.html. Open it, select everything, copy, and paste it into
the description on itch.io: headings, lists and tables come along.
    python tools/page.py"""
import html, os, re

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = open(os.path.join(here, 'docs', 'ITCH.md'), encoding='utf-8').read()
part = text.split('## Description', 1)[1].split('## Before sending it in', 1)[0].strip()


def line(s):
    s = html.escape(s, quote=False)
    s = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
    return re.sub(r'\*(.+?)\*', r'<em>\1</em>', s)


out = []
for b in re.split(r'\n\s*\n', part):
    l = b.split('\n')
    if b.startswith('### '):
        out.append(f'<h2>{line(b[4:].strip())}</h2>')
    elif b.startswith('- '):
        out.append('<ul>' + ''.join(f'<li>{line(" ".join(q.split()))}</li>' for q in re.split(r'\n(?=- )', b) for q in [q[2:]]) + '</ul>')
    elif b.startswith('|'):
        rows = [[c.strip() for c in r.strip().strip('|').split('|')] for r in l if not re.fullmatch(r'[|\s:-]+', r)]
        out.append('<table>' + ''.join('<tr>' + ''.join(f'<td>{line(c)}</td>' for c in r) + '</tr>' for r in rows) + '</table>')
    else:
        out.append(f'<p>{line(" ".join(b.split()))}</p>')
page = '<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Text for the itch.io page</title>\n<style>body { font: 17px/1.5 Georgia, serif; max-width: 720px; margin: 40px auto; padding: 0 20px } td { padding: 4px 18px 4px 0; vertical-align: top }</style>\n' + '\n'.join(out) + '\n'
os.makedirs(os.path.join(here, 'release'), exist_ok=True)
open(os.path.join(here, 'release', 'page.html'), 'w', encoding='utf-8', newline='\n').write(page)
print('release/page.html', len(page), 'characters')
