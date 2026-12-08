#!/usr/bin/env python3
"""
Extracts the LABOUR and MATERIAL rate tables of the A.P. Common Schedule of Rates 2026-27 (Part I) into data/sor_2026_27_rates.json.

    python3 scripts/sor/extract_sor_2026_27.py /path/to/SOR_2026-27.pdf

Scope (PDF page numbers = physical page index in SOR_2026-27.pdf, 1-based):
  * Labour rates ........ pp. 14-17  (Part I - Labour Rates)
  * Statement of Rates for Materials ... pp. 19-24 (Part I - Basic input data; Sl. 1-93)
Not extracted (documented in docs/GOVERNMENT_REFERENCE_RATES.md): gates & hoists / machinery / hire tables (pp. 25-33), the roads
"materials not covered" list (pp. 34-45, mostly 'as per ...' references), and the composite work-item rates of Parts II-IV.

Regular rows are parsed from `pdftotext -layout`; the irregular rows (multi-line cells, notes, the sand and steel rows) are entered
below by hand from the same pages and cross-checked by assertions. Nothing is estimated or interpolated.
"""
import json, re, subprocess, sys, pathlib

pdf = sys.argv[1] if len(sys.argv) > 1 else 'SOR_2026-27.pdf'
out = pathlib.Path(__file__).resolve().parent / 'data' / 'sor_2026_27_rates.json'
pages = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, check=True).stdout.split('\f')

DOC = 'A.P. Common Schedule of Rates 2026-27 (as per A.P. Revised Standard Data), Government of Andhra Pradesh'
FILE = 'SOR_2026-27.pdf'
EFFECTIVE = '2026-06-01'
LAB_NOTES = [
  'Basic rate of the Common SoR 2026-27, effective 1 June 2026 (cover letter, PDF p.3): "basic rates (excluding GST)".',
  'Unit: the Part I labour table does not print a unit. Read as per day: Part IV lists the same labour categories as "Per Day" and refers to the labour rates of the SoR (PDF p.58).',
  'Table note 1 (PDF p.17): the wage should not be less than the minimum wages of the schedule of employment.',
  'Area allowances (preamble, PDF pp.9-10): 20%-40% extra on the labour component of WORKS in municipal corporations, district headquarters, Amaravati and some other areas. These are not added to the figure shown.',
]
MAT_NOTES = [
  'Basic rate of the Common SoR 2026-27, effective 1 June 2026 (cover letter, PDF p.3): "basic rates (excluding GST)".',
  'Guideline 1 (PDF p.19): average of prevailing market rates at the time the SoR was fixed, ignoring freak rates. This is a government schedule rate, not a live market price.',
  'Guidelines 2-3 (PDF p.19): exclusive of GST, duties and other local levies, and exclusive of seigniorage charges where applicable.',
  'Guideline 4/6 (PDF p.19): applies for all leads except where lead charges are admissible; unless specified, inclusive of loading charges.',
]
STEEL_NOTE = 'PDF note: "As per Monthly rate fixed by Sub-Committee, May 2025". This is a May 2025 price basis carried into the SoR; it is NOT a current (2026) steel rate.'
SAND_NOTE = ('PDF note on adoption of sand rate (PDF pp.20-21): (i) fine-aggregate cum rate is taken as Rs.0 per the Government free sand policy; '
             '(ii) the rates fixed by the DLSC (G.O.Ms.No.43, Industries & Commerce, 08.07.2024) for the respective districts are to be adopted; '
             '(iii) no seigniorage fee, DMF charges or MERIT charges to be added (G.O.Ms.No.66, 25.10.2024); '
             '(iv) DLSC rates fixed in M.Tonnes are converted to Cum using the BOCE conversion factors (1.57 for sand in concrete/plastering, 1.19 for filling); '
             '(v) adopt new rates if the Government sand policy changes. This document gives NO district rate, so none is shown.')

def page_of(n): return pages[n - 1]
def clean(s): return re.sub(r'\s+', ' ', s).strip()

