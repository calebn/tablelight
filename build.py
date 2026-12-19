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
firefox_files = ['firefox-storage.mjs']
actual = {p.relative_to(source).as_posix() for p in source.rglob('*')
          if p.is_file() and p.name != '.DS_Store'}
expected = set(files + firefox_files)
if actual != expected:
    raise SystemExit(f'Check extension files before packaging: {actual ^ expected}')


def package(suffix, config, names):
    output = root / 'dist' / f'tablelight{suffix}-{config["version"]}.zip'
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        archive.writestr('manifest.json', json.dumps(config, indent=2) + '\n')
        for name in names:
            if name != 'manifest.json':
                archive.write(source / name, name)
    print(output)


package('', manifest, files)
firefox = manifest.copy()
del firefox['minimum_chrome_version']
firefox['background'] = {'scripts': [manifest['background']['service_worker']]}
firefox['permissions'] = ['activeTab', 'scripting', 'downloads']
firefox['optional_host_permissions'] = ['<all_urls>']
firefox['browser_specific_settings'] = {'gecko': {
    'id': 'tablelight@calebn.github.io',
    'strict_min_version': '142.0',
    'data_collection_permissions': {'required': ['none']},
}}
package('-firefox', firefox, files + firefox_files)
