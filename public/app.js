const state = {
  tree: null,
  currentPath: null,
  currentData: null,
};

const palette = [
  "#2563eb",
  "#0ea5e9",
  "#38bdf8",
  "#14b8a6",
  "#64748b",
  "#1e40af",
  "#94a3b8",
];

const guessXKeys = [
  "i",
  "idx",
  "index",
  "step",
  "epoch",
  "iteration",
  "iter",
  "t",
  "time",
];

const PREVIEW_ROWS = 25;
const MAX_QUERY_ROWS = 200;
const ACTIVE_FILE_CLASSES = ["bg-sky-200/80", "text-slate-900", "font-semibold"];

function isScalar(value) {
  return value === null || typeof value !== "object";
}

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === "[object Object]";
}

function formatNumber(value) {
  if (!Number.isFinite(value)) {
    return "NaN";
  }
  if (Number.isInteger(value)) {
    return value.toString();
  }
  const fixed = value.toFixed(6);
  return fixed.replace(/0+$/, "").replace(/\.$/, "");
}

function formatScalar(value) {
  if (typeof value === "number") {
    return formatNumber(value);
  }
  if (value === null) {
    return "null";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return String(value);
}

function formatValue(value) {
  if (isScalar(value)) {
    return formatScalar(value);
  }
  if (Array.isArray(value)) {
    return `[list:${value.length}]`;
  }
  if (isPlainObject(value)) {
    return "{...}";
  }
  return String(value);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}

function describeData(data) {
  if (Array.isArray(data)) {
    return `Top-level list with ${data.length} items`;
  }
  if (isPlainObject(data)) {
    return `Top-level object with ${Object.keys(data).length} keys`;
  }
  return `Top-level value (${typeof data})`;
}

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const message = error.error || response.statusText;
    throw new Error(message);
  }
  return response.json();
}

function buildTree(node, isRoot = false) {
  if (node.type === "dir") {
    const details = document.createElement("details");
    details.open = isRoot;
    details.dataset.defaultOpen = isRoot ? "true" : "false";
    details.className = "space-y-2";

    const summary = document.createElement("summary");
    summary.className =
      "flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-semibold text-slate-700 hover:bg-sky-100/60 cursor-pointer";
    const title = document.createElement("span");
    title.textContent = node.name;
    summary.appendChild(title);
    details.appendChild(summary);

    const wrapper = document.createElement("div");
    wrapper.className = "ml-3 border-l border-dashed border-sky-200/70 pl-3";
    node.children.forEach((child) => {
      wrapper.appendChild(buildTree(child));
    });
    details.appendChild(wrapper);

    return details;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "file-item w-full rounded-xl px-3 py-1.5 text-left text-sm text-slate-700 transition hover:bg-sky-100/70";
  button.textContent = node.name;
  button.dataset.path = node.path;
  button.addEventListener("click", () => selectFile(node.path, button));
  return button;
}

function setActiveFile(button) {
  document.querySelectorAll(".file-item").forEach((item) => {
    item.classList.remove(...ACTIVE_FILE_CLASSES);
  });
  if (button) {
    button.classList.add(...ACTIVE_FILE_CLASSES);
  }
}

async function selectFile(path, button) {
  if (state.currentPath === path) {
    return;
  }
  setActiveFile(button);
  const fileTitle = document.getElementById("file-title");
  const fileMeta = document.getElementById("file-meta");
  const fileSize = document.getElementById("file-size");
  const fileLoading = document.getElementById("file-loading");
  const viewer = document.getElementById("viewer");

  fileTitle.textContent = path;
  fileMeta.textContent = "Loading data...";
  fileSize.textContent = "";
  fileSize.classList.add("hidden");
  const loadingStart = performance.now();
  if (fileLoading) {
    fileLoading.classList.remove("hidden");
  }
  viewer.innerHTML = "";

  try {
    const payload = await fetchJSON(`/api/file?path=${encodeURIComponent(path)}`);
    state.currentPath = path;
    state.currentData = payload.data;

    fileMeta.textContent = describeData(payload.data);
    if (payload.size) {
      fileSize.textContent = formatBytes(payload.size);
      fileSize.classList.remove("hidden");
    }

    viewer.appendChild(renderValue(payload.data, null));
  } catch (error) {
    fileMeta.textContent = "Unable to load data";
    viewer.textContent = error.message;
  } finally {
    if (fileLoading) {
      const elapsed = performance.now() - loadingStart;
      const minDuration = 300;
      if (elapsed < minDuration) {
        setTimeout(() => {
          fileLoading.classList.add("hidden");
        }, minDuration - elapsed);
      } else {
        fileLoading.classList.add("hidden");
      }
    }
  }
}

function detectListType(list) {
  if (list.length === 0) {
    return "empty";
  }
  const allScalars = list.every(isScalar);
  if (allScalars) {
    if (list.every((item) => typeof item === "number")) {
      return "number";
    }
    return "scalar";
  }
  if (list.every(isPlainObject)) {
    return "object";
  }
  if (list.every(Array.isArray)) {
    return "array";
  }
  return "mixed";
}

function computeStats(values) {
  const numeric = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!numeric.length) {
    return null;
  }
  const sorted = [...numeric].sort((a, b) => a - b);
  const sum = numeric.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: sum / numeric.length,
    median,
  };
}

