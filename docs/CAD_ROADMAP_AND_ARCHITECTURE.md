# CAD Studio (مُصمّم المخططات) - Roadmap & Architecture

## Identity & Scope
- App Name: CAD Studio (EN) / مُصمّم المخططات (AR)
- Exclusive Project Path: C:\Users\mhraa\myagent\projects\dwg-fastview-ar
- Strict Boundary: Never touch or modify files outside this folder.

## Core Constants
- Default language: English (en) with globe icon switcher.
- Standard numerals: 0-9 only across dimensions, coordinates, zoom, and UI numbers.
- Document title matches active language and app identity.
- Full LTR / RTL support with right-aligned Arabic toolbar titles/groups and no edge clipping.
- Clean drafting view on open blueprint: hide top bar and sidebar, keep Back button inside the same toolbar.
- Distance tool: two points only with automatic completion.

## Lightweight Scalable Tool Architecture (Thousands of Tools Ready)
- Modular registry in `src/cad/registry/` (searchable, filterable, grouped, lazy/paged rendering).
- Specialized modules in `src/cad/tools/` and viewport/High-DPI/multi-page in `src/cad/viewport/`.
