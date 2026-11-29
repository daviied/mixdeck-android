"""Copy the two web apps into the Android assets (the app copies them to its storage).

Run from the repo root: python tools/sync.py
Sources: ../X32 App/app and ../SQ5 App/app (sibling folders).
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "app/src/main/assets/web"
SRC = {"x32": ROOT.parent / "X32 App/app", "sq": ROOT.parent / "SQ5 App/app"}

for name, src in SRC.items():
    dst = WEB / name
    if not src.is_dir():
        raise SystemExit(f"Missing {src}")
    shutil.rmtree(dst, ignore_errors=True)
    shutil.copytree(src, dst, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    print("synced", name)