function collectKeys(list) {
  const keys = new Set();
  list.slice(0, 200).forEach((item) => {
    Object.keys(item).forEach((key) => keys.add(key));
  });
  return Array.from(keys);
}

function collectNumericFields(list) {
  const counts = new Map();
  list.slice(0, 200).forEach((item) => {
    Object.entries(item).forEach(([key, value]) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
  });
  const minCount = Math.min(2, list.length);
  return Array.from(counts.entries())
    .filter(([, count]) => count >= minCount)
    .map(([key]) => key);
}

function guessXField(list, numericFields) {
  if (!list.length) {
    return null;
  }
  const sample = list[0];
  for (const key of guessXKeys) {
    if (key in sample && numericFields.includes(key)) {
      return key;
    }
  }
  return numericFields[0] || null;
}

function renderScalarGrid(entries) {
  const grid = document.createElement("dl");
  grid.className = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
  entries.forEach(([key, value]) => {
    const wrapper = document.createElement("div");
    const dt = document.createElement("dt");
    dt.className = "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500";
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.className = "text-sm font-semibold text-slate-900";
    dd.textContent = formatScalar(value);
    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    grid.appendChild(wrapper);
  });
  return grid;
}

function renderValue(value, title) {
  if (Array.isArray(value)) {
    return renderList(value, title || "list");
  }
  if (isPlainObject(value)) {
    return renderObject(value, title);
  }

  const block = document.createElement("div");
  block.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm space-y-3";
  if (title) {
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold uppercase tracking-[0.2em] text-sky-600";
    heading.textContent = title;
    block.appendChild(heading);
  }
  const grid = renderScalarGrid([["value", value]]);
  block.appendChild(grid);
  return block;
}

function renderObject(obj, title) {
  const block = document.createElement("div");
  block.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm space-y-3";

  if (title) {
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold uppercase tracking-[0.2em] text-sky-600";
    heading.textContent = title;
    block.appendChild(heading);
  }

  const entries = Object.entries(obj);
  const scalarEntries = entries.filter(([, value]) => isScalar(value));
  if (scalarEntries.length) {
    block.appendChild(renderScalarGrid(scalarEntries));
  }

  entries.forEach(([key, value]) => {
    if (isScalar(value)) {
      return;
    }
    block.appendChild(renderValue(value, key));
  });

  return block;
}

function renderList(list, title) {
  const wrapper = document.createElement("details");
  const type = detectListType(list);
  wrapper.className = "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm";
  wrapper.open = type === "number" || list.length <= 40;

  const summary = document.createElement("summary");
  summary.className = "cursor-pointer text-sm font-semibold text-slate-900";
  summary.textContent = `${title} (list, ${list.length} items)`;
  wrapper.appendChild(summary);

  const body = document.createElement("div");
  body.className = "mt-4 space-y-3";
  const meta = document.createElement("div");
  meta.className = "flex flex-wrap gap-2";

  const typeBadge = document.createElement("span");
  typeBadge.className =
    "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700";
  typeBadge.textContent = `type: ${type}`;
  meta.appendChild(typeBadge);

  const lenBadge = document.createElement("span");
  lenBadge.className =
    "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700";
  lenBadge.textContent = `items: ${list.length}`;
  meta.appendChild(lenBadge);

  body.appendChild(meta);

  if (type === "empty") {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = "Empty list";
    body.appendChild(note);
  } else if (type === "number") {
    const stats = computeStats(list);
    if (stats) {
      const statsBadge = document.createElement("span");
      statsBadge.className =
        "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700";
      statsBadge.textContent = `min ${formatNumber(stats.min)} max ${formatNumber(
        stats.max
      )} mean ${formatNumber(stats.mean)}`;
      meta.appendChild(statsBadge);
    }
    body.appendChild(renderNumberSeriesChart(list, title));
  } else if (type === "scalar") {
    body.appendChild(renderScalarList(list));
  } else if (type === "object") {
    body.appendChild(renderObjectList(list, title));
  } else if (type === "array") {
    body.appendChild(renderArrayTable(list));
  } else {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = "Mixed list types. Showing a preview of values.";
    body.appendChild(note);
    body.appendChild(renderScalarList(list.slice(0, PREVIEW_ROWS)));
  }

  wrapper.appendChild(body);
  wrapper.addEventListener("toggle", () => {
    if (wrapper.open) {
      requestAnimationFrame(() => resizePlotlyIn(wrapper));
    }
  });
  return wrapper;
}

function renderScalarList(list) {
  const wrap = document.createElement("div");
  wrap.className = "overflow-x-auto";
  const table = document.createElement("table");
  table.className = "min-w-full text-sm";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  ["index", "value"].forEach((label) => {
    const th = document.createElement("th");
    th.className =
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500";
    th.textContent = label;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  list.slice(0, PREVIEW_ROWS).forEach((value, index) => {
    const row = document.createElement("tr");
    const tdIndex = document.createElement("td");
    tdIndex.className = "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700";
    tdIndex.textContent = index;
    const tdValue = document.createElement("td");
    tdValue.className = "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700";
    tdValue.textContent = formatValue(value);
    row.appendChild(tdIndex);
    row.appendChild(tdValue);
    tbody.appendChild(row);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "mt-2 text-xs text-slate-500";
    note.textContent = `Previewing ${PREVIEW_ROWS} of ${list.length} items.`;
    wrap.appendChild(note);
  }
  return wrap;
}

function renderArrayTable(list) {
  const wrap = document.createElement("div");
  wrap.className = "overflow-x-auto";
  const rowLength = list[0] ? list[0].length : 0;
  if (!rowLength) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = "Empty nested arrays";
    wrap.appendChild(note);
    return wrap;
  }
  const table = document.createElement("table");
  table.className = "min-w-full text-sm";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  Array.from({ length: rowLength }, (_, i) => `col ${i}`).forEach((label) => {
    const th = document.createElement("th");
    th.className =
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500";
    th.textContent = label;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  list.slice(0, PREVIEW_ROWS).forEach((row) => {
    const tr = document.createElement("tr");
    row.forEach((cell) => {
      const td = document.createElement("td");
      td.className = "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700";
      td.textContent = formatValue(cell);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "mt-2 text-xs text-slate-500";
    note.textContent = `Previewing ${PREVIEW_ROWS} of ${list.length} rows.`;
    wrap.appendChild(note);
  }
  return wrap;
}

function renderObjectList(list, title) {
  const wrap = document.createElement("div");
  wrap.className = "space-y-3";

  const keys = collectKeys(list);
  const numericFields = collectNumericFields(list);

  if (numericFields.length) {
    wrap.appendChild(renderObjectListChart(list, numericFields, title));
  }

  const preview = list.slice(0, PREVIEW_ROWS);
  const tableWrap = renderTable(preview, keys);
  wrap.appendChild(tableWrap);

  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = `Previewing ${PREVIEW_ROWS} of ${list.length} items.`;
    wrap.appendChild(note);
  }

  return wrap;
}

function renderTable(rows, columns) {
  const normalized = columns.map((col) =>
    typeof col === "string" ? { key: col, label: col } : col
  );
  const wrap = document.createElement("div");
  wrap.className = "overflow-x-auto";
  const table = document.createElement("table");
  table.className = "min-w-full text-sm";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  normalized.forEach((col) => {
    const th = document.createElement("th");
    th.className =
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500";
    th.textContent = col.label;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    normalized.forEach((col) => {
      const td = document.createElement("td");
      td.className = "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700";
      td.textContent = formatValue(row[col.key]);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function ensurePlotly(container) {
  if (window.Plotly) {
    return true;
  }
  const note = document.createElement("p");
  note.className = "text-xs text-sky-700";
  note.textContent = "Plotly.js failed to load. Check network access to the CDN.";
  container.appendChild(note);
  return false;
}

function createPlotBox() {
  const box = document.createElement("div");
  box.className =
    "plot-box resize overflow-hidden rounded-xl border border-sky-200 bg-white p-3";
  box.style.height = "340px";
  box.style.minHeight = "260px";
  box.style.width = "100%";

  const plot = document.createElement("div");
  plot.className = "plot-area h-full w-full";
  plot.style.minHeight = "240px";
  box.appendChild(plot);

  return { box, plot };
}

function attachPlotResizeObserver(plot, box) {
  if (!window.ResizeObserver || plot.dataset.plotlyObserver === "true") {
    return;
  }
  const observer = new ResizeObserver(() => {
    if (window.Plotly && plot.dataset.plotlyInitialized === "true") {
      Plotly.Plots.resize(plot);
    }
  });
  observer.observe(box);
  plot.dataset.plotlyObserver = "true";
}

function renderPlotly(plot, traces, layout) {
  if (!window.Plotly) {
    return;
  }
  const config = {
    responsive: true,
    displayModeBar: true,
    scrollZoom: true,
    displaylogo: false,
  };
  const finalLayout = {
    margin: { l: 64, r: 32, t: 32, b: 56, pad: 8 },
    hovermode: "closest",
    paper_bgcolor: "white",
    plot_bgcolor: "white",
    ...layout,
  };
  if (plot.dataset.plotlyInitialized === "true") {
    Plotly.react(plot, traces, finalLayout, config);
  } else {
    Plotly.newPlot(plot, traces, finalLayout, config);
    plot.dataset.plotlyInitialized = "true";
  }
}

function createModeSelect(onChange, defaultMode = "lines") {
  const label = document.createElement("label");
  label.className = "text-xs text-slate-500";
  label.textContent = "Style";
  const select = document.createElement("select");
  select.className =
    "ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sm text-slate-700";
  [
    { value: "lines", text: "line" },
    { value: "markers", text: "markers" },
    { value: "lines+markers", text: "line+markers" },
  ].forEach((optionData) => {
    const option = document.createElement("option");
    option.value = optionData.value;
    option.textContent = optionData.text;
    select.appendChild(option);
  });
  select.value = defaultMode;
  label.appendChild(select);
  if (onChange) {
    select.addEventListener("change", onChange);
  }
  return { label, select };
}

function resizePlotlyIn(container) {
  if (!window.Plotly) {
    return;
  }
  container.querySelectorAll(".plot-area").forEach((plot) => {
    if (plot.dataset.plotlyInitialized === "true") {
      Plotly.Plots.resize(plot);
    }
  });
}

function renderNumberSeriesChart(list, title) {
  const wrap = document.createElement("div");
  wrap.className = "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3";

  const controls = document.createElement("div");
  controls.className = "flex flex-wrap items-center gap-3";
  const { label: modeLabel, select: modeSelect } = createModeSelect(renderChart);
  controls.appendChild(modeLabel);
  wrap.appendChild(controls);

  const { box, plot } = createPlotBox();
  wrap.appendChild(box);

  if (!ensurePlotly(wrap)) {
    return wrap;
  }

  const xValues = list.map((_, i) => i);
  const yValues = list.map((value) =>
    Number.isFinite(value) ? value : null
  );

  function renderChart() {
    const mode = modeSelect.value;
    const traces = [
      {
        x: xValues,
        y: yValues,
        type: "scatter",
        mode,
        name: title || "value",
        line: { color: palette[0] },
        marker: { color: palette[0], size: 6 },
      },
    ];
    renderPlotly(plot, traces, {
      xaxis: { title: "index", automargin: true, showticklabels: true },
      yaxis: { title: title || "value", automargin: true, showticklabels: true },
      showlegend: false,
    });
  }

  renderChart();
  attachPlotResizeObserver(plot, box);

  return wrap;
}

function renderObjectListChart(list, numericFields, title, options = {}) {
  const wrap = document.createElement("div");
  wrap.className = "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3";

  const preferredX = options.xField || null;
  const preferredY = options.yFields || null;

  const controls = document.createElement("div");
  controls.className = "flex flex-wrap items-center gap-3";

  const xLabel = document.createElement("label");
  xLabel.className = "text-xs text-slate-500";
  xLabel.textContent = "X";
  const xSelect = document.createElement("select");
  xSelect.className =
    "ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sm text-slate-700";
  const indexOption = document.createElement("option");
  indexOption.value = "__index__";
  indexOption.textContent = "index";
  xSelect.appendChild(indexOption);
  numericFields.forEach((field) => {
    const option = document.createElement("option");
    option.value = field;
    option.textContent = field;
    xSelect.appendChild(option);
  });

  xLabel.appendChild(xSelect);
  controls.appendChild(xLabel);

  const { label: modeLabel, select: modeSelect } = createModeSelect(renderChart);
  controls.appendChild(modeLabel);

  const yWrap = document.createElement("div");
  yWrap.className = "flex flex-wrap gap-2";

  numericFields.forEach((field, idx) => {
    const label = document.createElement("label");
    label.className =
      "inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1 text-xs text-slate-600";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = field;
    checkbox.checked = preferredY ? preferredY.includes(field) : idx === 0;
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(field));
    yWrap.appendChild(label);
  });

  controls.appendChild(yWrap);
  wrap.appendChild(controls);

  const { box, plot } = createPlotBox();
  wrap.appendChild(box);

  if (!ensurePlotly(wrap)) {
    return wrap;
  }

  if (preferredX === "__index__" || numericFields.includes(preferredX)) {
    xSelect.value = preferredX;
  } else {
    const guessed = guessXField(list, numericFields);
    if (guessed) {
      xSelect.value = guessed;
    }
  }

  if (!yWrap.querySelector("input:checked") && numericFields.length) {
    yWrap.querySelector("input").checked = true;
  }

  function renderChart() {
    const xField = xSelect.value;
    const selected = Array.from(yWrap.querySelectorAll("input:checked")).map(
      (input) => input.value
    );
    if (!selected.length) {
      return;
    }

    const xValues = list.map((item, index) => {
      const rawX = xField === "__index__" ? index : item[xField];
      return Number.isFinite(rawX) ? rawX : null;
    });

    const mode = modeSelect.value;
    const traces = selected.map((field, idx) => ({
      x: xValues,
      y: list.map((item) =>
        Number.isFinite(item[field]) ? item[field] : null
      ),
      type: "scatter",
      mode,
      name: field,
      line: { color: palette[idx % palette.length] },
      marker: { color: palette[idx % palette.length], size: 6 },
    }));

    const yTitle = selected.length === 1 ? selected[0] : "";
    renderPlotly(plot, traces, {
      xaxis: {
        title: xField === "__index__" ? "index" : xField,
        automargin: true,
        showticklabels: true,
      },
      yaxis: {
        title: yTitle,
        automargin: true,
        showticklabels: true,
      },
      showlegend: selected.length > 1,
    });
  }

  xSelect.addEventListener("change", renderChart);
  yWrap.addEventListener("change", renderChart);
  renderChart();
  attachPlotResizeObserver(plot, box);

  return wrap;
}

function getByPath(data, path) {
  const trimmed = path.trim();
  if (!trimmed || trimmed === ".") {
    return data;
  }
  const segments = trimmed.split(".").filter(Boolean);
  let current = data;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx)) {
        return undefined;
      }
      current = current[idx];
    } else if (isPlainObject(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function parseQuery(text) {
  const [pathPart, rest] = text.split("|");
  const path = (pathPart || "").trim() || ".";
  const args = {};
  if (rest) {
    rest
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .forEach((token) => {
        const eq = token.indexOf("=");
        if (eq === -1) {
          return;
        }
        const key = token.slice(0, eq).trim();
        const value = token.slice(eq + 1).trim();
        args[key] = value;
      });
  }
  const yFields = args.y ? args.y.split(",").map((v) => v.trim()) : [];
  return { path, x: args.x, y: yFields.filter(Boolean) };
}

function renderQueryResult(data, query) {
  const result = document.createElement("div");
  result.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm space-y-3";

  const target = getByPath(data, query.path);
  if (!Array.isArray(target)) {
    result.textContent = "Query path must point to a list.";
    return result;
  }

  if (target.length === 0) {
    result.textContent = "Query list is empty.";
    return result;
  }

  const type = detectListType(target);
  if (type === "number") {
    result.appendChild(renderNumberSeriesChart(target, query.y[0] || "value"));
    return result;
  }

  if (type !== "object") {
    result.textContent = "Query expects a list of objects or numbers.";
    return result;
  }

  const numericFields = collectNumericFields(target);
  const xField = query.x || guessXField(target, numericFields) || "__index__";
  const requestedY = query.y.length
    ? query.y
    : numericFields.filter((field) => field !== xField).slice(0, 3);
  const yFields = requestedY.filter((field) => numericFields.includes(field));

  if (!yFields.length) {
    result.textContent = "No numeric fields available for Y axis.";
    return result;
  }

  const rows = target.slice(0, MAX_QUERY_ROWS).map((item, idx) => {
    const row = { x: xField === "__index__" ? idx : item[xField] };
    yFields.forEach((field) => {
      row[field] = item[field];
    });
    return row;
  });

  const xLabel = xField === "__index__" ? "index" : xField;
  const chartXField = numericFields.includes(xField) ? xField : "__index__";
  const columns = [
    { key: "x", label: `x: ${xLabel}` },
    ...yFields.map((field, idx) => ({
      key: field,
      label: idx === 0 ? `y: ${field}` : `y${idx + 1}: ${field}`,
    })),
  ];
  result.appendChild(renderTable(rows, columns));

  const chartTitle = yFields.length === 1 ? yFields[0] : "metric";
  const chart = renderObjectListChart(target, numericFields, chartTitle, {
    xField: chartXField,
    yFields,
  });
  result.appendChild(chart);

  if (target.length > MAX_QUERY_ROWS) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = `Previewing ${MAX_QUERY_ROWS} of ${target.length} rows.`;
    result.appendChild(note);
  }

  if (chartXField !== xField) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500";
    note.textContent = `Chart X axis uses index because ${xField} is not numeric.`;
    result.appendChild(note);
  }

  return result;
}

function handleQuery(event) {
  event.preventDefault();
  const input = document.getElementById("query-input");
  const error = document.getElementById("query-error");
  const result = document.getElementById("query-result");
  error.textContent = "";
  result.innerHTML = "";

  if (!state.currentData) {
    error.textContent = "Load a data file first.";
    return;
  }

  const query = parseQuery(input.value.trim());
  if (!query.path) {
    error.textContent = "Query path is missing.";
    return;
  }

  result.appendChild(renderQueryResult(state.currentData, query));
}

function handleFilter(event) {
  const value = event.target.value.toLowerCase();
  const tree = document.getElementById("file-tree");
  const items = Array.from(tree.querySelectorAll(".file-item"));
  items.forEach((item) => {
    const match = item.dataset.path.toLowerCase().includes(value);
    item.classList.toggle("hidden", value && !match);
  });

  tree.querySelectorAll("details").forEach((detail) => {
    const hasVisible = detail.querySelector(".file-item:not(.hidden)");
    if (value) {
      detail.open = true;
    } else {
      detail.open = detail.dataset.defaultOpen === "true";
    }
    detail.style.display = hasVisible ? "block" : "none";
  });
}

async function init() {
  try {
    const tree = await fetchJSON("/api/files");
    state.tree = tree;
    const rootLabel = document.getElementById("root-label");
    if (rootLabel) {
      rootLabel.textContent = tree.name;
    }
    const treeEl = document.getElementById("file-tree");
    treeEl.innerHTML = "";
    treeEl.appendChild(buildTree(tree, true));
  } catch (error) {
    document.getElementById("file-tree").textContent = error.message;
  }

  document.getElementById("file-filter").addEventListener("input", handleFilter);
  document.getElementById("query-form").addEventListener("submit", handleQuery);
}

init();
