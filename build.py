import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
source = root / 'extension'
manifest = json.loads((source / 'manifest.json').read_text())
files = [
    'manifest.json', 'worker.js', 'bounds.js', 'capture.html', 'capture.css',
    'capture.js', 'archive.mjs', 'candidates.mjs', 'chat.mjs', 'collector.mjs',
    'requests.js', 'session.mjs', 'effects.mjs', 'match.mjs',
    'icons/16.png', 'icons/32.png', 'icons/48.png', 'icons/128.png',
]
actual = {p.relative_to(source).as_posix() for p in source.rglob('*')
          if p.is_file() and p.name != '.DS_Store'}
if actual != set(files):
    raise SystemExit(f'Check extension files before packaging: {actual ^ set(files)}')

output = root / 'dist' / f'tablelight-{manifest["version"]}.zip'
output.parent.mkdir(exist_ok=True)
with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
    for name in files:
        archive.write(source / name, name)
print(output)
