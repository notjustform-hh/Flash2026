#!/usr/bin/env python3
"""Builds every non-index doc page from a content manifest.
Run: python3 docs/_build/generate.py
Writes all .html files into docs/.
"""
from pathlib import Path
import textwrap, sys

DOCS = Path(__file__).resolve().parent.parent

# ─── Nav definition (single source of truth) ────────────────────
SECTIONS = [
    ("Getting Started", [
        ("welcome",          "What is Flash2026?"),
        ("workspace",        "Workspace tour"),
        ("first-animation",  "Your first animation"),
        ("symbols-timeline", "Symbols & the timeline"),
        ("publishing",       "Publishing & export"),
    ]),
    ("UI Guide", [
        ("stage",               "Stage & canvas"),
        ("tools-overview",      "Tools rail"),
        ("tool-select",         "Select tool"),
        ("tool-transform",      "Free Transform"),
        ("tool-shapes",         "Rect & Ellipse"),
        ("tool-pen",            "Pen tool"),
        ("tool-pencil",         "Pencil tool"),
        ("tool-text",           "Text tool"),
        ("tool-eyedropper",     "Eyedropper"),
        ("inspector-overview",  "Inspector overview"),
        ("inspector-transform", "Transform properties"),
        ("inspector-anchors",   "Anchors (responsive)"),
        ("inspector-effects",   "Effects & gradients"),
        ("inspector-text",      "Text properties"),
        ("library",             "Library panel"),
        ("timeline",            "Timeline"),
        ("grid-snap-onion",     "Grid, snap, onion"),
    ]),
    ("Scripting", [
        ("scripting-overview", "Overview"),
        ("js-variables",       "JS primer — vars & types"),
        ("js-loops",           "Loops & conditionals"),
        ("js-functions",       "Functions & closures"),
        ("frame-scripts",      "Frame scripts"),
        ("this-and-root",      "_this & _root"),
        ("events",             "Events & listeners"),
        ("animation-loops",    "Animation loops"),
        ("patterns",           "Common patterns"),
        ("performance",        "Performance"),
    ]),
    ("API Reference", [
        ("api-movieclip-timeline",  "MovieClip · timeline"),
        ("api-movieclip-intro",     "MovieClip · introspect"),
        ("api-movieclip-events",    "MovieClip · events"),
        ("api-movieclip-scope",     "MovieClip · scope"),
        ("api-movieclip-create",    "MovieClip · create*"),
        ("api-movieclip-cache",     "MovieClip · cacheAsBitmap"),
        ("api-display-transform",   "DisplayObject · transform"),
        ("api-display-text",        "DisplayObject · text props"),
        ("api-display-duplicate",   "DisplayObject · duplicate"),
        ("api-display-events",      "DisplayObject · events"),
        ("api-audio",               "audio"),
        ("api-video",               "video"),
        ("api-timers",              "Timers"),
        ("api-loadfont",            "loadFont"),
        ("api-responsive",          "Responsive export"),
    ]),
    ("Reference", [
        ("shortcuts",       "Keyboard shortcuts"),
        ("snippets",        "Snippet generators"),
        ("file-format",     "File format (.nj)"),
        ("troubleshooting", "Troubleshooting"),
    ]),
]

# Flat list in linear reading order — drives prev/next.
FLAT = [(slug, title, section) for section, items in SECTIONS for slug, title in items]

# ─── Page template helpers ──────────────────────────────────────

def nav_html(current_slug: str) -> str:
    parts = ['<aside class="sidebar">',
             '<a href="index.html" class="brand">Flash2026</a>',
             '<div class="brand-sub">Documentation</div>',
             '<nav>']
    for section, items in SECTIONS:
        parts.append(f'<h4>{section}</h4><ul>')
        for slug, title in items:
            cls = ' class="current"' if slug == current_slug else ''
            parts.append(f'<li><a href="{slug}.html"{cls}>{title}</a></li>')
        parts.append('</ul>')
    parts.append('</nav></aside>')
    return ''.join(parts)

def page_nav_html(slug: str) -> str:
    idx = next(i for i, (s, _, _) in enumerate(FLAT) if s == slug)
    prev = ('index', 'Docs home', 'Home') if idx == 0 else (FLAT[idx-1][0], FLAT[idx-1][1], FLAT[idx-1][2])
    nxt = None if idx == len(FLAT) - 1 else (FLAT[idx+1][0], FLAT[idx+1][1], FLAT[idx+1][2])
    parts = ['<footer class="page-nav">']
    if prev:
        parts.append(f'<a href="{prev[0]}.html" class="prev"><span class="dir">← {prev[2] if prev[0] == "index" else "Previous"}</span><span class="title">{prev[1]}</span></a>')
    if nxt:
        parts.append(f'<a href="{nxt[0]}.html" class="next"><span class="dir">Next →</span><span class="title">{nxt[1]}</span></a>')
    parts.append('</footer>')
    return ''.join(parts)

def render(slug: str, title: str, section: str, lede: str, body_html: str) -> str:
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · Flash2026 Docs</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/docs.css">
</head><body>
<div class="layout">
{nav_html(slug)}
<main class="content">
<p class="breadcrumb"><a href="index.html">Docs</a> · {section}</p>
<h1>{title}</h1>
<p class="lede">{lede}</p>
{body_html}
{page_nav_html(slug)}
</main></div></body></html>
"""

# ─── Page content ───────────────────────────────────────────────
# Each entry:  slug → (lede, body_html)
# Keep body_html as a single string — this file is the only place
# the prose lives, so consistency is enforced by being here.

PAGES: dict[str, tuple[str, str]] = {}

# placeholder; filled by content.py import below.
from content import PAGES as ALL_PAGES  # type: ignore
PAGES.update(ALL_PAGES)

# ─── Generate ────────────────────────────────────────────────────

def main():
    section_of = {slug: section for slug, _title, section in FLAT}
    title_of = {slug: title for slug, title, _section in FLAT}

    missing = [s for s, *_ in FLAT if s not in PAGES and s != 'welcome']
    if missing:
        print(f'Missing content for: {", ".join(missing)}', file=sys.stderr)

    written = 0
    for slug, title, section in FLAT:
        if slug == 'welcome':
            continue  # authored by hand — preserve
        if slug not in PAGES:
            # Stub so the site still links somewhere sensible.
            lede = f'{title} — page under construction.'
            body = '<p>Content landing here shortly.</p>'
        else:
            lede, body = PAGES[slug]
        html = render(slug, title, section, lede, body)
        (DOCS / f'{slug}.html').write_text(html, encoding='utf-8')
        written += 1
    print(f'Wrote {written} pages to {DOCS}/')

if __name__ == '__main__':
    main()
