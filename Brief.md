# Flash2026

## Client
Internal — NotJustForm Studio

## Project Lead
NotJustForm Studio

## Figma
https://www.figma.com/design/PEO6LJaNpMMXs3EZqFVGYV/ClaudePlayground?node-id=611-2

## Status
New — scaffolded on 2026-04-18

---

## Overview
A browser-native successor to Adobe Flash — one tool where you draw vector graphics, arrange them on a timeline, tween transforms, wire audio/video into the same timing model, and attach real scripts to individual frames. Output is a static JS/HTML bundle that runs in any modern browser. No plugin, no emulator, no runtime licence.

## Objectives
1. Recover Flash's killer insight — code and animation sharing a single temporal surface — without its baggage.
2. Ship an authoring Electron app built on the p5ai v2 foundation (React 19, Vite, Monaco, Tailwind, Electron 41).
3. Produce a runtime (`stage.js`) under 200 KB gzipped that runs any published project in a standard browser.
4. Demonstrate the model end-to-end in a four-to-six-week prototype: draw, timeline, tween, frame script, publish.

## Deliverables
- Authoring app (macOS-first Electron build, following p5ai v2's publish pipeline)
- Runtime engine (`stage.js`) — shared between authoring preview and published output
- `.nj` file format (zipped JSON, modelled on Flash's XFL)
- Working sample projects under `dev/test-projects/`
- Published demo reel showing the five subsystems (draw, timeline, tween, frame script, publish) in one piece

## Constraints
- **GSAP is off-limits** — its licence prohibits use inside no-code visual animation builders that compete with Webflow. Tweener must be custom or Motion One (MIT).
- **Runtime bundle ≤ 200 KB gzipped** before project data — non-negotiable for embeddability.
- **No SWF, no Flash plugin emulation** — clean break from the legacy format.
- **Must reuse the p5ai v2 shell** — Electron/Vite/React/Monaco/Tailwind — to save ~2 weeks and keep studio tooling consistent.
- **Audio timing derives from WebAudio `currentTime`, never the reverse** — sync correctness is a v1 requirement, not a polish item.

## Timeline
- **Weeks 1–4** — Prototype (draw + timeline + tween + frame script + publish), demo-able end-to-end
- **Weeks 5–12** — v1 alpha: nested MovieClip timelines, audio on the timeline, shape tweens, symbol library UX
- **Months 4–9** — v1 public: video integration, richer drawing tools, collaboration primitives, polished export targets (standalone HTML, NPM, Webflow embed)

## Reference
See `research.md` for the full feasibility study, subsystem mapping, and runtime model. See `planning/` for ongoing strategy and architecture decisions.
