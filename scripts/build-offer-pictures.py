# Makes data/offer-pictures.json: a small copy of the picture of each item in the price lists, for the match of the Ritual offers (src/offerMatch.js).
# Run: python -I scripts/build-offer-pictures.py <folder> <out file>
# <folder> has icons.json (rows of name, list, file) and icons/ with the pictures.
import base64, datetime, json, sys, zlib
from PIL import Image
folder, out = sys.argv[1], sys.argv[2]
SIZES = {(80, 80): (1, 1), (212, 212): (1, 1), (212, 420): (1, 2), (108, 108): (1, 1)}
rows, data = {}, []
for x in json.load(open(folder + '/icons.json', encoding='utf8')):
    r = rows.setdefault(x['file'], {'names': [], 'list': x['list']})
    if x['name'] not in r['names']: r['names'].append(x['name'])
pics = []
for f, r in rows.items():
    p = Image.open(folder + '/icons/' + f).convert('RGBA')
    w, h = SIZES.get(p.size) or (round(p.size[0] / 47), round(p.size[1] / 47))
    n = 12 if w * h == 1 else 8  # samples for the side of a cell
    data.append(p.resize((n * w, n * h), Image.BOX).tobytes())
    pics.append([r['names'], r['list'], w, h])
json.dump({'asOf': datetime.date.today().isoformat(), 'source': 'poe.ninja price lists', 'one': 12, 'more': 8, 'pics': pics, 'data': base64.b64encode(zlib.compress(b''.join(data), 9)).decode()}, open(out, 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(pics), 'pictures')
