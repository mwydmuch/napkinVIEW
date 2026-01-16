# napkinVIEW

Small local web app for browsing experiment files in this repo. It provides a file explorer, nested object viewer, list plotting, and a simple query panel.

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

## Query language (v1)

The query input turns a list into a table and chart.

Format:

```
<list_path> | x=<field> y=<field1,field2>
```

- `list_path` is a dot path into the current document.
- `x` chooses the X axis field (optional; the app will guess).
- `y` chooses one or more Y fields (optional; the app will guess).

Examples:

```
epochs | x=epoch y=val_mean_batch_loss
epochs | y=train_mean_batch_loss,val_mean_batch_loss
```

If the list is numeric (for example `train_batch_loss_list`), the app uses the index as X and renders just a plot.
