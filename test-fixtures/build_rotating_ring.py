#!/usr/bin/env python3
"""Template: one rectangle cloned 20 times into a rotating ring.

Demonstrates:
  - self.exposed.<name>   — reach a named node
  - duplicate({ x, y, rotation })  — runtime spawn
  - self.scope.*          — persist refs across frame scripts
  - self.on('enterFrame') — per-frame update
  - .visible = false      — hide the source "master" from the stage

Drop the emitted .nj into the app's Open dialog to inspect + remix.
"""
import json, zipfile
from datetime import datetime, timezone
from pathlib import Path

# Fixed ids so the same file is reproducible.
MAIN   = "ringMain"
ACT_L  = "ringAct1"
ART_L  = "ringArt1"
KF_ACT = "ringKfA1"
KF_ART = "ringKfR1"
SCRIPT = "ringSc01"
BLADE  = "ringBl01"

SCRIPT_SRC = """// Ring of 20 rotating rectangles.
// The master 'blade' rect is invisible; 20 clones form the ring.
self.scope.blades = [];
self.scope.count = 20;
self.scope.cx = 360;            // stage center x (720 / 2)
self.scope.cy = 225;            // stage center y (450 / 2)
self.scope.radius = 140;        // ring radius in px

for (var i = 0; i < self.scope.count; i++) {
  var a = (i / self.scope.count) * Math.PI * 2;
  var clone = self.exposed.blade.duplicate({
    x: self.scope.cx + Math.cos(a) * self.scope.radius,
    y: self.scope.cy + Math.sin(a) * self.scope.radius,
    rotation: a,
  });
  if (clone) self.scope.blades.push(clone);
}

// Hide the original so only the ring shows.
self.exposed.blade.visible = false;

// Rotate the whole formation — phase advances with the playhead.
self.on('enterFrame', function () {
  var rotSpeed = 0.03;                    // radians per frame
  var phase = self.currentFrame * rotSpeed;
  var n = self.scope.blades.length;
  for (var i = 0; i < n; i++) {
    var a = (i / self.scope.count) * Math.PI * 2 + phase;
    self.scope.blades[i].x = self.scope.cx + Math.cos(a) * self.scope.radius;
    self.scope.blades[i].y = self.scope.cy + Math.sin(a) * self.scope.radius;
    self.scope.blades[i].rotation = a;
  }
});
"""

# Rectangle centered on its own origin so transform.x/y IS the pivot point,
# and rotation turns the blade around that center. Bounds extend into the
# negative quadrant; the path mirrors that.
BLADE_W, BLADE_H = 18, 56
blade_path = f"M{-BLADE_W/2},{-BLADE_H/2} H{BLADE_W/2} V{BLADE_H/2} H{-BLADE_W/2} Z"

doc = {
    "version": 1,
    "name": "rotating-ring",
    "stage": {"width": 720, "height": 450, "background": "#0e0e0e", "fps": 24},
    "symbols": {MAIN: {
        "id": MAIN,
        "name": "MainTimeline",
        "type": "MovieClip",
        "fps": 24,
        "totalFrames": 120,
        "layers": [
            {
                "id": ACT_L, "name": "Actions", "kind": "actions",
                "visible": True, "locked": False,
                "spans": [
                    {"type": "keyframe", "id": KF_ACT, "start": 1, "length": 1, "nodes": []},
                    {"type": "script", "id": SCRIPT, "start": 1, "length": 1, "source": SCRIPT_SRC},
                ],
            },
            {
                "id": ART_L, "name": "Blade", "kind": "normal",
                "visible": True, "locked": False,
                "spans": [{
                    "type": "keyframe", "id": KF_ART, "start": 1, "length": 120,
                    "nodes": [{
                        "kind": "shape", "id": BLADE, "instanceName": "blade",
                        "transform": {
                            "x": 360, "y": 225,              # sits at stage center while hidden
                            "scaleX": 1, "scaleY": 1,
                            "rotation": 0, "alpha": 1, "visible": True,
                        },
                        "d": blade_path,
                        "fill": "#a2d4ce",
                        "stroke": None,
                        "strokeWidth": 0,
                        "bounds": {
                            "x": -BLADE_W/2, "y": -BLADE_H/2,
                            "width": BLADE_W, "height": BLADE_H,
                        },
                        "shapeKind": "rect",
                        "cornerRadius": 3,
                    }],
                }],
            },
        ],
    }},
    "assets": {},
    "rootSymbolId": MAIN,
    "settings": {},
}

out = Path(__file__).parent / "rotating-ring.nj"
with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    zf.writestr("manifest.json", json.dumps({
        "version": 1,
        "createdWith": "Flash2026 rotating-ring template",
        "savedAt": datetime.now(timezone.utc).isoformat(),
    }, indent=2))
    zf.writestr("movie.json", json.dumps(doc, indent=2))

print(f"Wrote {out} ({out.stat().st_size} bytes)")
