#!/usr/bin/env node
"use strict";

const engine = require("./table_engine.js");

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(chunks.join("")));
    process.stdin.on("error", reject);
  });
}

async function main() {
  try {
    const input = await readStdin();
    const payload = input.trim() ? JSON.parse(input) : {};
    const action = payload.action || "generate";

    if (action === "generate") {
      const result = engine.generateFromLoaded(payload.items || [], payload.query || "", {
        includeHtml: Boolean(payload.include_html),
      });
      process.stdout.write(JSON.stringify({ ok: true, result }));
      return;
    }

    if (action === "render_html") {
      const html = engine.buildHtmlFromResult(payload.result || {});
      process.stdout.write(JSON.stringify({ ok: true, result: { html } }));
      return;
    }

    throw new Error(`Unsupported action: ${action}`);
  } catch (error) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        error: error && error.message ? error.message : String(error),
      })
    );
    process.exitCode = 1;
  }
}

main();
