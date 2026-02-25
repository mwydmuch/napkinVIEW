from __future__ import annotations

import json
import subprocess
from glob import glob
from pathlib import Path
from typing import Any


def _engine_script_path() -> Path:
    return Path(__file__).resolve().parent / "public" / "table_engine_cli.js"


def _normalize_loaded_items(
    loaded_jsons: list[Any],
    paths: list[str] | None = None,
) -> list[Any]:
    if not isinstance(loaded_jsons, list):
        raise TypeError("loaded_jsons must be a list.")

    if paths is not None and len(paths) != len(loaded_jsons):
        raise ValueError("paths length must match loaded_jsons length.")

    normalized: list[Any] = []
    for index, item in enumerate(loaded_jsons):
        if paths is not None:
            data = item.get("data") if isinstance(item, dict) and "data" in item else item
            normalized.append({"path": paths[index], "data": data})
            continue

        if isinstance(item, dict) and "data" in item:
            entry = {"data": item["data"]}
            if "path" in item:
                entry["path"] = item["path"]
            if "name" in item:
                entry["name"] = item["name"]
            normalized.append(entry)
            continue

        normalized.append(item)

    return normalized


def _run_engine(payload: dict[str, Any]) -> dict[str, Any]:
    script = _engine_script_path()
    if not script.exists():
        raise RuntimeError(f"table engine script not found: {script}")

    try:
        proc = subprocess.run(
            ["node", str(script)],
            input=json.dumps(payload, ensure_ascii=True),
            text=True,
            capture_output=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("Node.js is required for table generation bindings.") from exc

    output = (proc.stdout or "").strip()
    if not output:
        stderr = (proc.stderr or "").strip()
        raise RuntimeError(f"table engine returned no output. stderr: {stderr}")

    try:
        response = json.loads(output)
    except json.JSONDecodeError as exc:
        stderr = (proc.stderr or "").strip()
        raise RuntimeError(
            "table engine returned invalid JSON output. "
            f"stdout: {output[:500]!r} stderr: {stderr[:500]!r}"
        ) from exc

    if not response.get("ok"):
        message = response.get("error") or "table engine failed"
        raise ValueError(message)

    result = response.get("result")
    if not isinstance(result, dict):
        raise RuntimeError("table engine response missing result payload.")
    return result


def generate_table_from_loaded(
    query: str,
    loaded_jsons: list[Any],
    *,
    paths: list[str] | None = None,
    include_html: bool = False,
) -> dict[str, Any]:
    """Generate pivot table and LaTeX using the shared JS query engine.

    Args:
        query: Table query language text.
        loaded_jsons: List of JSON-like Python objects. Each item can be:
            - raw JSON value (dict/list/scalar), or
            - dict with {"data": ..., "path": optional str, "name": optional str}.
        paths: Optional list of file paths; if provided, it overrides inferred paths.
        include_html: Include HTML table text in the engine result.

    Returns:
        Dict with keys: config, pivot, latex, stats, warnings.
        If include_html is True, includes key: html.
    """

    if not isinstance(query, str) or not query.strip():
        raise ValueError("query must be a non-empty string.")

    items = _normalize_loaded_items(loaded_jsons, paths=paths)
    payload = {
        "action": "generate",
        "query": query,
        "items": items,
        "include_html": include_html,
    }
    return _run_engine(payload)


def load_items_from_json_file(path: Path) -> tuple[list[Any], str | None]:
    with path.open("r", encoding="utf-8") as handle:
        payload = json.load(handle)

    if isinstance(payload, dict):
        items = payload.get("items")
        if items is None:
            raise ValueError("Input JSON object must contain an 'items' key.")
        if not isinstance(items, list):
            raise ValueError("Input JSON field 'items' must be a list.")
        query = payload.get("query")
        if query is not None and not isinstance(query, str):
            raise ValueError("Input JSON field 'query' must be a string if provided.")
        return items, query

    if isinstance(payload, list):
        return payload, None

    raise ValueError("Input JSON must be either a list or an object with 'items'.")


def _is_supported_data_path(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in {".json", ".yaml", ".yml", ".toml"}


def _display_path(path: Path) -> str:
    cwd = Path.cwd().resolve()
    try:
        return str(path.relative_to(cwd))
    except ValueError:
        return str(path)


def load_items_from_globs(patterns: list[str]) -> list[dict[str, Any]]:
    from .ui import load_data

    matched_paths: list[Path] = []
    for pattern in patterns:
        expanded_pattern = str(Path(pattern).expanduser())
        matched_paths.extend(
            Path(p).expanduser().resolve() for p in glob(expanded_pattern, recursive=True)
        )

    deduped_paths = sorted(set(matched_paths), key=str)
    items: list[dict[str, Any]] = []
    for path in deduped_paths:
        if not _is_supported_data_path(path):
            continue
        items.append(
            {
                "path": _display_path(path),
                "data": load_data(path),
            }
        )
    return items


def resolve_query(
    query: str | None,
    query_file: Path | None,
    query_from_payload: str | None,
) -> str:
    if query_file is not None:
        query = query_file.read_text(encoding="utf-8")
    if query is None:
        query = query_from_payload
    if not isinstance(query, str) or not query.strip():
        raise ValueError(
            "Query is required. Use --query, --query-file, or input JSON field 'query'."
        )
    return query


def run_tablegen(
    *,
    input_json: Path | None = None,
    input_globs: list[str] | None = None,
    query: str | None = None,
    query_file: Path | None = None,
    include_html: bool = False,
) -> dict[str, Any]:
    if input_json is None and not input_globs:
        raise ValueError("Provide --input-json and/or --input-glob.")

    items: list[Any] = []
    query_from_payload: str | None = None

    if input_json is not None:
        json_items, query_from_payload = load_items_from_json_file(input_json)
        items.extend(json_items)

    if input_globs:
        items.extend(load_items_from_globs(input_globs))

    if not items:
        raise ValueError("No supported input files/items were loaded.")

    final_query = resolve_query(query, query_file, query_from_payload)
    return generate_table_from_loaded(final_query, loaded_jsons=items, include_html=include_html)


def _serialize_result(result: dict[str, Any], compact: bool) -> str:
    return json.dumps(result, ensure_ascii=True, indent=None if compact else 2)


def _render_html_from_engine(result: dict[str, Any]) -> str:
    html_text = result.get("html")
    if isinstance(html_text, str):
        return html_text

    rendered = _run_engine(
        {
            "action": "render_html",
            "result": result,
        }
    )
    html_value = rendered.get("html")
    if not isinstance(html_value, str):
        raise RuntimeError("table engine did not return html output.")
    return html_value


def _serialize_output(result: dict[str, Any], output_format: str, compact: bool) -> str:
    if output_format == "json":
        return _serialize_result(result, compact=compact)
    if output_format == "pivot":
        pivot = result.get("pivot")
        if not isinstance(pivot, dict):
            raise ValueError("Missing pivot in result.")
        return json.dumps(pivot, ensure_ascii=True, indent=None if compact else 2)
    if output_format == "latex":
        return str(result.get("latex", ""))
    if output_format == "html":
        return _render_html_from_engine(result)
    if output_format == "both":
        payload = {
            "latex": str(result.get("latex", "")),
            "html": _render_html_from_engine(result),
        }
        return json.dumps(payload, ensure_ascii=True, indent=None if compact else 2)
    raise ValueError(f"Unsupported output format: {output_format}")
