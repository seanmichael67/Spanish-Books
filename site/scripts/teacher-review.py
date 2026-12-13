"""Create a two-page internal review sheet and a separate source checklist. No network."""
import csv
import hashlib
import json
import os
import re
import sys
from io import BytesIO
from pathlib import Path

from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / 'site'
out = Path(sys.argv[1]).resolve()
if out.is_relative_to(ROOT):
    raise SystemExit('Keep internal proofs outside the repository.')
os.umask(0o077)
html = (out / 'animales-review.html').read_text()
editions = dict(re.findall(r'<section data-version="([a-f0-9]{64})" id="([a-z-]+)">', html))
versions = {slug: version for version, slug in editions.items()}
books = {b['slug']: b for b in json.loads((SITE / 'data/books.json').read_text()) if b['theme'] == 'animales'}
if set(versions) != set(books) or len(books) != 8:
    raise SystemExit('Check the listening edition first.')
credits = json.loads((SITE / 'data/animales-credits.json').read_text())
audio = json.loads((SITE / 'data/animales-audio.json').read_text())
fonts = SITE / 'marketing/fonts'
for name, file in [('display', 'Fredoka-SemiBold.ttf'), ('body', 'Andika-Regular.ttf')]:
    pdfmetrics.registerFont(TTFont(name, str(fonts / file)))
ink, green, muted, gold, pale = '#18384b', '#105f51', '#415d68', '#f5bd56', '#edf6f2'
file = out / 'Start-here.pdf'
if file.exists():
    raise SystemExit('Choose a fresh output directory.')
pdf = canvas.Canvas(str(file), pagesize=letter)
pdf.setTitle('Animales | Teacher review')
pdf.setAuthor('Beibei Libros')


def text(x, y, value, size=11, face='body', color=ink, width=None):
    if width is not None and pdfmetrics.stringWidth(value, face, size) > width:
        raise ValueError(value)
    pdf.setFont(face, size)
    pdf.setFillColor(HexColor(color))
    pdf.drawString(x, y, value)


def rule(x, y, width, color='#b6ccc6', weight=0.8):
    pdf.setLineWidth(weight)
    pdf.setStrokeColor(HexColor(color))
    pdf.line(x, y, x + width, y)


def header(n, title, subtitle):
    rule(40, 756, 532, green, 4)
    text(40, 731, 'BEIBEI LIBROS    /    ANIMALES     •     TEACHER REVIEW', 10, 'display', green)
    text(535, 731, f'0{n} / 02', 10, 'display', green)
    text(40, 690, title, 28, 'display', ink, 532)
    text(40, 667, subtitle, 11, 'body', muted, 532)
    rule(40, 48, 532)
    text(40, 29, 'Internal review only   /   Use adult examples. Leave out names, photos and child information.', 9, 'body', muted, 532)


header(1, 'El Gato in five minutes', 'Try the sheet with another adult first. Time the rehearsal and circle anything that slows you down.')
for i, page in enumerate([4, 5]):
    x = 40 + i * 271
    book = books['el-gato']
    item = book['pages'][page]
    # Keep 300 dpi at the placed size without embedding two full RGB bitmaps.
    stream = BytesIO()
    with Image.open(ROOT / 'books' / book['folder'] / 'images' / item['image']) as image:
        image.thumbnail((1088, 700))
        image.convert('RGB').save(stream, format='JPEG', quality=91, optimize=True)
    stream.seek(0)
    pdf.drawImage(ImageReader(stream), x, 480, 261, 168, preserveAspectRatio=True, anchor='c')
    text(x, 457, item['es'], 17, 'display', green)
    text(x, 439, item['en'], 10, 'body', muted)
    source = credits[book['slug']][item['image']]
    if source['license'].startswith('CC BY'):
        credit = f"{source['title']} · {source['credit']} · {source['license']} · resized"
        text(x, 427, credit, 8, 'body', muted, 261)
        text(x, 417, f"commons.wikimedia.org/?curid={source['commonsId']}", 8, 'body', muted, 261)
        text(x, 406, source['licenseUrl'], 8, 'body', muted, 261)
for i, (mins, task, detail) in enumerate([
    ('0-1 min', 'Choose “Try the two pictures” or cut out the pair.', 'Hide both captions. Ask “¿Cuál juega?” and wait five seconds.'),
    ('1-3 min', 'Switch sides and ask “¿Cuál duerme?”', 'A look or point counts. Let your partner show you without saying a word.'),
    ('3-5 min', 'Put the pictures away.', 'Use a toy or your hands. Ask “Haz que el gato juegue.” Then try sleeping.')]):
    y = 375 - 55 * i
    rule(40, y + 22, 532)
    text(40, y, mins, 12, 'display', green)
    text(120, y, task, 14, 'display')
    text(120, y - 19, detail, 10.2, 'body', muted, 452)
pdf.setFillColor(HexColor(pale))
pdf.roundRect(40, 122, 532, 104, 9, fill=1, stroke=0)
text(55, 200, 'Listen to this edition offline', 16, 'display', green)
for i, value in enumerate([
    'Open animales-review.html. Choose El Gato for the pair. Play a page, then its word.',
    'Mark unclear language, timing or pictures. Choose “Save review notes” before closing.',
    'To resume, select “Open saved notes” in a fresh tab. The file stays on your device.']):
    text(55, 177 - i*19, value, 10.6, 'body', ink, 502)
