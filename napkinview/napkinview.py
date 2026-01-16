#!/usr/bin/env python3
from __future__ import annotations

import json
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

try:
    import fire
except ImportError:  # pragma: no cover - runtime guard
    fire = None

try:
    import yaml
except ImportError:  # pragma: no cover - optional
    yaml = None

try:
    import tomllib
except ImportError:  # pragma: no cover - optional
    try:
        import tomli as tomllib
    except ImportError:
        tomllib = None

PUBLIC_DIR = Path(__file__).resolve().parent / "public"
EXCLUDE_DIRS = {
    ".git",
    "venv",
    "__pycache__",
    ".mypy_cache",
    ".pytest_cache",
    ".idea",
    ".vscode",
    ".napkinview",
}
ALLOWED_EXTS = {".json", ".yaml", ".yml", ".toml"}
CONFIG_DIR_NAME = ".napkinview"
CONFIG_SUFFIX = ".json"


def is_data_file(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in ALLOWED_EXTS


def safe_resolve(root_dir: Path, rel_path: str) -> Path:
    candidate = (root_dir / rel_path).resolve()
    try:
        candidate.relative_to(root_dir)
    except ValueError as exc:
        raise ValueError("Path escapes root directory") from exc
    return candidate


def build_tree(root: Path) -> dict:
    def walk_dir(base: Path) -> list[dict]:
        children = []
        for child in sorted(base.iterdir(), key=lambda p: (p.is_file(), p.name.lower())):
            if child.name in EXCLUDE_DIRS:
                continue
            if child.is_dir():
                sub_children = walk_dir(child)
                if sub_children:
                    children.append(
                        {
                            "type": "dir",
                            "name": child.name,
                            "path": str(child.relative_to(root)),
                            "children": sub_children,
                        }
                    )
            elif is_data_file(child):
                children.append(
                    {
                        "type": "file",
                        "name": child.name,
                        "path": str(child.relative_to(root)),
                    }
                )
        return children

    return {
        "type": "dir",
        "name": root.name,
        "path": ".",
        "children": walk_dir(root),
    }


def load_data(file_path: Path) -> Any:
    suffix = file_path.suffix.lower()
    if suffix == ".json":
        with file_path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    if suffix in {".yaml", ".yml"}:
        if yaml is None:
            raise RuntimeError("PyYAML is required to read YAML files. Install pyyaml.")
        with file_path.open("r", encoding="utf-8") as handle:
            return yaml.safe_load(handle)
    if suffix == ".toml":
        if tomllib is None:
            raise RuntimeError("tomllib/tomli is required to read TOML files.")
        with file_path.open("rb") as handle:
            return tomllib.load(handle)
    raise ValueError("Unsupported file type")


def normalize_config_name(name: str) -> str:
    clean = name.strip()
    if not clean:
        raise ValueError("Missing config name")
    if "/" in clean or "\\" in clean:
        raise ValueError("Invalid config name")
    if clean.endswith(CONFIG_SUFFIX):
        clean = clean[: -len(CONFIG_SUFFIX)]
    return clean


def config_dir(root_dir: Path) -> Path:
    return root_dir / CONFIG_DIR_NAME


def config_path(root_dir: Path, name: str) -> Path:
    clean = normalize_config_name(name)
    return config_dir(root_dir) / f"{clean}{CONFIG_SUFFIX}"


def list_configs(root_dir: Path) -> list[dict]:
    folder = config_dir(root_dir)
    if not folder.exists():
        return []
    configs = []
    for path in sorted(folder.glob(f"*{CONFIG_SUFFIX}")):
        try:
            with path.open("r", encoding="utf-8") as handle:
                data = json.load(handle)
            configs.append(
                {
                    "name": data.get("name", path.stem),
                    "sourcePath": data.get("sourcePath"),
                }
            )
        except Exception:
            continue
    return configs


def resolve_root_dir(root_dir: str | None) -> Path:
    if root_dir:
        return Path(root_dir).expanduser().resolve()
    return Path.cwd().resolve()


def make_handler(root_dir: Path):
    class RequestHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/api/files":
                payload = build_tree(root_dir)
                self._send_json(payload)
                return
            if parsed.path == "/api/table-configs":
                payload = {"configs": list_configs(root_dir)}
                self._send_json(payload)
                return
            if parsed.path == "/api/table-config":
                params = parse_qs(parsed.query)
                name = params.get("name", [""])[0]
                if not name:
                    self._send_error(400, "Missing name query parameter")
                    return
                try:
                    path = config_path(root_dir, name)
                except ValueError as exc:
                    self._send_error(400, str(exc))
                    return
                if not path.exists():
                    self._send_error(404, "Config not found")
                    return
                try:
                    with path.open("r", encoding="utf-8") as handle:
                        payload = json.load(handle)
                except Exception as exc:
                    self._send_error(400, f"Failed to read config: {exc}")
                    return
                self._send_json(payload)
                return
            if parsed.path == "/api/file":
                params = parse_qs(parsed.query)
                rel_path = params.get("path", [""])[0]
                rel_path = unquote(rel_path).lstrip("/")
                if not rel_path:
                    self._send_error(400, "Missing path query parameter")
                    return
                try:
                    file_path = safe_resolve(root_dir, rel_path)
                except ValueError:
                    self._send_error(400, "Invalid path")
                    return
                if not is_data_file(file_path):
                    formats = ", ".join(sorted(ALLOWED_EXTS))
                    self._send_error(400, f"Only {formats} files are allowed")
                    return
                if not file_path.exists():
                    self._send_error(404, "File not found")
                    return
                try:
                    data = load_data(file_path)
                except Exception as exc:
                    self._send_error(400, f"Failed to parse file: {exc}")
                    return
                payload = {
                    "path": rel_path,
                    "size": file_path.stat().st_size,
                    "data": data,
                }
                self._send_json(payload)
                return
            if parsed.path == "/":
                self.path = "/index.html"
            super().do_GET()

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path != "/api/table-config":
                self._send_error(404, "Not found")
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length else b""
            try:
                payload = json.loads(raw.decode("utf-8")) if raw else {}
            except Exception as exc:
                self._send_error(400, f"Invalid JSON body: {exc}")
                return
            name = payload.get("name", "")
            try:
                path = config_path(root_dir, name)
            except ValueError as exc:
                self._send_error(400, str(exc))
                return
            data = {
                "name": normalize_config_name(name),
                "query": payload.get("query", ""),
                "config": payload.get("config", {}),
                "sourcePath": payload.get("sourcePath"),
            }
            try:
                folder = config_dir(root_dir)
                folder.mkdir(parents=True, exist_ok=True)
                with path.open("w", encoding="utf-8") as handle:
                    json.dump(data, handle, ensure_ascii=True, indent=2)
            except Exception as exc:
                self._send_error(400, f"Failed to save config: {exc}")
                return
            self._send_json({"status": "ok", "name": data["name"]})

        def _send_json(self, payload: dict, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=True, default=str).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_error(self, status: int, message: str) -> None:
            payload = {"error": message}
            self._send_json(payload, status=status)

    return RequestHandler


def serve(host: str = "127.0.0.1", port: int = 8000, root_dir: str | None = None) -> None:
    root_path = resolve_root_dir(root_dir)
    if not root_path.exists():
        raise SystemExit(f"Root directory not found: {root_path}")
    handler = make_handler(root_path)
    server = HTTPServer((host, int(port)), handler)
    print(f"Serving {root_path} on http://{host}:{port}")
    print("Press Ctrl+C to stop")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down")


def main() -> None:
    if fire is None:
        raise SystemExit("fire is required. Install with: pip install fire")
    fire.Fire(serve)


if __name__ == "__main__":
    main()
