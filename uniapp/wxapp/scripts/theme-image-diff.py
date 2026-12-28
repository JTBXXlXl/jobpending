"""Report every changed pixel, without masks or image rescaling."""
import json
import sys
from PIL import Image, ImageChops

before, after = [Image.open(name).convert('RGB') for name in sys.argv[1:3]]
if before.size != after.size:
    print(json.dumps({'sameSize': False, 'before': before.size, 'after': after.size}))
else:
    diff = ImageChops.difference(before, after)
    values = [max(pixel) for pixel in diff.get_flattened_data() if any(pixel)]
    print(json.dumps({'sameSize': True, 'changedPixels': len(values), 'maxChannelDelta': max(values, default=0), 'bounds': diff.getbbox()}))