text(40, 94, 'Prep time ______ min      Rehearsal ______ min      Would you use it again?     Yes    /    Unsure    /    No', 10.5, 'body', ink, 532)
text(40, 67, 'First change?', 11, 'display', green)
rule(174, 66, 398)
pdf.showPage()
header(2, 'Eight books, one review at a time', 'Use the guide for the lesson and the full pack for the cards. Page numbers below refer to the pack.')
items = [
    ('el-gato','Can you tell play from sleep with the labels hidden?'),
    ('el-perro','Can you find the tail and show running with two fingers?'),
    ('el-conejo','Do the jump and carrot pictures support different actions?'),
    ('el-caballo','Can you locate the mane before showing the close-up?'),
    ('la-vaca','Can you show spots without suggesting every cow has them?'),
    ('el-pato','Can you find the open bill? Check pasto and both voices on p. 74.'),
    ('la-oveja','Is a single sheep easy to distinguish from a flock?'),
    ('el-oso','Check the raised paw and fur. Use brown cloth in grayscale.')]
for i, (slug, cue) in enumerate(items):
    y = 621 - 56 * i
    n = list(books).index(slug)
    rule(40, y + 22, 532)
    text(40, y, books[slug]['title'], 14, 'display', green)
    text(40, y-17, f'Lesson {n+2}    Cards {18+n*10}', 9, 'body', muted)
    text(166, y, cue, 10.5, 'body', ink, 406)
    text(166, y-17, 'Clear   /   Revise   /   Unsure', 9.5, 'body', muted)
    rule(301, y-18, 184)
    text(499, y-17, versions[slug][:10], 8.5, 'body', muted)
rule(40, 194, 532, gold, 3)
text(40, 166, 'Before you finish', 16, 'display', green)
for i, value in enumerate([
    'Print one color and one low-ink lesson on US Letter, landscape, at actual size. Check text and cuts.',
    'Play every cover and page in both languages. The six individual word recordings are Spanish only.',
    'What took too long? What would you try next week with a different toy or picture?']):
    text(40, 143-i*18, value, 10.3, 'body', ink, 532)
rule(40, 83, 532)
rule(40, 62, 532)
pdf.showPage()
pdf.save()

# Each file has its own pending check. Source disclosures are not approvals.
with (out / 'Rights-review.csv').open('x', newline='', encoding='utf-8-sig') as handle:
    writer = csv.writer(handle)
    writer.writerow(['Book', 'Edition', 'Use', 'File', 'SHA256', 'Creator or source', 'Source URL',
                     'Declared terms', 'License URL', 'Source title or revision', 'Original SHA256',
                     'Conversion or recording notes', 'Rights review', 'Evidence ID'])

    def add(title, version, use, file, entry):
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        if entry.get('sha256', digest) != digest:
            raise ValueError(file)
        row = [title, version, use, file.name, digest, entry['credit'],
               entry.get('source', ''), entry.get('license', 'Verify commercial voice and redistribution terms'),
               entry.get('licenseUrl', ''), entry.get('title', ''), entry.get('originalSha256', ''),
               entry.get('changes', 'Resized to WebP'), 'Pending', '']
        writer.writerow(["'" + v if v.lstrip().startswith(('=', '+', '-', '@')) else v for v in row])

    def recording(slug, name, bilingual):
        clip = audio['books'][slug][name]
        source = audio['sources'][clip['source']]
        voices = audio['voices']['es'] + (' + ' + audio['voices']['en'] if bilingual else '')
        origin = 'Source commit ' + source['derivedFrom'] if 'derivedFrom' in source else source['generator']
        return dict(sha256=clip['sha256'], credit=voices + ' · ' + audio['method'],
                    title=source['commit'], changes=source['notes'] + ' · ' + origin)

    for slug, b in books.items():
        folder = ROOT / 'books' / b['folder']
        for i, page in enumerate(b['pages']):
            desc = f'Page {i}' if i else 'Cover'
            add(b['title'], versions[slug], desc, folder / 'images' / page['image'],
                credits[slug][page['image']])
            add(b['title'], versions[slug], desc + ' audio', folder / 'audio' / page['audio'],
                recording(slug, page['audio'], True))
        for card in b['vocab']:
            add(b['title'], versions[slug], card['es'], folder / 'audio' / card['audio'],
                recording(slug, card['audio'], False))
        thumb = b.get('thumbnail', 'thumb.webp')
        add(b['title'], versions[slug], 'Thumbnail', folder / 'images' / thumb, credits[slug][thumb])
    for file in sorted(fonts.glob('*.ttf')):
        name = file.name.split('-')[0]
        add('All titles', '', 'Print font', file, dict(credit=name, license='SIL OFL 1.1 per repository notes',
            source='https://fonts.google.com/specimen/' + name, licenseUrl='https://openfontlicense.org/',
            changes='Embedded in print proofs'))
