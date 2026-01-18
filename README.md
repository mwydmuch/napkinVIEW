# napkinVIEW

Small, vibe-coded web app for browsing and visualizing results stored as JSON/YAML/TOML files.
Originally built for experiment tracking, but useful for any directory of structured files.

It implements a file explorer with multi-file comparison, nested object viewer, list plotting etc., and tables and plots creator with simple but powerfull query language and LaTeX output.

## Install

```bash
pip install napkinview
```

For local development:

```bash
pip install -e .
```

## Run

```bash
napkinview
```

Then open `http://127.0.0.1:8000`.

Point it somewhere else:

```bash
napkinview --root_dir=/path/to/experiments --port=8000
```

Sample/test files live in `examples`.

## Config storage

Saved queries/configs are stored in `.napkinview/` under the configured root directory.

## Technology overview

- Python HTTP server in `napkinview/napkinview.py` that serves the static UI.
- Scans a root directory for `.json`, `.yml`, `.yaml`, `.toml` files (excluding common virtualenv/git folders).
- Front-end uses Tailwind + Plotly from CDNs for the viewer, plots, and table builder.

## Licence

MIT License. See `LICENSE` file for details.

Feel free to modify and use as you like! Pull requests welcome. 
The project is easy to be modified and extended by coding agents.

