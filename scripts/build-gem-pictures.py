# Makes data/gem-pictures.json: a small grey copy of the picture of each support gem, for the sockets of the skills panel (src/gemSockets.js).
# Run: python -I scripts/build-gem-pictures.py <folder> <out file>
# <folder> has files.json (rows of name, file) and icons/ with the pictures of the export at repoe-fork.github.io/poe2.
import base64, colorsys, datetime, json, os, sys, zlib
from PIL import Image
folder, out = sys.argv[1], sys.argv[2]
N = 32  # points for the side of a picture
names = {}
for x in json.load(open(folder + '/files.json', encoding='utf8')):
    if os.path.exists(folder + '/icons/' + x['file']): names.setdefault(x['file'], []).append(x['name'])
pics, data = [], []
for f, list_ in sorted(names.items(), key=lambda e: e[1][0]):
    p = Image.new('RGBA', (88, 88), (15, 15, 15, 255))
    p.alpha_composite(Image.open(folder + '/icons/' + f).convert('RGBA').resize((88, 88), Image.LANCZOS))
    p = p.convert('RGB').resize((N, N), Image.BOX)
    red = green = blue = weight = 0
    for j in range(N):
        for i in range(N):
            r, g, b = p.getpixel((i, j))
            if (i - 15.5) ** 2 + (j - 15.5) ** 2 < 210:
                w = max(r, g, b) - min(r, g, b) + 0.001
                red += r * w; green += g * w; blue += b * w; weight += w
    hue = round(colorsys.rgb_to_hsv(red / weight / 255, green / weight / 255, blue / weight / 255)[0] * 360)
    data.append(bytes(round(0.3 * r + 0.6 * g + 0.1 * b) for r, g, b in p.getdata()))
    pics.append([sorted(set(list_)), hue])
json.dump({'asOf': datetime.date.today().isoformat(), 'source': 'repoe-fork.github.io/poe2', 'size': N, 'pics': pics, 'data': base64.b64encode(zlib.compress(b''.join(data), 9)).decode()}, open(out, 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(pics), 'pictures')
