"""Start one MixDeck web server inside the Android app (called from MainActivity)."""
import importlib
import os
import runpy
import sys

PKG = {"x32": "app_x32", "sq": "app_sq"}


def run(kind, data_dir, port):
    try:
        _run(kind, data_dir, port)
    except BaseException:  # SystemExit too: show the whole traceback in the app
        import traceback
        raise RuntimeError(traceback.format_exc()) from None


def _run(kind, data_dir, port):
    pkg = importlib.import_module(PKG.get(kind, "app_x32"))
    d = os.path.dirname(pkg.__file__)
    data = os.path.join(data_dir, kind)
    os.makedirs(data, exist_ok=True)
    os.environ.update(APP_LOCAL="1", DATA_DIR=data, PORT=str(port))
    sys.path.insert(0, d)
    os.chdir(d)
    runpy.run_path(os.path.join(d, "server.py"), run_name="__main__")  # blocks while the server runs
