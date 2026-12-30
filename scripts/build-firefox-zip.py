"""Makes the file to upload to addons.mozilla.org: for-distribution/mega-exploding-frog-<version>.zip

    python scripts/build-firefox-zip.py

Nothing is minified or generated, so what is in the file is the source. The
licence and credits go in too, as the GPL asks.
"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "Shared (Extension)" / "Resources"
LEAVE_OUT = {"manifest-comments.md", ".DS_Store"}

version = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))["version"]
target = ROOT / "for-distribution" / f"mega-exploding-frog-{version}.zip"
target.parent.mkdir(exist_ok=True)

files = [(p, p.relative_to(SOURCE).as_posix()) for p in sorted(SOURCE.rglob("*")) if p.is_file() and p.name not in LEAVE_OUT]
files += [(ROOT / name, name) for name in ("LICENSE", "NOTICE.md")]
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as package:
    for path, name in files:
        package.write(path, name)
print(f"{target} ({len(files)} files, {target.stat().st_size / 1e6:.1f} MB)")
