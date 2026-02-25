#!/usr/bin/env python3
from __future__ import annotations

from pathlib import Path

import click

from .tablegen import _serialize_output, run_tablegen
from .ui import serveui


@click.group(invoke_without_command=True)
@click.pass_context
def main(ctx: click.Context) -> None:
    """napkinVIEW CLI entrypoint."""
    if ctx.invoked_subcommand is None:
        raise click.UsageError("Missing command. Use 'ui' or 'tablegen'.")


@main.command(name="ui")
@click.option(
    "--host",
    default="127.0.0.1",
    show_default=True,
    help="Host to bind the HTTP server.",
)
@click.option(
    "--port",
    default=8000,
    type=int,
    show_default=True,
    help="Port to bind the HTTP server.",
)
@click.option(
    "--root-dir",
    default=None,
    help="Directory to serve and scan for result files.",
)
def ui(host: str, port: int, root_dir: str | None = None) -> None:
    """Run the napkinVIEW web UI."""
    serveui(host=host, port=port, root_dir=root_dir)


@main.command(name="tablegen")
@click.option(
    "--input-json",
    type=click.Path(exists=True, dir_okay=False, readable=True, path_type=Path),
    help="JSON payload file. List of items or object with 'items' and optional 'query'.",
)
@click.option(
    "--input-glob",
    multiple=True,
    help="Glob for data files (.json/.yaml/.yml/.toml). Can be passed multiple times.",
)
@click.option(
    "--query",
    default=None,
    help="Query text. If omitted, query is read from --query-file or input JSON field.",
)
@click.option(
    "--query-file",
    type=click.Path(exists=True, dir_okay=False, readable=True, path_type=Path),
    default=None,
    help="Path to file containing query text.",
)
@click.option(
    "--output",
    "--output-json",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Optional output path. Prints to stdout if omitted.",
)
@click.option(
    "--output-format",
    type=click.Choice(["json", "pivot", "html", "latex", "both"], case_sensitive=False),
    default="json",
    show_default=True,
    help="Output format for tablegen results.",
)
@click.option(
    "--compact",
    is_flag=True,
    help="Print compact JSON for json/both output formats.",
)
def tablegen(
    input_json: Path | None = None,
    input_glob: tuple[str, ...] = (),
    query: str | None = None,
    query_file: Path | None = None,
    output: Path | None = None,
    output_format: str = "json",
    compact: bool = False,
) -> None:
    """Generate tables and LaTeX from payload JSON and/or file globs."""
    if input_json is None and not input_glob:
        raise click.UsageError("Provide at least one input source: --input-json or --input-glob.")

    try:
        lowered_output_format = output_format.lower()
        result = run_tablegen(
            input_json=input_json,
            input_globs=list(input_glob),
            query=query,
            query_file=query_file,
            include_html=lowered_output_format in {"html", "both"},
        )
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    text = _serialize_output(
        result,
        output_format=lowered_output_format,
        compact=compact,
    )
    if output is None:
        click.echo(text)
        return

    output.write_text(f"{text}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
