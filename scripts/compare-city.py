"""Reproduce the Dutch block in the World Design study, offline after download."""
import argparse
import hashlib
import json
import subprocess
import sys
import zipfile
from pathlib import Path

URL = "https://data.3dbag.nl/v20261215/tiles/9/430/594/9-430-594-obj.zip"
ARCHIVE = "da56f3b0966ff6d6ae196ea49e5bf3e35e1e4c2107d49fb963b27de6983727ee"
CREDIT = ("© 3DBAG by tudelft3d and 3DGI. https://docs.3dbag.nl/en/copyright/ "
          "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ "
          "v20261215, tile 9-430-594, clipped, triangulated and translated.")

def main():
    cli = argparse.ArgumentParser(description=__doc__, epilog="Input archive from " + URL)
    cli.add_argument('archive', type=Path)
    cli.add_argument('output', type=Path, help="New directory for source and two local meshes")
    opts = cli.parse_args()
    if hashlib.sha256(opts.archive.read_bytes()).hexdigest() != ARCHIVE:
        cli.error("Expected the original v20261215 download. Verify the version and checksum.")
    opts.output.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(opts.archive) as bundle:
        for tier,expected in [(12,8507),(22,37846)]:
            name = f"9-430-594-lod{tier}.obj"
            source = opts.output / name
            source.write_bytes(bundle.read(name))
            cropped = opts.output / f"lod{tier}.obj"
            subprocess.run([sys.executable, str(Path(__file__).with_name('city-tile.py')),
                            str(source), str(cropped), '--credit', CREDIT,
                            '--bounds','121070','487000','121310','487240',
                            '--origin','121190','487120','0'], check=True)
            report = json.loads(cropped.with_suffix('.json').read_text())
            with cropped.open() as stream:
                objects = {s.strip() for s in stream if s.startswith('o ')}
            if len(objects) != 191 or report['triangles'] != expected:
                raise RuntimeError("Unexpected building or triangle count")
            print(len(objects), 'building objects,', report['texture_coordinates'], 'UV coordinates')

if __name__ == '__main__':
    main()
