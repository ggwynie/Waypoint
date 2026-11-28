"""Vercel entrypoint for the FastAPI service (a second Vercel project with Root Directory = repository root).

The API and its shared core are workspace packages, so their source folders go on the path here instead of
relying on editable installs, whose paths point at the build machine.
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
