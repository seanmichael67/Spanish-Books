"""Check rendered Animales PDFs against the current edition. No network."""
import csv
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

import fitz
import zxingcpp
from PIL import Image

directory = Path(sys.argv[1])
teacher = '--teacher' in sys.argv
data = Path(__file__).resolve().parents[1] / 'data'
books = [b for b in json.loads((data / 'books.json').read_text()) if b['theme'] == 'animales']
lessons = json.loads((data / 'lessons.json').read_text())
credits = json.loads((data / 'animales-credits.json').read_text())
audio = json.loads((data / 'animales-audio.json').read_text())
base = os.environ.get('SITE_URL', 'https://spanish-books.vercel.app').rstrip('/')
checks, codes = 0, 0
if teacher:
    html = (directory / 'animales-review.html').read_text()
    versions = {slug: digest for digest, slug in re.findall(r'<section data-version="([a-f0-9]{64})" id="([a-z-]+)">', html)}
    assert set(versions) == {book['slug'] for book in books}


def norm(value):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', value)).lower()


def check(page, values):
    global checks
    text = norm(page.get_text())
    for value in values:
        if norm(value) not in text:
            raise ValueError((page.parent.name, page.number+1, value))
        checks += 1


def credit(page, book, index):
    photo = credits[book['slug']][book['pages'][index]['image']]
    if photo['license'].startswith('CC BY'):
        check(page, [photo['credit'], photo['title'], photo['license'], photo['licenseUrl'],
                     'commons.wikimedia.org/?curid=' + str(photo['commonsId'])])


def lesson(page, book):
    global codes
    item = lessons[book['slug']]
    fields = [book['title'], item['goal'], item['home'], item['revisit']]
    for day in item['days']:
        fields.extend(day)
    for word, i in item['targets']:
        fields.extend([word, book['pages'][i]['es'], book['pages'][i]['en']])
        credit(page, book, i)
    check(page, fields)
    pix = page.get_pixmap(matrix=fitz.Matrix(3,3), colorspace=fitz.csGRAY)
    found = zxingcpp.read_barcodes(Image.frombytes('L', (pix.width,pix.height),pix.samples), formats=zxingcpp.BarcodeFormat.QRCode)
    if teacher:
        check(page, ['Offline review', versions[book['slug']][:10], 'Internal review only'])
        assert not found and not page.get_links()
    else:
        assert [v.text for v in found] == [base + '/libros/' + book['slug'] + '/'], (page.number, found)
        codes += 1


for name, count in [('El-Gato',1), ('Animales-lessons',9), ('Animales-low-ink',9), ('Animales-pack',90)]:
    with fitz.open(directory / (name + '.pdf')) as doc:
        assert len(doc) == count
        for page in doc:
            if teacher:
                assert not page.get_links(), (name, page.number)
            assert abs(page.rect.width-792) < 1 and abs(page.rect.height-612) < 1
            for word in page.get_text('words'):
                assert fitz.Rect(*word[:4]) in page.rect, (name,page.number,word[:5])
        if count == 1:
            lesson(doc[0],next(b for b in books if b['slug']=='el-gato'))
            continue
        for index, b in enumerate(books):
            check(doc[0], [b['title'], lessons[b['slug']]['goal']])
            lesson(doc[index+1], b)
            if count == 90:
                cover = 9 + 10 * index
                for i, p in enumerate(b['pages']):
                    check(doc[cover+i], [p['es'],p['en']])
                    credit(doc[cover+i], b, i)
                    if i:
                        for sheet in (7, 8):
                            credit(doc[cover+sheet], b, i)
                for i in (7,8,9):
                    for w in b['vocab']:
                        check(doc[cover+i],[w['es'],w['en']])
                if b['slug']=='el-pato':
                    for i in (4,7,8):
                        check(doc[cover+i], ['Bernard DUPONT','CC BY-SA 2.0','creativecommons.org/licenses/by-sa/2.0/'])
                    assert all('bread' not in norm(doc[cover+i].get_text()) for i in range(10))
                    assert cover + 5 == 74
if teacher:
    with fitz.open(directory / 'Start-here.pdf') as start:
        assert len(start) == 2
        assert not any(page.get_links() for page in start)
        check(start[0], ['Try the two pictures', '¿Cuál juega?', '¿Cuál duerme?', 'animales-review.html'])
        cat = next(b for b in books if b['slug'] == 'el-gato')
        for i in (4, 5):
            credit(start[0], cat, i)
        for i,b in enumerate(books):
            check(start[1],[b['title'],versions[b['slug']][:10],f'Cards {18+10*i}'])
    with (directory / 'Rights-review.csv').open(encoding='utf-8-sig') as handle:
        assets = list(csv.DictReader(handle))
        for b in books:
            entries = [row for row in assets if row['Book'] == b['title']]
            assert len(entries) == 21 and all(row['Edition'] == versions[b['slug']] for row in entries)
            for row in entries:
                name = row['File']
                if name.endswith('.webp'):
                    source = credits[b['slug']][name]
                    assert row['SHA256'] == source['sha256'] and row['Source URL'] == source['source']
                    assert row['Original SHA256'] == source['originalSha256']
                else:
                    clip = audio['books'][b['slug']][name]
                    assert row['SHA256'] == clip['sha256']
                    assert row['Source title or revision'] == audio['sources'][clip['source']]['commit']
        assert len(assets) == 171 and all(row['Rights review']=='Pending' for row in assets)
print(f'{checks} text checks, {codes} reader codes, teacher edition = {teacher}')
