# Project Summary

This repo includes the napkinVIEW experiment visualizer in `napkinVIEW/` with a Python server, Tailwind-based UI, and Plotly charts for inspecting experiment files.

## File changes and additions

- `napkinVIEW/napkinview/napkinview.py` - Fire CLI server, root scanning, JSON/YAML/TOML loading, file tree API, table config API under `.napkinview/`.
- `napkinVIEW/requirements.txt` - runtime deps for server parsing: Fire, PyYAML, Tomli (for Python <3.11).
- `napkinVIEW/README.md` - run instructions, query language, supported formats, and CDN notes.
- `napkinVIEW/napkinview/public/index.html` - Tailwind UI, fonts, header tabs, dark-mode toggle, panel markup, and spinner markup.
- `napkinVIEW/napkinview/public/app.js` - file explorer logic, multi-select comparisons, renderers, Plotly charts with shared plots, table builder, theme toggle, and resize handling.
- `napkinVIEW/napkinview/public/styles.css` - removed (Tailwind only).
- `napkinVIEW/examples/demo_experiment.json` - sample JSON data for plots and nested rendering.
- `napkinVIEW/examples/demo_experiment.yaml` - sample YAML data for plots and lists.
- `napkinVIEW/examples/demo_experiment.toml` - sample TOML data for plots and lists.
- `.napkinview/*.json` - saved table configurations (user data).

## Current behavior highlights

- File explorer scans the configured root for `.json`, `.yml`, `.yaml`, and `.toml`, supports filter, refresh, and resizable sidebar.
- Multi-select (Ctrl/Cmd or +) shows per-file cards plus shared plots; keys follow the first file order with missing placeholders inline.
- Lists of numbers render Plotly line/marker charts; lists of objects render tables plus optional plots with configurable X/Y fields.
- Shared series plots combine data across selected files and allow multi-Y selection for object series.
- Table & plots creator uses a small query language to build pivot tables across all files, supports hierarchical labels, aggregation, bold/italic formatting, LaTeX output, and saved configs in `.napkinview/`.
- Header uses underline tabs to switch between file explorer and table creator; table tab hides the file panels.
- Theme toggle switches light/dark modes via a `dark` class and localStorage, and Plotly charts update to match the theme.
- Plot containers are resizable, clamped to the main panel width, and resize on layout changes.
