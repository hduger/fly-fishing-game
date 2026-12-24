"""Shrinks Poly Haven texture sets into the two images per material the game loads.

    python3 tools/pack_textures.py <folder of 2k jpgs> src/textures

<name>.webp        colour, slightly darkened in the crevices
<name>_maps.webp   a grey 2 x 2 sheet of 1024 px maps: normal x | normal y over height | roughness.
                   Grey, because WebP blurs colour and would smear a normal map.
"""
import sys
from PIL import Image, ImageChops

src, out = sys.argv[1:3]
SETS = {'ganges_river_pebbles': ('pebbles', 2048), 'rock_boulder_dry': ('boulder', 1024), 'mossy_rock': ('moss', 1024)}

for asset, (name, size) in SETS.items():
    get = lambda kind, mode: Image.open(f'{src}/{asset}_{kind}_2k.jpg').convert(mode)
    ao = get('ao', 'L').point(lambda v: round(255 * (v / 255) ** 0.8))
    ImageChops.multiply(get('diff', 'RGB'), Image.merge('RGB', [ao] * 3)).resize((size, size), Image.LANCZOS).save(f'{out}/{name}.webp', quality=80, method=6)
    nx, ny, _ = get('nor_dx', 'RGB').split()  # DirectX style: y points down the image, as v does here
    sheet = Image.new('L', (2048, 2048))
    lo, hi = get('disp', 'L').getextrema()
    height = get('disp', 'L').point(lambda v: round(255 * (v - lo) / max(1, hi - lo)))
    for i, m in enumerate([nx, ny, height, get('rough', 'L')]):
        sheet.paste(m.resize((1024, 1024), Image.LANCZOS), (i % 2 * 1024, i // 2 * 1024))
    sheet.save(f'{out}/{name}_maps.webp', quality=78, method=6)
