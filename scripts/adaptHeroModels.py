"""Rig the latest exports/*.glb files and update the game's public model paths."""

from pathlib import Path
import os
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]


def blender_executable():
    configured = os.environ.get('BLENDER_BIN')
    if configured and Path(configured).exists():
        return configured
    found = shutil.which('blender')
    if found:
        return found
    mac_app = Path('/Applications/Blender.app/Contents/MacOS/Blender')
    if mac_app.exists():
        return str(mac_app)
    raise SystemExit('Blender was not found. Set BLENDER_BIN to your Blender executable.')


def main():
    blender = blender_executable()
    for source_name, output_name in (('Luffy.glb', 'luffy.glb'), ('Shanks.glb', 'shanks.glb')):
        source = ROOT / 'exports' / source_name
        if not source.is_file():
            raise SystemExit(f'Missing current source model: {source}')
        raw_output = ROOT / 'work' / 'rigged' / source_name
        final_output = ROOT / 'public' / 'models' / output_name
        subprocess.run([
            blender, '--background', '--factory-startup', '--python', str(ROOT / 'scripts' / 'rigHeroModels.py'),
            '--', str(source.relative_to(ROOT)), str(raw_output.relative_to(ROOT)),
        ], cwd=ROOT, check=True)
        subprocess.run([
            sys.executable, str(ROOT / 'scripts' / 'packHeroGlb.py'), str(raw_output), str(final_output),
        ], cwd=ROOT, check=True)
        print(f'Active game character updated: {final_output.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
