# napkinVIEW

Small local web app for browsing experiment files in this repo. It provides a file explorer with multi-file comparisons (shared plots plus per-file columns), nested object viewer, list plotting, and a table/plot creator with LaTeX export.

## Run

```bash
pip install -r requirements.txt
python3 server.py
```

Then open `http://127.0.0.1:8000` in a browser.

The server scans the repo root for supported files (excluding common virtualenv and git folders).

You can point it somewhere else:

```bash
python3 server.py --root_dir=/path/to/experiments --port=8000
```

Supported formats: `.json`, `.yml`, `.yaml`, `.toml`.
The UI pulls Tailwind CSS and Plotly.js from CDNs, so an internet connection is needed for styling and plots.
Sample files live in `examples`.

## Table & plots creator

The table builder scans all supported files and treats them as one dataset.

Example:

```
path=metrics
rows=epoch
values=train_loss,val_loss
agg=mean
format.bold=min
format.italic=max
format.scope=column
```

- `path` is a dot path into each document that points to a list.
- `rows` defines hierarchical row labels (comma-separated fields).
- `cols` defines hierarchical column labels (comma-separated fields).
- `values` lists numeric fields to aggregate (multiple values create extra column levels).
- `agg` chooses how to aggregate: `mean`, `sum`, `min`, `max`, `count`, `first`, `last`.
- `format.bold` / `format.italic` highlight `max` or `min` values.
- `format.scope` chooses the comparison scope: `row`, `column`, or `table`.

Special fields injected into every row:

- `__file__` full path of the source file.
- `__file_name__` basename of the source file.
- `__index__` index of the item inside its list.
- `__root__` reference to the source file root (use `__root__.key` paths).

Saved configurations are stored in `.napkinview` at the project root and can be reloaded from the UI.