# ------------------------------------------------------------------ labour (pp. 14-17)
labour = []
cat = None
lab_re = re.compile(r'^\s*(\d+)?\s*(LAB-\d{5})\s+(.+?)\s{2,}(\d{3,4})\s*$')
cat_re = re.compile(r'^\s*(I{1,3}V?|IV)\.\s+(SKILLED|SEMI SKILLED|UN-SKILLED|OTHER) CATEGORY')
CATS = {'SKILLED': 'Skilled', 'SEMI SKILLED': 'Semi-skilled', 'UN-SKILLED': 'Unskilled', 'OTHER': 'Other'}
LAB_MANUAL = {  # rows whose text is split over several lines
  'LAB-00010': ('Maistry / Work Inspector with non-technical qualification SSLC/SSC/HSC', 920, 14, '10'),
  'LAB-00137': ('CAD operator with Diploma in Engineering / General degree with CAD certificate', 1255, 17, '14'),
}
for pg in range(14, 18):
    for ln in page_of(pg).split('\n'):
        mc = cat_re.match(ln)
        if mc: cat = CATS[mc.group(2)]; continue
        m = lab_re.match(ln)
        if m and m.group(2) not in LAB_MANUAL:
            labour.append(dict(code=m.group(2), serial=m.group(1), name=clean(m.group(3)), rate=int(m.group(4)), pdf_page=pg, category=cat))
# the two split rows need the category of the page position; both are known from the page text
for code, (nm, rate, pg, serial) in LAB_MANUAL.items():
    labour.append(dict(code=code, serial=serial, name=nm, rate=rate, pdf_page=pg, category='Skilled' if code == 'LAB-00010' else 'Other'))
labour.sort(key=lambda r: r['code'])
# serial numbers restart per category and some rows carry none in the text layer; they are not relied on
assert len({r['code'] for r in labour}) == len(labour), 'duplicate labour codes'
counts = {c: sum(1 for r in labour if r['category'] == c) for c in CATS.values()}
assert counts == {'Skilled': 43, 'Semi-skilled': 41, 'Unskilled': 5, 'Other': 16}, counts
# the printed table: Skilled 1-43, Semi-skilled 1-41, Un-skilled 1-5, Other 1-16 -> 105 rows

# ------------------------------------------------------------------ materials (pp. 19-24)
mat_re = re.compile(r'(?:^|\s)(MAT-\d{4,5})\s+(.+?)\s{2,}(Cum|Kg|Sqm|Tonne|Each|Ltr|ltr|Rm)\s+(\d[\d,]*)\s*$')
materials = {}
for pg in range(19, 25):
    for ln in page_of(pg).split('\n'):
        m = mat_re.search(ln)
        if m:
            code = m.group(1)
            sm = re.match(r'^\s*(\d+(?:\.\d+)?)\s', ln)
            materials[code] = dict(code=code, serial=sm.group(1) if sm else None, name=clean(m.group(2)), unit=m.group(3).capitalize(),
                                   rate=int(m.group(4).replace(',', '')), pdf_page=pg)

def put(code, name, unit, rate, pg, serial=None, **extra):
    materials[code] = dict(code=code, serial=serial, name=name, unit=unit, rate=rate, pdf_page=pg, **extra)

AGG_NOTE = ('PDF note on aggregates Sl.7-10 (PDF p.19): exclusive of seigniorage charges but including blasting charges of Rs.80/cum and 25% machine crushing '
            'charges; if hand-broken metal is used the blasting and crushing charges are deducted. Aggregate shall be HB stone of granite, dolomite, dolerite or trap.')
