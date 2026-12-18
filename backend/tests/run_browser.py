"""Exercise the built frontend and API together on a disposable local server."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

import uvicorn


ROOT = Path(__file__).resolve().parents[2]


def run_browser():
    if not (ROOT / "frontend/dist/index.html").is_file():
        raise SystemExit("Build the frontend before running the browser tests.")
    sys.path.insert(0, str(ROOT / "backend"))
    with tempfile.TemporaryDirectory() as folder:
        os.environ.update(
            ENVIRONMENT="development",
            DATABASE_URL="sqlite:///" + (Path(folder) / "browser.db").as_posix(),
            UPLOAD_DIR=str(Path(folder) / "uploads"),
        )
        from app.database import engine
        from app.main import app

        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 30
            while not server.started:
                if not thread.is_alive() or time.monotonic() > deadline:
                    raise RuntimeError("Test server failed to start.")
                time.sleep(0.1)
            port = server.servers[0].sockets[0].getsockname()[1]
            return subprocess.run(
                ["node", "frontend/tests/workflow.cjs", f"http://127.0.0.1:{port}"],
                cwd=ROOT,
                timeout=180,
            ).returncode
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            engine.dispose()


if __name__ == "__main__":
    sys.exit(run_browser())
