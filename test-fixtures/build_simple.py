#!/usr/bin/env python3
"""Minimal simple-scene test — one rectangle, no scripts, no interactions.
Exports a small .nj and a standalone HTML to verify static rendering works."""
import json, zipfile
from datetime import datetime, timezone
from pathlib import Path

MAIN = "simpleMS"
LAYER = "simpleL1"
KF = "simpleKF1"
RECT = "simpleR1"

doc = {
    "version": 1,
    "name": "simple-scene",
    "stage": {"width": 720, "height": 450, "background": "#ffffff", "fps": 24},
    "symbols": {MAIN: {
        "id": MAIN, "name": "MainTimeline", "type": "MovieClip",
        "fps": 24, "totalFrames": 30,
        "layers": [{
            "id": LAYER, "name": "Layer 1", "kind": "normal",
            "visible": True, "locked": False,
            "spans": [{
                "type": "keyframe", "id": KF, "start": 1, "length": 30,
                "nodes": [{
                    "kind": "shape", "id": RECT,
                    "transform": {"x": 260, "y": 165, "scaleX": 1, "scaleY": 1, "rotation": 0, "alpha": 1, "visible": True},
                    "d": "M0,0 H200 V120 H0 Z",
                    "fill": "#ff5555", "stroke": "#0e0e0e", "strokeWidth": 2,
                    "bounds": {"x": 0, "y": 0, "width": 200, "height": 120},
                    "shapeKind": "rect",
                }],
            }],
        }],
    }},
    "assets": {},
    "rootSymbolId": MAIN,
    "settings": {},
}

here = Path(__file__).parent
with zipfile.ZipFile(here / "simple-scene.nj", "w", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr("manifest.json", json.dumps({"version":1,"createdWith":"test","savedAt":datetime.now(timezone.utc).isoformat()}))
    zf.writestr("movie.json", json.dumps(doc))
print("Wrote simple-scene.nj")