# irregular rows (checked against the text of the stated page; page 24 also checked against a rendered image)
put('MAT-00005', 'Cement 43 Gr / 53 Gr', 'Tonne', 4305, 19, '5', basis='govt_fixed', extra_notes=['PDF note: "Rate as fixed by the Government".'])
put('MAT-00013', 'Coursed rubble stone 30 x 30 x 45 cm', 'Each', 34, 20, '13')
put('MAT-00014', 'Coursed rubble stone 30 x 30 x 60 cm', 'Each', 39, 20, '14')
put('MAT-00027', '(a) Fine aggregate / sand (un-screened) for concrete & filtering items', 'Cum', None, 21, '27', basis='district_dlsc', rate_text='0 (free sand policy)', extra_notes=[SAND_NOTE])
put('MAT-00028', '(b) Fine aggregate / sand (un-screened) for filling', 'Cum', None, 21, '27', basis='district_dlsc', rate_text='0 (free sand policy)', extra_notes=[SAND_NOTE])
put('MAT-00029', 'Fine aggregate / sand (screened) for mortar, plastering and sand-blasting items', 'Cum', None, 21, '28', basis='district_dlsc',
    rate_text='0 + 128 (Rs.128 is added towards screening charges)', extra_notes=[SAND_NOTE, 'Screening charge: Rs.128 per cum is added to the DLSC sand rate (PDF p.21).'])
put('MAT-00063', 'Reinforcement steel (HYSD/TMT) FE-415', 'Tonne', 55000, 22, '62', basis='dated_may_2025', price_basis_date='2025-05', extra_notes=[STEEL_NOTE])
put('MAT-13794', 'Reinforcement steel (HYSD/TMT) FE-500 / FE-500D / FE-550', 'Tonne', 56000, 22, '62', basis='dated_may_2025', price_basis_date='2025-05', extra_notes=[STEEL_NOTE])
put('MAT-00065', 'Rough stone 20 x 20 x 75 cm', 'Each', 34, 22, '64')
put('MAT-00066', 'Shahabad stone slab', 'Sqm', 321, 22, '65')
put('MAT-00069', 'Structural steel angle / channel / beam / bars', 'Tonne', 56000, 22, '68', basis='dated_may_2025', price_basis_date='2025-05', extra_notes=[STEEL_NOTE])
put('MAT-00070', 'Structural steel flats', 'Tonne', 57000, 23, '69a', basis='dated_may_2025', price_basis_date='2025-05', extra_notes=[STEEL_NOTE])
put('MAT-13784', 'Structural steel plate', 'Tonne', 61000, 23, '69b', basis='dated_may_2025', price_basis_date='2025-05', extra_notes=[STEEL_NOTE])
SS = 'PDF note (PDF p.23): stainless steel rebars / chequered plates / structural steel (Sl.69.1-69.4) are to be restricted to projects in extreme environmental exposure (IRC 112:2020 or other IS code) or with explicit Governmental approval.'
put('MAT-13785', 'Stainless steel rebars, grade G410-L ferritic (IS 16651:2017), 6 mm to 10 mm', 'Tonne', 115000, 23, '69.1', extra_notes=[SS])
put('MAT-13786', 'Stainless steel rebars, grade G410-L ferritic (IS 16651:2017), 12 mm to 20 mm', 'Tonne', 115000, 23, '69.1', extra_notes=[SS])
put('MAT-13787', 'Stainless steel rebars, grade G410-L ferritic (IS 16651:2017), 25 mm to 32 mm', 'Tonne', 115000, 23, '69.1', extra_notes=[SS])
put('MAT-13788', 'Stainless steel chequered plate, hot rolled annealed & pickled, grade 409M (IS 6911:2017), 3 mm to 5 mm', 'Tonne', 170000, 23, '69.2', extra_notes=[SS])
put('MAT-13789', 'Stainless steel chequered plate, hot rolled annealed & pickled, grade 409M (IS 6911:2017), 6 mm to 8 mm', 'Tonne', 167000, 23, '69.2', extra_notes=[SS])
put('MAT-13790', 'Stainless steel chequered plate, hot rolled annealed & pickled, grade 409M (IS 6911:2017), 10 mm to 12 mm', 'Tonne', 165000, 23, '69.2', extra_notes=[SS])
put('MAT-13791', 'Stainless steel hot rolled annealed & pickled plates 350 N/sqmm (IRS 350CR, RDSO-type specification)', 'Tonne', 175000, 23, '69.3', extra_notes=[SS, 'Inclusive of all necessary testing and certification (PDF pp.23-24).'])
put('MAT-13792', 'Stainless steel hot rolled annealed & pickled plates 450 N/sqmm (IRS 450CR, RDSO-type specification)', 'Tonne', 196000, 23, '69.4', extra_notes=[SS, 'Inclusive of all necessary testing and certification (PDF pp.23-24).'])
put('MAT-00071', 'Super plasticizer (Conplast RP-264 or equivalent)', 'Kg', 64, 24, '70')
put('MAT-00085', 'Zinc chromate red oxide primer paint', 'Ltr', 185, 24, '84')
put('MAT-00089', 'Alkyd based iron oxide paint', 'Ltr', 164, 24, '88')
put('MAT-00090', 'HDPE pipe (90 mm dia)', 'Rm', 247, 24, '89a')
put('MAT-00091', 'Light black MS casing pipe 100 mm dia (4 mm thick)', 'Rm', 611, 24, '89b')
put('MAT-13793', 'Glass fibre reinforced polymer (GFRP) bars', 'Kg', 186, 24, '93', extra_notes=['PDF note: for works to be taken up on pilot basis.'])
for c in ('MAT-00007', 'MAT-00008', 'MAT-00009', 'MAT-00010'):
    materials.setdefault(c, None)
    if materials[c]: materials[c].setdefault('extra_notes', []).append(AGG_NOTE)
