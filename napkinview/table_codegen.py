from __future__ import annotations

import argparse
import json
import subprocess
import sys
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


def _load_items_from_json_file(path: Path) -> tuple[list[Any], str | None]:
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


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="napkinview-table",
        description="Generate napkinVIEW tables and LaTeX from loaded JSON payloads.",
    )
    parser.add_argument(
        "--input-json",
        required=True,
        help="Path to JSON input (list of items, or object with {'items': [...], 'query': '...'}).",
    )
    parser.add_argument(
        "--query",
        default=None,
        help="Query text. If omitted, query is read from --query-file or input JSON 'query'.",
    )
    parser.add_argument(
        "--query-file",
        default=None,
        help="Path to file containing query text.",
    )
    parser.add_argument(
        "--output-json",
        default=None,
        help="Optional path to write the result JSON. Prints to stdout if omitted.",
    )
    parser.add_argument(
        "--compact",
        action="store_true",
        help="Print compact JSON (no indentation).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = _parse_args(argv)

    input_path = Path(args.input_json).expanduser().resolve()
    if not input_path.exists():
        raise SystemExit(f"Input file not found: {input_path}")

    try:
        items, query_from_payload = _load_items_from_json_file(input_path)
    except Exception as exc:
        raise SystemExit(f"Failed to read input JSON: {exc}") from exc

    query = args.query
    if args.query_file:
        query_path = Path(args.query_file).expanduser().resolve()
        if not query_path.exists():
            raise SystemExit(f"Query file not found: {query_path}")
        query = query_path.read_text(encoding="utf-8")

    if query is None:
        query = query_from_payload

    if not isinstance(query, str) or not query.strip():
        raise SystemExit("Query is required. Use --query, --query-file, or input JSON field 'query'.")

    try:
        result = generate_table_from_loaded(query=query, loaded_jsons=items)
    except Exception as exc:
        raise SystemExit(f"Failed to generate table: {exc}") from exc

    text = json.dumps(result, ensure_ascii=True, indent=None if args.compact else 2)
    if args.output_json:
        out_path = Path(args.output_json).expanduser().resolve()
        out_path.write_text(text, encoding="utf-8")
        return

    sys.stdout.write(text)
    if not text.endswith("\n"):
        sys.stdout.write("\n")


if __name__ == "__main__":
    main()
