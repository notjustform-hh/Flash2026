# Flash2026

A browser-native successor to Adobe Flash. Draw, timeline, tween, script on frames, publish as static JS/HTML.

## Project Structure

```
Flash2026/
  Brief.md          Project brief, objectives, constraints, Figma link
  README.md         This file
  research.md       Feasibility study and prototype sketch (2026-04-18)
  planning/         Strategy docs, concepts, architecture decisions
  dev/              The application code
    authoring/      Electron app (fork of p5ai v2 shell)
    runtime/        stage.js — published runtime
    format/         .nj file format spec
    test-projects/  sample .nj files for dev iteration
```

## Quick Start

Start with `Brief.md` for project context, then `research.md` for the full feasibility study including subsystem mapping, runtime model, and week-one prototype path.

Planning documents live in `planning/`. The application code goes in `dev/`.

## Tech Stack (from research.md)

- Authoring shell: React 19 + Vite + Electron 41 + Monaco + Tailwind (forked from p5ai v2)
- Display list runtime: PixiJS (WebGL)
- Vector model: Paper.js (Canvas 2D, MIT-licensed, boolean path ops)
- Tweener: custom on rAF + Penner easings, or Motion One (MIT) — **not GSAP**
- Scripting: plain JS for published output; Web Worker sandbox for authoring-time preview
- Audio: WebAudio, waveform via wavesurfer.js
- Video: WebCodecs + HTMLMediaElement pool
- File format: zipped JSON `.nj`, modelled on Flash's XFL
- Publish: single-bundle ES modules, ≤200 KB gzipped runtime

## APIs

This project consumes the shared NotJustForm APIs. See `apis/README.md` at the workspace root for endpoints and setup.
