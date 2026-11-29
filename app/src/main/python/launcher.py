"""Start one MixDeck web server inside the Android app (called from MainActivity).

MainActivity copies the web apps from the APK assets to app storage, so the servers read real files.
"""
import os
import runpy
import sys


def run(app_dir, data_dir, port):
    try:
        os.makedirs(data_dir, exist_ok=True)
        os.environ.update(APP_LOCAL="1", DATA_DIR=data_dir, PORT=str(port))
        sys.path.insert(0, app_dir)
        os.chdir(app_dir)
        runpy.run_path(os.path.join(app_dir, "server.py"), run_name="__main__")  # blocks while the server runs
    except BaseException:  # SystemExit too: show the whole traceback in the app
        import traceback
        raise RuntimeError(traceback.format_exc()) from None
