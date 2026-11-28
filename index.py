"""Vercel entrypoint for the api service.

Workspace source folders go on the path because editable installs point at the build machine.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
for folder in ("packages/core", "apps/api"):
    path = str(ROOT / folder)
    if path not in sys.path:
        sys.path.insert(0, path)

from waypoint_api.main import app  # noqa: E402

__all__ = ["app"]
