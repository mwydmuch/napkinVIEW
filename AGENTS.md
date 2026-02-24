# Agent Notes

## Scope and layout
- CLI entrypoint in `napkinview/napkinview.py`, UI server in `napkinview/ui.py`, table generation helpers in `napkinview/tablegen.py`.
- Front-end in `napkinview/public/index.html` and `napkinview/public/app.js`.
- Sample data lives in `examples/data/` (with helper scripts in `examples/`).
- Saved table queries/configs live in `.napkinview/` at the server root (user data).

## UI style and design choices
- Tailwind via CDN with Google fonts (Space Grotesk for display, Work Sans for body).
- Light theme uses an airy sky/blue palette with gradient background and card-based panels.
- Tabs are underline-style; header is minimal (no card background).
- Dark mode uses the `dark` class on `html`, toggle in the header, persisted via localStorage.
- Plot palette mixes sky/teal/green/amber/orange/rose/slate accents.
- Plotly layouts are themed to match light/dark mode.

## Behavior implemented so far
- File explorer with filter, refresh, resizable sidebar, and truncation for long filenames.
- Multi-select (Ctrl/Cmd or +) comparison: per-file cards plus shared plots; key order follows the first file and missing values show inline.
- Shared plots for numeric series across selected files; object series allow multi-Y selection.
- Table & plots creator tab: query language for pivot tables across all files, hierarchical labels, aggregation, filters, formatting, LaTeX output (with copy), and save/load queries in `.napkinview/`.
- Tabs switch between file explorer and table creator; table tab hides the file panels.

## Implementation notes and gotchas
- Many UI nodes are created in JS; any Tailwind classes used in JS must be added to the `safelist` in `napkinview/public/index.html`.
- Plot resizing uses ResizeObserver and clamps to main panel width; use `resizePlotlyIn` when layout changes.
- Theme changes call `refreshPlotTheme()` to restyle existing Plotly charts.
- Comparison rendering relies on `renderComparisonView` plus `renderObject` with `keyOrder` and `keyTypes` for stable ordering.