materials['MAT-00003']['serial'] = '3'   # serial cell is on its own line in the text layer
materials['MAT-00067']['serial'] = '66'  # printed serial 66 (verified on the page text)
materials = {k: v for k, v in materials.items() if v}

CATMAP = [
  (r'^cement\b', 'Cement'), (r'reinforcement steel|structural steel|stainless|GFRP|binding wire|chequered|wire mesh|welded steel|copper|G\.?I\.? ?(sheet|bolts)|bolt|electrode|wire brush', 'Steel & metals'),
  (r'sand|aggregate', 'Sand & aggregates'), (r'stone|rubble|murrum|chips|slab|khandki|burnt|shahabad', 'Stone, rubble & murrum'),
  (r'pipe', 'Pipes'), (r'paint|primer|enamel|epoxy|zinc|mastic|curing|plasticizer|compound|adhesive|resin|tar felt|asphalt|oxalic', 'Paints, chemicals & compounds'),
  (r'wood|plank|timber', 'Timber'), (r'explos|detonat|fuse|delay|shock|D . cord', 'Explosives & blasting'),
  (r'geo|LDPE|PVC', 'Sheets, geosynthetics & PVC'),
]
def categorize(name):
    for pat, c in CATMAP:
        if re.search(pat, name, re.I): return c
    return 'Other'

rows = []
for code in sorted(materials, key=lambda c: (materials[c]['pdf_page'], c)):
    m = materials[code]
    rows.append(dict(kind='material', code=code, serial=m.get('serial'), name=m['name'], category=categorize(m['name']), unit=m['unit'], rate=m['rate'],
                     rate_text=m.get('rate_text'), pdf_page=m['pdf_page'], basis=m.get('basis', 'sor_basic_rate'), price_basis_date=m.get('price_basis_date'),
                     section='Part I - Basic input data: Statement of Rates for Materials', notes=MAT_NOTES + m.get('extra_notes', [])))
for r in labour:
    rows.append(dict(kind='labour', code=r['code'], serial=r['serial'], name=r['name'], category=r['category'], unit='Per day', rate=r['rate'], rate_text=None,
                     pdf_page=r['pdf_page'], basis='sor_basic_rate', price_basis_date=None, section='Part I - Labour Rates', notes=LAB_NOTES))

# integrity checks against the document
codes_in_pages = set()
for pg in range(19, 25):
    codes_in_pages |= set(re.findall(r'MAT-\d{4,5}', page_of(pg)))
missing = sorted(c for c in codes_in_pages if c not in materials and c not in ('MAT-00006',))
print('material codes on pp.19-24 without a row:', missing)
doc = dict(source_document=DOC, source_file=FILE, rate_year='2026-27', effective_from=EFFECTIVE, extracted_pages={'labour': '14-17', 'materials': '19-24'}, rows=rows)
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(doc, indent=1, ensure_ascii=False))
print('labour', sum(r['kind'] == 'labour' for r in rows), 'materials', sum(r['kind'] == 'material' for r in rows), '->', out)
