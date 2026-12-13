/* Styles for the printable books (US Letter, landscape). Kept as a string so
   the same styles work in the static free sample and in the paid /api/pack page. */
module.exports = `
@page { size: 11in 8.5in; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #e9e4da; font-family: 'Andika', 'Trebuchet MS', Verdana, sans-serif; color: #1f2a44; }
.toolbar { position: sticky; top: 0; z-index: 5; background: #1f2a44; color: #fff; padding: 12px 18px; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-family: 'Fredoka', 'Trebuchet MS', sans-serif; }
.toolbar strong { font-size: 1.05rem; }
.toolbar span { opacity: .8; font-size: .9rem; flex: 1; min-width: 200px; }
.toolbar button, .toolbar a { background: #ffc93c; color: #1f2a44; border: 0; border-radius: 999px; padding: 10px 20px; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; }
.toolbar a { background: transparent; color: #fff; border: 1.5px solid rgba(255,255,255,.5); }
.sheet { width: 11in; height: 8.5in; margin: 18px auto; background: #fff; position: relative; overflow: hidden; padding: .5in; display: flex; flex-direction: column; box-shadow: 0 6px 24px rgba(0,0,0,.18); page-break-after: always; break-after: page; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
.foot { position: absolute; left: .5in; right: .5in; bottom: .22in; display: flex; justify-content: space-between; font-size: 8.5pt; color: #8a8fa3; }
.band { position: absolute; left: 0; top: 0; bottom: 0; width: .18in; background: var(--c, #ff6b4a); }
h1, h2, h3 { font-family: 'Fredoka', 'Trebuchet MS', sans-serif; margin: 0; }

.pic { background: #f6f1e7; border-radius: .22in; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pic.empty { font-size: 110pt; background: color-mix(in srgb, var(--c, #ff6b4a) 16%, #fff); }

.cover { align-items: center; justify-content: center; text-align: center; gap: .16in; }
.cover h1 { font-size: 50pt; line-height: 1.05; }
.cover .en { font-size: 18pt; color: #5b6480; }
.chip { display: inline-block; background: color-mix(in srgb, var(--c, #ff6b4a) 18%, #fff); border-radius: 999px; padding: 4px 16px; font-size: 11pt; font-family: 'Fredoka', sans-serif; font-weight: 600; }

.story { flex-direction: row; gap: .4in; align-items: center; }
.story .pic { flex: 0 0 auto; }
.story .words { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: .3in; padding-bottom: .3in; }
.story .es { font-size: 40pt; line-height: 1.25; font-weight: 700; letter-spacing: .01em; }
.story .syl { font-size: 84pt; line-height: 1; font-weight: 700; color: var(--c, #ff6b4a); }
.story .es b { color: var(--c, #ff6b4a); font-weight: 700; }
.story .en { font-size: 15pt; color: #6b728c; border-top: 2px dotted #d5d0c4; padding-top: .16in; }

.sheet > h2 { font-size: 26pt; margin-bottom: .05in; }
.sheet > .sub { font-size: 12pt; color: #6b728c; margin-bottom: .2in; }
.grid6 { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr); gap: .22in; padding-bottom: .25in; min-height: 0; }
.card { border: 2.5px solid color-mix(in srgb, var(--c, #ff6b4a) 55%, #fff); border-radius: .2in; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: .12in; text-align: center; min-height: 0; }
.card .pic { width: 100%; flex: 1; min-height: 0; margin-bottom: .08in; }
.card .pic.emoji { font-size: 54pt; background: color-mix(in srgb, var(--c, #ff6b4a) 12%, #fff); }
.photo-credit { display:block; color:#344d58; font-size:9pt; text-align:center; line-height:1.3; }
.photo-credit a { color:inherit; }
.story > .photo-credit { position:absolute; left:.5in; right:.5in; bottom:.56in; padding-bottom:4px; }
.pic img[src$="/page-04-grass.webp"] { transform:scale(2); transform-origin:30% 51%; }
.card .pic img:is([src$="/page-02-wild.webp"], [src$="-field.webp"]) { object-fit:contain; }
.photo-credit span { display:block; }
.card .photo-credit, .lesson small.photo-credit { font: 7.5pt/1.14 sans-serif; letter-spacing:normal; text-transform:none; overflow-wrap:anywhere; }
.lesson small.photo-credit { margin-top:.04in; color:#344d58; text-align:left; }
@media print {
  .photo-credit a:last-of-type::after { content:" " attr(href); display:block; }
}
.card .w { font-size: 24pt; font-weight: 700; line-height: 1.1; }
.card .t { font-size: 11pt; color: #6b728c; }
.cut .card { border: 2px dashed #9aa0b5; border-radius: 0; }
.cut .grid6 { gap: 0; }

.trace { display: grid; grid-template-columns: 1fr 1fr; gap: .1in .5in; flex: 1; align-content: start; }
.trace .row { border-bottom: 2px solid #c9cfdf; background: linear-gradient(to bottom, transparent 49%, #e3e7f2 49%, #e3e7f2 51%, transparent 51%); height: .95in; display: flex; align-items: flex-end; gap: .3in; padding: 0 .1in; }
.trace .row span { font-size: 46pt; line-height: .95in; color: #c3c8d6; font-weight: 400; letter-spacing: .06em; white-space: nowrap; }
.trace .row small { font-size: 10pt; color: #8a8fa3; margin-left: auto; padding-bottom: 6px; white-space: nowrap; }
.talk { margin: .16in 0 .28in; background: #fff7e0; border-radius: .16in; padding: .14in .2in; font-size: 11.5pt; line-height: 1.45; }
.talk b { font-family: 'Fredoka', sans-serif; }

.guide { font-size: 12.5pt; line-height: 1.5; }
.guide h1 { font-size: 30pt; margin-bottom: .12in; }
.guide .cols { display: grid; grid-template-columns: 1fr 1fr; gap: .2in .45in; flex: 1; align-content: start; }
.guide h3 { font-size: 14pt; margin-bottom: 2px; color: var(--c, #ff6b4a); }
.guide p { margin: 0; }
.plan { width: 100%; border-collapse: collapse; margin: .12in 0 .16in; font-size: 12pt; }
.plan th, .plan td { text-align: left; vertical-align: top; padding: .09in .12in; border-bottom: 1.5px solid #e6e1d6; }
.plan th { white-space: nowrap; color: var(--c, #ff6b4a); font-family: 'Fredoka', sans-serif; width: 2.1in; }
.toc { columns: 2; margin: .1in 0 0; padding-left: 1.2em; font-size: 13pt; line-height: 1.7; }

.cert { align-items: center; justify-content: center; text-align: center; gap: .14in; border: .14in solid color-mix(in srgb, var(--c, #ff6b4a) 60%, #fff); }
.cert .medal { font-size: 80pt; line-height: 1; }
.cert h1 { font-size: 38pt; }
.cert .line { width: 5in; border-bottom: 2px solid #1f2a44; height: .55in; }
.cert p { margin: 0; font-size: 14pt; color: #5b6480; }
.stars { display: flex; gap: .12in; flex-wrap: wrap; justify-content: center; max-width: 8in; }
.stars div { width: .95in; font-size: 8.5pt; color: #5b6480; line-height: 1.2; }
.stars div i { display: block; font-style: normal; font-size: 26pt; color: #d9dce6; }

/* Teacher sheets: keep each cue, translation and response on the same line of sight. */
.lesson, .start { color: #19374a; font: 11pt/1.33 'Andika', sans-serif; padding: .38in .52in .52in; justify-content: space-between; }
.lesson header, .lesson header a, .lesson figure, .pair, .practice { display: flex; align-items: center; gap: .16in; }
.lesson header { justify-content: space-between; }
.lesson small, .start small { color: #116550; text-transform: uppercase; font: bold 9pt sans-serif; letter-spacing: .1em; }
.lesson h1, .start h1 { font: 600 28pt/1.1 'Fredoka', sans-serif; margin: .04in 0; }
.lesson header a { font: 9pt/1.5 sans-serif; color: #19374a; text-decoration: none; text-align: right; gap: .08in; }
.lesson header strong, .lesson b, .practice b { display: block; color: #116550; font: 600 12pt/1.3 'Fredoka', sans-serif; }
.lesson header svg { flex-shrink: 0; }
.lesson figure { margin: 0; width: 50%; gap: .12in; padding: .08in; border: 1.5px dashed #7a9992; border-radius: .1in; }
.lesson figure img { width: 2.03in; height: 1.49in; object-fit: contain; }
.lesson figcaption { font-size: 10pt; }
.lesson figcaption b { font-size: 13pt; color: #19374a; margin: .05in 0; }
.lesson table { border-collapse: collapse; width: 100%; text-align: left; font-size: 10.7pt; }
.lesson th, .lesson td { border-bottom: 1px solid #bed2cb; padding: .072in .10in; }
.lesson th { background: #eff6f1; font-weight: 400; width: 1.27in; font-size: 9.5pt; }
.lesson td:first-of-type { width: 3.17in; font-size: 10pt; }
.lesson td b { color: #19374a; }
.practice { align-items: stretch; font-size: 10.5pt; padding-bottom: .04in; }
.practice > div { width: 50%; padding-left: .14in; border-left: 4px solid #e6ac39; }
.lesson .foot, .start .foot { left: .52in; color: #415b68; }
.start { font-size: 13pt; }
.start h1 { font-size: 32pt; }
.start p, .start ol { margin: 0; padding: 0; }
.start li { display: grid; grid-template-columns: 1in 1.55in auto; align-items: center; padding: .096in 0; border-bottom: 1px solid #bed2cb; font-size: 11.5pt; }
.start li span { color: #116550; font-size: 10pt; }
.start .practice { font-size: 11pt; }
.toolbar button[aria-pressed=true] { background: white; outline: 3px solid #e6ac39; }
.lite .sheet:not(.lesson):not(.start) { display: none; }
.lite .lesson figure img { filter: grayscale(1); height: 1.05in; width: 1.5in; }
.lite .lesson th { background: none; }
.lite :is(.lesson, .start), .lite :is(.lesson, .start) * { color: #222; border-color: #888; }
.lite .lesson svg g { fill: #111; }
.lite .lesson:last-of-type { break-after: auto; }

/* Reflow the teacher's cues on a phone, never shrink a printed page. */
@media screen and (max-width: 1055px) {
  .lesson, .start { width: 100%; height: auto; padding: 20px; gap: 22px; overflow-wrap: anywhere; }
  .lesson header, .pair, .practice { flex-direction: column; align-items: stretch; }
  .lesson header a { text-align: left; justify-content: space-between; min-width: 0; }
  .lesson figure, .practice > div { width: 100%; }
  .lesson figure img, .lite .lesson figure img { width: 45%; height: auto; }
  .lesson :is(table, tbody, tr, td, th), .start li { display: block; }
  .lesson th, .lesson td:first-of-type { width: auto; border: 0; }
  .lesson th { display: flex; align-items: baseline; gap: 8px; }
  .lesson td { padding: 6px 10px; }
  .lesson .foot, .start .foot { position: static; }
  .start li b { margin: 0 8px; }
}
@media screen and (max-width: 600px) {
  .toolbar { position: static; gap: 10px; padding: 14px; }
  .toolbar button, .toolbar a { padding: 10px 12px; }
}

@media print {
  html, body { background: #fff; }
  .toolbar { display: none !important; }
  .sheet { margin: 0; box-shadow: none; }
}
`;
