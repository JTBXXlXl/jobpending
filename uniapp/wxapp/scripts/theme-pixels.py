from pathlib import Path
from PIL import Image, ImageChops
import json

results = []
for path in Path('delivery/theme/before').glob('*.png'):
    other = Path('delivery/theme/after') / path.name
    if not other.exists():
        results.append({'page': path.stem, 'status': 'missing'})
        continue
    before, after = Image.open(path).convert('RGB'), Image.open(other).convert('RGB')
    if before.size != after.size:
        results.append({'page': path.stem, 'status': 'size-different', 'before': before.size, 'after': after.size})
        continue
    diff = ImageChops.difference(before, after)
    count = sum(1 for pixel in diff.getdata() if pixel != (0, 0, 0))
    results.append({'page': path.stem, 'status': 'identical' if not count else 'different', 'changedPixels': count, 'totalPixels': before.width * before.height, 'bounds': diff.getbbox()})
Path('delivery/theme/pixel-diff.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
print('Pixels:', ', '.join(f'{row["page"]}={row["status"]}' for row in results))
