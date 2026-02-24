from __future__ import annotations

import html
import json
import math
import re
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
) -> dict[str, Any]:
    """Generate pivot table and LaTeX using the JS query engine.

    Args:
        query: Table query language text.
        loaded_jsons: List of JSON-like Python objects. Each item can be:
            - raw JSON value (dict/list/scalar), or
            - dict with {"data": ..., "path": optional str, "name": optional str}.
        paths: Optional list of file paths; if provided, it overrides inferred paths.

    Returns:
        Dict with keys: config, pivot, latex, stats, warnings.
    """

    if not isinstance(query, str) or not query.strip():
        raise ValueError("query must be a non-empty string.")

    items = _normalize_loaded_items(loaded_jsons, paths=paths)
    payload = {
        "action": "generate",
        "query": query,
        "items": items,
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
    return generate_table_from_loaded(final_query, loaded_jsons=items)


def _serialize_result(result: dict[str, Any], compact: bool) -> str:
    return json.dumps(result, ensure_ascii=True, indent=None if compact else 2)


def _format_number(value: Any) -> str:
    if not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        return "NaN"
    numeric = float(value)
    if numeric.is_integer():
        return str(int(numeric))
    text = f"{numeric:.6f}"
    return text.rstrip("0").rstrip(".")


def _format_value(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _format_number(value)
    if isinstance(value, list):
        return f"[list:{len(value)}]"
    if isinstance(value, dict):
        return "{...}"
    return str(value)


def _compile_data_format(spec: str) -> Any:
    trimmed = str(spec or "").strip()
    if not trimmed:
        return None
    match = re.match(r"^([0 ])?(\d+)?(?:\.(\d+))?f$", trimmed)
    if not match:
        raise ValueError("data_format must look like .2f or 06.2f.")
    pad_char = "0" if match.group(1) == "0" else " "
    width = int(match.group(2)) if match.group(2) else None
    precision = int(match.group(3)) if match.group(3) is not None else 0

    def formatter(value: Any) -> str:
        if not isinstance(value, (int, float)) or not math.isfinite(float(value)):
            return _format_number(value)
        numeric = float(value)
        text = f"{numeric:.{precision}f}"
        if width and len(text) < width:
            pad_len = width - len(text)
            if pad_char == "0" and text.startswith("-"):
                text = f"-{pad_char * pad_len}{text[1:]}"
            else:
                text = f"{pad_char * pad_len}{text}"
        return text

    return formatter


def _format_cell_value(value: Any, data_format_fn: Any) -> str:
    if value is None:
        return "--"
    if isinstance(value, (int, float)):
        return data_format_fn(value) if data_format_fn else _format_number(value)
    return _format_value(value)


def _column_groups(labels: list[list[str]], level: int) -> list[tuple[str, int]]:
    groups: list[tuple[str, int]] = []
    idx = 0
    while idx < len(labels):
        current = labels[idx]
        prefix = "||".join(current[:level])
        label = current[level] if level < len(current) else ""
        span = 1
        while idx + span < len(labels):
            nxt = labels[idx + span]
            next_prefix = "||".join(nxt[:level])
            next_label = nxt[level] if level < len(nxt) else ""
            if next_prefix != prefix or next_label != label:
                break
            span += 1
        groups.append((label, span))
        idx += span
    return groups


def _row_spans(labels: list[list[str]], level: int) -> list[int]:
    spans = [0] * len(labels)
    idx = 0
    while idx < len(labels):
        current = labels[idx]
        prefix = "||".join(current[:level])
        label = current[level] if level < len(current) else ""
        span = 1
        while idx + span < len(labels):
            nxt = labels[idx + span]
            next_prefix = "||".join(nxt[:level])
            next_label = nxt[level] if level < len(nxt) else ""
            if next_prefix != prefix or next_label != label:
                break
            span += 1
        spans[idx] = span
        idx += span
    return spans


def _second_best(values: list[float], mode: str) -> float | None:
    if not values:
        return None
    unique = sorted(set(values))
    if len(unique) == 1:
        return unique[0]
    return unique[-2] if mode == "max" else unique[1]


def _pick_ranked_value(values: list[Any], mode: str) -> float | None:
    numeric = [float(v) for v in values if isinstance(v, (int, float)) and math.isfinite(float(v))]
    if not numeric:
        return None
    if mode == "min":
        return min(numeric)
    if mode == "max":
        return max(numeric)
    if mode == "max2nd":
        return _second_best(numeric, "max")
    return _second_best(numeric, "min")


def _compute_format_sets(matrix: list[list[Any]], format_cfg: dict[str, Any]) -> tuple[set[str], set[str], set[str]]:
    bold_set: set[str] = set()
    italic_set: set[str] = set()
    underscore_set: set[str] = set()
    scope = str(format_cfg.get("scope", "column"))

    def apply_scope(cell_set: set[str], mode: str) -> None:
        if scope == "table":
            all_values = [value for row in matrix for value in row]
            best = _pick_ranked_value(all_values, mode)
            if best is None:
                return
            for row_idx, row in enumerate(matrix):
                for col_idx, value in enumerate(row):
                    if value == best:
                        cell_set.add(f"{row_idx}|{col_idx}")
            return

        if scope == "row":
            for row_idx, row in enumerate(matrix):
                best = _pick_ranked_value(row, mode)
                if best is None:
                    continue
                for col_idx, value in enumerate(row):
                    if value == best:
                        cell_set.add(f"{row_idx}|{col_idx}")
            return

        col_count = len(matrix[0]) if matrix else 0
        for col_idx in range(col_count):
            col_values = [row[col_idx] for row in matrix]
            best = _pick_ranked_value(col_values, mode)
            if best is None:
                continue
            for row_idx, value in enumerate(col_values):
                if value == best:
                    cell_set.add(f"{row_idx}|{col_idx}")

    for mode in format_cfg.get("bold", []):
        apply_scope(bold_set, str(mode))
    for mode in format_cfg.get("italic", []):
        apply_scope(italic_set, str(mode))
    for mode in format_cfg.get("underscore", []):
        apply_scope(underscore_set, str(mode))
    return bold_set, italic_set, underscore_set


def build_html_table(result: dict[str, Any]) -> str:
    pivot = result.get("pivot")
    if not isinstance(pivot, dict):
        raise ValueError("Missing pivot in result.")

    row_dims = pivot.get("rowDims") or []
    row_labels = pivot.get("rowLabels") or []
    col_labels = pivot.get("colLabels") or []
    matrix = pivot.get("matrix") or []
    config = result.get("config") or {}
    format_cfg = config.get("format") or {}

    data_format_fn = _compile_data_format(str(config.get("data_format") or ""))
    bold_set, italic_set, underscore_set = _compute_format_sets(matrix, format_cfg)

    col_levels = len(col_labels[0]) if col_labels else 0
    row_levels = len(row_dims)
    row_span_maps = [_row_spans(row_labels, level) for level in range(row_levels)]

    parts = ["<table>"]
    if col_levels > 0:
        parts.append("<thead>")
        for level in range(col_levels):
            parts.append("<tr>")
            if level == 0 and row_levels:
                for label in row_dims:
                    parts.append(
                        f"<th rowspan=\"{col_levels}\">{html.escape(str(label))}</th>"
                    )
            for label, span in _column_groups(col_labels, level):
                shown = "--" if label == "" else str(label)
                parts.append(f"<th colspan=\"{span}\">{html.escape(shown)}</th>")
            parts.append("</tr>")
        parts.append("</thead>")

    parts.append("<tbody>")
    for row_idx, row_label in enumerate(row_labels):
        parts.append("<tr>")
        for level in range(row_levels):
            span = row_span_maps[level][row_idx]
            if span == 0:
                continue
            label = row_label[level] if level < len(row_label) else ""
            shown = "--" if label == "" else str(label)
            parts.append(f"<th rowspan=\"{span}\">{html.escape(shown)}</th>")

        col_count = len(matrix[row_idx]) if row_idx < len(matrix) else len(col_labels)
        for col_idx in range(col_count):
            key = f"{row_idx}|{col_idx}"
            raw_value = matrix[row_idx][col_idx]
            cell = html.escape(_format_cell_value(raw_value, data_format_fn))
            if key in italic_set:
                cell = f"<em>{cell}</em>"
            if key in bold_set:
                cell = f"<strong>{cell}</strong>"
            if key in underscore_set:
                cell = f"<u>{cell}</u>"
            parts.append(f"<td>{cell}</td>")
        parts.append("</tr>")
    parts.append("</tbody>")
    parts.append("</table>")
    return "\n".join(parts)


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
        return build_html_table(result)
    if output_format == "both":
        payload = {
            "latex": str(result.get("latex", "")),
            "html": build_html_table(result),
        }
        return json.dumps(payload, ensure_ascii=True, indent=None if compact else 2)
    raise ValueError(f"Unsupported output format: {output_format}")
