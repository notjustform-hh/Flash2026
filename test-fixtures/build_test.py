#!/usr/bin/env python3
"""Build a test .nj project that exercises the play-start race fix.

Case: a mint rectangle on stage, a script at frame 1 that calls
`self.stop()` and wires a click listener so tapping the rect resumes
playback. If the fix is working the Play button should PLANT the
playhead at frame 1 on the first click (no fraction-of-a-frame twitch)
and clicking the rect should smoothly advance through the timeline,
wrap, and stop again at frame 1.
"""
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

# nanoid-style 8-char ids; hand-picked so the file is deterministic
MAIN_SYM   = "mainS001"
ACT_LAYER  = "actL0001"
ART_LAYER  = "artL0001"
KF_ACT_1   = "kfA00001"   # placeholder keyframe on actions (not used)
KF_ART_1   = "kfR00001"
SCRIPT_1   = "sc000001"
RECT_1     = "rc000001"

SCRIPT_SRC = """// Test: play-start race
// If Play twitches the playhead forward, the fix is not working.
// Expected: pressing Play leaves the playhead planted at frame 1.
// Clicking the rectangle starts playback; it loops back to frame 1
// where this script stops it again.
self.stop();
self.exposed.rect.on('click', function () {
  self.play();
});
"""

def identity_transform(x=0, y=0):
    return {
        "x": x, "y": y,
        "scaleX": 1, "scaleY": 1,
        "rotation": 0, "alpha": 1,
        "visible": True,
    }

def rect_path(x, y, w, h):
    return f"M{x},{y} H{x + w} V{y + h} H{x} Z"

rect_w, rect_h = 180, 120
rectangle = {
    "kind": "shape",
    "id": RECT_1,
    "instanceName": "rect",
    "transform": identity_transform(x=270, y=165),
    "d": rect_path(0, 0, rect_w, rect_h),
    "fill":   "#a2d4ce",
    "stroke": "#0e0e0e",
    "strokeWidth": 1,
    "bounds": {"x": 0, "y": 0, "width": rect_w, "height": rect_h},
    "shapeKind": "rect",
    "cornerRadius": 0,
}

actions_layer = {
    "id": ACT_LAYER,
    "name": "Actions",
    "kind": "actions",
    "visible": True,
    "locked": False,
    "spans": [
        {
            "type": "script",
            "id": SCRIPT_1,
            "start": 1,
            "length": 1,
            "source": SCRIPT_SRC,
        },
    ],
}

art_layer = {
    "id": ART_LAYER,
    "name": "Layer 1",
    "kind": "normal",
    "visible": True,
    "locked": False,
    "spans": [
        {
            "type": "keyframe",
            "id": KF_ART_1,
            "start": 1,
            "length": 30,
            "nodes": [rectangle],
        },
    ],
}

main_symbol = {
    "id": MAIN_SYM,
    "name": "MainTimeline",
    "type": "MovieClip",
    "fps": 24,
    "totalFrames": 30,
    "layers": [actions_layer, art_layer],
}

doc = {
    "version": 1,
    "name": "play-race-test",
    "stage": {"width": 720, "height": 450, "background": "#ffffff", "fps": 24},
    "symbols": {MAIN_SYM: main_symbol},
    "assets": {},
    "rootSymbolId": MAIN_SYM,
    "settings": {},
}

manifest = {
    "version": 1,
    "createdWith": "Flash2026 test-fixtures",
    "savedAt": datetime.now(timezone.utc).isoformat(),
}

out = Path(__file__).parent / "play-race-test.nj"
with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    zf.writestr("manifest.json", json.dumps(manifest, indent=2))
    zf.writestr("movie.json",    json.dumps(doc, indent=2))

print(f"Wrote {out} ({out.stat().st_size} bytes)")
