const state = {
  tree: null,
  selectedPaths: [],
  activePath: null,
  currentPath: null,
  currentData: null,
  fileCache: new Map(),
  flatFiles: [],
  loadErrors: [],
};

const palette = [
  "#0ea5e9",
  "#14b8a6",
  "#22c55e",
  "#f59e0b",
  "#f97316",
  "#f43f5e",
  "#64748b",
  "#0f766e",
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
const SELECTED_FILE_CLASSES = [
  "bg-sky-200/80",
  "text-slate-900",
  "font-semibold",
  "dark:bg-slate-800/70",
  "dark:text-slate-100",
];
const ACTIVE_FILE_CLASSES = ["ring-2", "ring-sky-300", "dark:ring-sky-500/60"];
const THEME_STORAGE_KEY = "napkinview-theme";

function getStoredTheme() {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "dark" || stored === "light" ? stored : null;
}

function getPreferredTheme() {
  const stored = getStoredTheme();
  if (stored) {
    return stored;
  }
  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function isDarkMode() {
  return document.documentElement.classList.contains("dark");
}

function applyTheme(theme, options = {}) {
  const { persist = true } = options;
  const isDark = theme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  const toggle = document.getElementById("theme-toggle");
  if (toggle) {
    toggle.textContent = isDark ? "Light mode" : "Dark mode";
    toggle.setAttribute("aria-pressed", isDark ? "true" : "false");
  }
  if (persist) {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }
  refreshPlotTheme();
}

function initThemeToggle() {
  const toggle = document.getElementById("theme-toggle");
  if (!toggle) {
    return;
  }
  applyTheme(getPreferredTheme(), { persist: false });
  toggle.addEventListener("click", () => {
    applyTheme(isDarkMode() ? "light" : "dark");
  });
}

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

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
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
      "flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-semibold text-slate-700 hover:bg-sky-100/60 cursor-pointer dark:text-slate-200 dark:hover:bg-slate-800/60";
    const title = document.createElement("span");
    title.textContent = node.name;
    summary.appendChild(title);
    details.appendChild(summary);

    const wrapper = document.createElement("div");
    wrapper.className =
      "ml-3 border-l border-dashed border-sky-200/70 pl-3 dark:border-slate-700/60";
    node.children.forEach((child) => {
      wrapper.appendChild(buildTree(child));
    });
    details.appendChild(wrapper);

    return details;
  }

  const row = document.createElement("div");
  row.className =
    "file-item flex min-w-0 items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-sm text-slate-700 transition hover:bg-sky-100/70 dark:text-slate-200 dark:hover:bg-slate-800/70";
  row.dataset.path = node.path;

  const labelButton = document.createElement("button");
  labelButton.type = "button";
  labelButton.className = "flex-1 min-w-0 truncate text-left";
  labelButton.textContent = node.name;
  labelButton.title = node.name;

  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className =
    "add-file-button flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-xs font-semibold text-sky-600 transition hover:bg-sky-100/70 dark:border-slate-700/60 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-slate-800/70";
  addButton.textContent = "+";
  addButton.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleSelection(node.path, { makeActive: false });
  });

  row.addEventListener("click", (event) => handleFileClick(event, node.path));

  row.appendChild(labelButton);
  row.appendChild(addButton);
  return row;
}

function handleFileClick(event, path) {
  if (event.metaKey || event.ctrlKey) {
    toggleSelection(path, { makeActive: true });
    return;
  }
  applySelection([path], path);
}

function normalizeSelection(paths) {
  const seen = new Set();
  const result = [];
  paths.forEach((path) => {
    if (!path || seen.has(path)) {
      return;
    }
    seen.add(path);
    result.push(path);
  });
  return result;
}

function sameSelection(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function updateFileSelectionUI() {
  document.querySelectorAll(".file-item").forEach((item) => {
    const path = item.dataset.path;
    const isSelected = state.selectedPaths.includes(path);
    const isActive = state.activePath === path;
    item.classList.remove(...SELECTED_FILE_CLASSES, ...ACTIVE_FILE_CLASSES);
    if (isSelected) {
      item.classList.add(...SELECTED_FILE_CLASSES);
    }
    if (isActive) {
      item.classList.add(...ACTIVE_FILE_CLASSES);
    }
    const toggle = item.querySelector(".add-file-button");
    if (toggle) {
      toggle.textContent = isSelected ? "-" : "+";
    }
  });
}

async function withLoading(spinnerEl, action) {
  const loadingStart = performance.now();
  if (spinnerEl) {
    spinnerEl.classList.remove("hidden");
  }
  try {
    return await action();
  } finally {
    if (spinnerEl) {
      const elapsed = performance.now() - loadingStart;
      const minDuration = 300;
      if (elapsed < minDuration) {
        setTimeout(() => {
          spinnerEl.classList.add("hidden");
        }, minDuration - elapsed);
      } else {
        spinnerEl.classList.add("hidden");
      }
    }
  }
}

async function loadFileData(path) {
  if (state.fileCache.has(path)) {
    return state.fileCache.get(path);
  }
  const payload = await fetchJSON(`/api/file?path=${encodeURIComponent(path)}`);
  state.fileCache.set(path, payload);
  return payload;
}

async function ensureFilesLoaded(paths) {
  const missing = paths.filter((path) => !state.fileCache.has(path));
  if (!missing.length) {
    return [];
  }
  const errors = [];
  await Promise.all(
    missing.map(async (path) => {
      try {
        await loadFileData(path);
      } catch (error) {
        errors.push({ path, error });
      }
    })
  );
  return errors;
}

async function applySelection(paths, activePath, options = {}) {
  const normalized = normalizeSelection(paths);
  const nextActive =
    activePath && normalized.includes(activePath) ? activePath : normalized[0] || null;
  if (
    !options.force &&
    sameSelection(state.selectedPaths, normalized) &&
    state.activePath === nextActive
  ) {
    return;
  }
  state.selectedPaths = normalized;
  state.activePath = nextActive;
  updateFileSelectionUI();
  state.loadErrors = [];

  const fileMeta = document.getElementById("file-meta");
  const viewer = document.getElementById("viewer");
  if (viewer) {
    viewer.innerHTML = "";
  }

  if (!normalized.length) {
    renderSelectionView();
    return;
  }

  if (fileMeta) {
    fileMeta.textContent = "Loading data...";
  }

  const spinner = document.getElementById("file-loading");
  const spinnerText = document.getElementById("file-loading-text");
  if (spinnerText) {
    spinnerText.textContent = "Loading file data...";
  }
  await withLoading(spinner, async () => {
    state.loadErrors = await ensureFilesLoaded(normalized);
  });

  if (state.loadErrors.length) {
    const failed = new Set(state.loadErrors.map((item) => item.path));
    state.selectedPaths = state.selectedPaths.filter((path) => !failed.has(path));
    if (failed.has(state.activePath)) {
      state.activePath = state.selectedPaths[0] || null;
    }
    updateFileSelectionUI();
  }

  renderSelectionView();
}

function toggleSelection(path, { makeActive = true } = {}) {
  const next = state.selectedPaths.includes(path)
    ? state.selectedPaths.filter((item) => item !== path)
    : [...state.selectedPaths, path];
  const nextActive = makeActive ? path : state.activePath;
  applySelection(next, nextActive);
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
    dt.className =
      "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400";
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.className = "text-sm font-semibold text-slate-900 dark:text-slate-100";
    dd.textContent = formatScalar(value);
    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    grid.appendChild(wrapper);
  });
  return grid;
}

function renderValue(value, title, options = {}) {
  if (Array.isArray(value)) {
    return renderList(value, title || "list", options);
  }
  if (isPlainObject(value)) {
    return renderObject(value, title, options);
  }

  const block = document.createElement("div");
  block.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm space-y-3 dark:border-slate-700/60 dark:bg-slate-900/80";
  if (title) {
    const heading = document.createElement("h3");
    heading.className =
      "text-xs font-semibold uppercase tracking-[0.2em] text-sky-600 dark:text-sky-300";
    heading.textContent = title;
    block.appendChild(heading);
  }
  const grid = renderScalarGrid([["value", value]]);
  block.appendChild(grid);
  return block;
}

function renderObject(obj, title, options = {}) {
  const block = document.createElement("div");
  block.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm space-y-3 dark:border-slate-700/60 dark:bg-slate-900/80";

  if (title) {
    const heading = document.createElement("h3");
    heading.className =
      "text-xs font-semibold uppercase tracking-[0.2em] text-sky-600 dark:text-sky-300";
    heading.textContent = title;
    block.appendChild(heading);
  }

  let entries = [];
  if (options.keyOrder && options.keyOrder.length) {
    const missingLabel = options.missingLabel || "(missing)";
    const keyTypes = options.keyTypes || {};
    entries = options.keyOrder.map((key) => {
      const hasKey = Object.prototype.hasOwnProperty.call(obj, key);
      const value = hasKey ? obj[key] : missingLabel;
      const expectedComplex = keyTypes[key] === "complex";
      return { key, value, expectedComplex };
    });
  } else {
    entries = Object.entries(obj).map(([key, value]) => ({
      key,
      value,
      expectedComplex: false,
    }));
  }
  const scalarEntries = entries.filter(
    (entry) => isScalar(entry.value) && !entry.expectedComplex
  );
  if (scalarEntries.length) {
    block.appendChild(
      renderScalarGrid(scalarEntries.map((entry) => [entry.key, entry.value]))
    );
  }

  const nestedOptions = { ...options };
  delete nestedOptions.keyOrder;
  delete nestedOptions.keyTypes;
  delete nestedOptions.missingLabel;

  entries.forEach((entry) => {
    if (isScalar(entry.value) && !entry.expectedComplex) {
      return;
    }
    block.appendChild(renderValue(entry.value, entry.key, nestedOptions));
  });

  return block;
}

function renderList(list, title, options = {}) {
  const wrapper = document.createElement("details");
  const type = detectListType(list);
  wrapper.className =
    "rounded-2xl border border-slate-200/70 bg-white/90 p-5 shadow-sm dark:border-slate-700/60 dark:bg-slate-900/80";
  wrapper.open = type === "number" || list.length <= 40;

  const summary = document.createElement("summary");
  summary.className = "cursor-pointer text-sm font-semibold text-slate-900 dark:text-slate-100";
  summary.textContent = `${title} (list, ${list.length} items)`;
  wrapper.appendChild(summary);

  const body = document.createElement("div");
  body.className = "mt-4 space-y-3";
  const meta = document.createElement("div");
  meta.className = "flex flex-wrap gap-2";

  const typeBadge = document.createElement("span");
  typeBadge.className =
    "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-200";
  typeBadge.textContent = `type: ${type}`;
  meta.appendChild(typeBadge);

  const lenBadge = document.createElement("span");
  lenBadge.className =
    "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-200";
  lenBadge.textContent = `items: ${list.length}`;
  meta.appendChild(lenBadge);

  body.appendChild(meta);

  if (type === "empty") {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = "Empty list";
    body.appendChild(note);
  } else if (type === "number") {
    const stats = computeStats(list);
    if (stats) {
      const statsBadge = document.createElement("span");
      statsBadge.className =
        "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-200";
      statsBadge.textContent = `min ${formatNumber(stats.min)} max ${formatNumber(
        stats.max
      )} mean ${formatNumber(stats.mean)}`;
      meta.appendChild(statsBadge);
    }
    if (options.showCharts === false) {
      body.appendChild(renderScalarList(list));
    } else {
      body.appendChild(renderNumberSeriesChart(list, title));
    }
  } else if (type === "scalar") {
    body.appendChild(renderScalarList(list));
  } else if (type === "object") {
    body.appendChild(renderObjectList(list, title, options));
  } else if (type === "array") {
    body.appendChild(renderArrayTable(list));
  } else {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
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
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
    th.textContent = label;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  list.slice(0, PREVIEW_ROWS).forEach((value, index) => {
    const row = document.createElement("tr");
    const tdIndex = document.createElement("td");
    tdIndex.className =
      "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
    tdIndex.textContent = index;
    const tdValue = document.createElement("td");
    tdValue.className =
      "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
    tdValue.textContent = formatValue(value);
    row.appendChild(tdIndex);
    row.appendChild(tdValue);
    tbody.appendChild(row);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "mt-2 text-xs text-slate-500 dark:text-slate-400";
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
    note.className = "text-xs text-slate-500 dark:text-slate-400";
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
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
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
      td.className =
        "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
      td.textContent = formatValue(cell);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "mt-2 text-xs text-slate-500 dark:text-slate-400";
    note.textContent = `Previewing ${PREVIEW_ROWS} of ${list.length} rows.`;
    wrap.appendChild(note);
  }
  return wrap;
}

function renderObjectList(list, title, options = {}) {
  const wrap = document.createElement("div");
  wrap.className = "space-y-3";

  const keys = collectKeys(list);
  const numericFields = collectNumericFields(list);

  if (numericFields.length && options.showCharts !== false) {
    wrap.appendChild(renderObjectListChart(list, numericFields, title));
  }

  const preview = list.slice(0, PREVIEW_ROWS);
  const tableWrap = renderTable(preview, keys);
  wrap.appendChild(tableWrap);

  if (list.length > PREVIEW_ROWS) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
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
      "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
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
      td.className =
        "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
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
  note.className = "text-xs text-sky-700 dark:text-sky-300";
  note.textContent = "Plotly.js failed to load. Check network access to the CDN.";
  container.appendChild(note);
  return false;
}

function createPlotBox() {
  const box = document.createElement("div");
  box.className =
    "plot-box resize overflow-hidden rounded-xl border border-sky-200 bg-white p-3 dark:border-slate-700/60 dark:bg-slate-900/80";
  box.style.height = "340px";
  box.style.minHeight = "260px";
  box.style.width = "100%";
  box.style.maxWidth = "100%";
  box.style.boxSizing = "border-box";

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
    clampPlotBoxToMain(box);
    if (window.Plotly && plot.dataset.plotlyInitialized === "true") {
      Plotly.Plots.resize(plot);
    }
  });
  observer.observe(box);
  plot.dataset.plotlyObserver = "true";
}

function getPlotThemeLayout() {
  if (isDarkMode()) {
    return {
      paper_bgcolor: "#0f172a",
      plot_bgcolor: "#0f172a",
      font: { color: "#e2e8f0" },
      xaxis: {
        gridcolor: "#1e293b",
        zerolinecolor: "#334155",
        linecolor: "#334155",
        tickcolor: "#64748b",
      },
      yaxis: {
        gridcolor: "#1e293b",
        zerolinecolor: "#334155",
        linecolor: "#334155",
        tickcolor: "#64748b",
      },
      legend: { font: { color: "#e2e8f0" } },
    };
  }
  return {
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { color: "#0f172a" },
    xaxis: {
      gridcolor: "#e2e8f0",
      zerolinecolor: "#cbd5f5",
      linecolor: "#cbd5f5",
      tickcolor: "#94a3b8",
    },
    yaxis: {
      gridcolor: "#e2e8f0",
      zerolinecolor: "#cbd5f5",
      linecolor: "#cbd5f5",
      tickcolor: "#94a3b8",
    },
    legend: { font: { color: "#0f172a" } },
  };
}

function getPlotThemeRelayout(theme) {
  return {
    paper_bgcolor: theme.paper_bgcolor,
    plot_bgcolor: theme.plot_bgcolor,
    "font.color": theme.font.color,
    "xaxis.gridcolor": theme.xaxis.gridcolor,
    "xaxis.zerolinecolor": theme.xaxis.zerolinecolor,
    "xaxis.linecolor": theme.xaxis.linecolor,
    "xaxis.tickcolor": theme.xaxis.tickcolor,
    "yaxis.gridcolor": theme.yaxis.gridcolor,
    "yaxis.zerolinecolor": theme.yaxis.zerolinecolor,
    "yaxis.linecolor": theme.yaxis.linecolor,
    "yaxis.tickcolor": theme.yaxis.tickcolor,
    "legend.font.color": theme.legend.font.color,
  };
}

function refreshPlotTheme() {
  if (!window.Plotly) {
    return;
  }
  const relayout = getPlotThemeRelayout(getPlotThemeLayout());
  document.querySelectorAll(".plot-area").forEach((plot) => {
    if (plot.dataset.plotlyInitialized === "true") {
      Plotly.relayout(plot, relayout);
    }
  });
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
  const theme = getPlotThemeLayout();
  const finalLayout = {
    margin: { l: 64, r: 32, t: 32, b: 56, pad: 8 },
    hovermode: "closest",
    ...theme,
    ...layout,
  };
  finalLayout.xaxis = { ...theme.xaxis, ...(layout && layout.xaxis ? layout.xaxis : {}) };
  finalLayout.yaxis = { ...theme.yaxis, ...(layout && layout.yaxis ? layout.yaxis : {}) };
  if (layout && layout.legend) {
    finalLayout.legend = { ...theme.legend, ...layout.legend };
  }
  if (plot.dataset.plotlyInitialized === "true") {
    Plotly.react(plot, traces, finalLayout, config);
  } else {
    Plotly.newPlot(plot, traces, finalLayout, config);
    plot.dataset.plotlyInitialized = "true";
  }
}

function createModeSelect(onChange, defaultMode = "lines") {
  const label = document.createElement("label");
  label.className = "text-xs text-slate-500 dark:text-slate-400";
  label.textContent = "Style";
  const select = document.createElement("select");
  select.className =
    "ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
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

function getMainPanelMaxWidth(box) {
  const panel = document.getElementById("main-panel");
  if (!panel) {
    return null;
  }
  const panelWidth = panel.clientWidth || null;
  if (!panelWidth) {
    return null;
  }
  const parentWidth = box && box.parentElement ? box.parentElement.clientWidth : null;
  if (parentWidth && parentWidth > 0) {
    return Math.min(panelWidth, parentWidth);
  }
  return panelWidth;
}

function clampPlotBoxToMain(box) {
  const maxWidth = getMainPanelMaxWidth(box);
  if (!box || !maxWidth) {
    return;
  }
  const rect = box.getBoundingClientRect();
  if (rect.width > maxWidth + 1) {
    box.style.width = "100%";
  }
  box.style.maxWidth = "100%";
  box.style.boxSizing = "border-box";
}

function clampAllPlotBoxes() {
  const panel = document.getElementById("main-panel");
  if (!panel) {
    return;
  }
  panel.querySelectorAll(".plot-box").forEach((box) => {
    clampPlotBoxToMain(box);
  });
}

function renderNumberSeriesChart(list, title) {
  const wrap = document.createElement("div");
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3 dark:border-slate-700/60 dark:bg-slate-900/70";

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
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3 dark:border-slate-700/60 dark:bg-slate-900/70";

  const preferredX = options.xField || null;
  const preferredY = options.yFields || null;

  const controls = document.createElement("div");
  controls.className = "flex flex-wrap items-center gap-3";

  const xLabel = document.createElement("label");
  xLabel.className = "text-xs text-slate-500 dark:text-slate-400";
  xLabel.textContent = "X";
  const xSelect = document.createElement("select");
  xSelect.className =
    "ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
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
      "inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1 text-xs text-slate-600 dark:border-slate-700/60 dark:bg-slate-900 dark:text-slate-200";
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

function renderSelectionView() {
  const fileTitle = document.getElementById("file-title");
  const fileMeta = document.getElementById("file-meta");
  const fileSize = document.getElementById("file-size");
  const viewer = document.getElementById("viewer");
  if (!viewer) {
    return;
  }
  viewer.innerHTML = "";

  if (state.loadErrors.length) {
    const errorBlock = document.createElement("div");
    errorBlock.className =
      "rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm text-sky-700 dark:border-slate-700/60 dark:bg-slate-900/70 dark:text-sky-300";
    state.loadErrors.forEach((item) => {
      const line = document.createElement("div");
      line.textContent = `${item.path}: ${item.error.message}`;
      errorBlock.appendChild(line);
    });
    viewer.appendChild(errorBlock);
  }

  if (!state.selectedPaths.length) {
    if (fileTitle) {
      fileTitle.textContent = "Select a file";
    }
    if (fileMeta) {
      fileMeta.textContent = "Pick one or more files to render their structure.";
    }
    if (fileSize) {
      fileSize.classList.add("hidden");
    }
    state.currentPath = null;
    state.currentData = null;
    return;
  }

  if (state.activePath && state.fileCache.has(state.activePath)) {
    const activePayload = state.fileCache.get(state.activePath);
    state.currentPath = state.activePath;
    state.currentData = activePayload.data;
  }

  if (state.selectedPaths.length === 1) {
    const path = state.selectedPaths[0];
    const payload = state.fileCache.get(path);
    if (fileTitle) {
      fileTitle.textContent = path;
    }
    if (fileMeta) {
      fileMeta.textContent = describeData(payload.data);
    }
    if (fileSize) {
      if (payload.size) {
        fileSize.textContent = formatBytes(payload.size);
        fileSize.classList.remove("hidden");
      } else {
        fileSize.classList.add("hidden");
      }
    }
    viewer.appendChild(renderValue(payload.data, null));
    return;
  }

  if (fileTitle) {
    fileTitle.textContent = `Comparison (${state.selectedPaths.length} files)`;
  }
  if (fileMeta) {
    fileMeta.textContent = `Showing per-file views with shared plots across ${state.selectedPaths.length} files.`;
  }
  if (fileSize) {
    fileSize.classList.add("hidden");
  }

  const payloads = state.selectedPaths
    .map((path) => state.fileCache.get(path) || { path, size: null, data: null });
  viewer.appendChild(renderComparisonView(state.selectedPaths, payloads));
}

function labelFromValue(value) {
  if (value === undefined || value === null) {
    return "(missing)";
  }
  return formatValue(value);
}

function renderSharedNumberSeriesChart(seriesList, labels, title, options = {}) {
  const wrap = document.createElement("div");
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3 dark:border-slate-700/60 dark:bg-slate-900/70";

  const heading = document.createElement("p");
  heading.className =
    "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400";
  heading.textContent = title;
  wrap.appendChild(heading);

  if (options.missingLabels && options.missingLabels.length) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = `Missing in: ${options.missingLabels.join(", ")}`;
    wrap.appendChild(note);
  }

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

  function renderChart() {
    const mode = modeSelect.value;
    const traces = seriesList
      .map((series, idx) => {
        if (!series || !series.length) {
          return null;
        }
        return {
          x: series.map((_, i) => i),
          y: series.map((value) => (Number.isFinite(value) ? value : null)),
          type: "scatter",
          mode,
          name: labels[idx],
          line: { color: palette[idx % palette.length] },
          marker: { color: palette[idx % palette.length], size: 6 },
        };
      })
      .filter(Boolean);
    if (!traces.length) {
      return;
    }
    renderPlotly(plot, traces, {
      xaxis: { title: "index", automargin: true, showticklabels: true },
      yaxis: { title, automargin: true, showticklabels: true },
      showlegend: true,
    });
  }

  renderChart();
  attachPlotResizeObserver(plot, box);
  return wrap;
}

function unionNumericFields(lists) {
  const fields = new Set();
  lists.forEach((list) => {
    collectNumericFields(list).forEach((field) => fields.add(field));
  });
  return Array.from(fields);
}

function renderSharedObjectSeriesChart(lists, labels, title, options = {}) {
  const wrap = document.createElement("div");
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3 dark:border-slate-700/60 dark:bg-slate-900/70";

  const heading = document.createElement("p");
  heading.className =
    "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400";
  heading.textContent = title;
  wrap.appendChild(heading);

  if (options.missingLabels && options.missingLabels.length) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = `Missing in: ${options.missingLabels.join(", ")}`;
    wrap.appendChild(note);
  }

  const numericFields = unionNumericFields(lists);
  if (!numericFields.length) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = "No numeric fields available to plot.";
    wrap.appendChild(note);
    return wrap;
  }

  const controls = document.createElement("div");
  controls.className = "flex flex-wrap items-center gap-3";

  const xLabel = document.createElement("label");
  xLabel.className = "text-xs text-slate-500 dark:text-slate-400";
  xLabel.textContent = "X";
  const xSelect = document.createElement("select");
  xSelect.className =
    "ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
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

  const yWrap = document.createElement("div");
  yWrap.className = "flex flex-wrap gap-2";

  numericFields.forEach((field, idx) => {
    const label = document.createElement("label");
    label.className =
      "inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1 text-xs text-slate-600 dark:border-slate-700/60 dark:bg-slate-900 dark:text-slate-200";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = field;
    checkbox.checked = idx === 0;
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(field));
    yWrap.appendChild(label);
  });

  controls.appendChild(yWrap);

  const { label: modeLabel, select: modeSelect } = createModeSelect(renderChart);
  controls.appendChild(modeLabel);
  wrap.appendChild(controls);

  const { box, plot } = createPlotBox();
  wrap.appendChild(box);

  if (!ensurePlotly(wrap)) {
    return wrap;
  }

  const sampleList = lists.find((list) => list.length) || lists[0];
  const guessed = sampleList ? guessXField(sampleList, numericFields) : null;
  if (guessed) {
    xSelect.value = guessed;
  }

  const dashStyles = ["solid", "dash", "dot", "dashdot"];

  function renderChart() {
    const xField = xSelect.value;
    const selected = Array.from(yWrap.querySelectorAll("input:checked")).map(
      (input) => input.value
    );
    if (!selected.length) {
      return;
    }
    const mode = modeSelect.value;
    const traces = [];

    selected.forEach((field, fieldIdx) => {
      lists.forEach((list, idx) => {
        if (!list.length) {
          return;
        }
        const xValues = list.map((item, index) => {
          const raw = xField === "__index__" ? index : item[xField];
          return Number.isFinite(raw) ? raw : null;
        });
        const yValues = list.map((item) =>
          Number.isFinite(item[field]) ? item[field] : null
        );
        if (!yValues.some((value) => Number.isFinite(value))) {
          return;
        }
        traces.push({
          x: xValues,
          y: yValues,
          type: "scatter",
          mode,
          name: `${labels[idx]} - ${field}`,
          line: {
            color: palette[idx % palette.length],
            dash: dashStyles[fieldIdx % dashStyles.length],
          },
          marker: { color: palette[idx % palette.length], size: 6 },
        });
      });
    });

    if (!traces.length) {
      return;
    }

    renderPlotly(plot, traces, {
      xaxis: {
        title: xField === "__index__" ? "index" : xField,
        automargin: true,
        showticklabels: true,
      },
      yaxis: { title: "value", automargin: true, showticklabels: true },
      showlegend: traces.length > 1,
    });
  }

  xSelect.addEventListener("change", renderChart);
  yWrap.addEventListener("change", renderChart);
  renderChart();
  attachPlotResizeObserver(plot, box);

  return wrap;
}

function renderComparisonView(paths, payloads) {
  const wrap = document.createElement("div");
  wrap.className = "space-y-4";

  const baseLabels = paths.map((path) => path.split("/").pop());
  const duplicate = baseLabels.some(
    (label, idx) => baseLabels.indexOf(label) !== idx
  );
  const labels = duplicate ? paths.slice() : baseLabels;
  const dataList = payloads.map((payload) => payload.data);

  const summary = document.createElement("div");
  summary.className =
    "rounded-xl border border-slate-200/70 bg-white/90 p-3 text-xs text-slate-600 dark:border-slate-700/60 dark:bg-slate-900/80 dark:text-slate-200";
  summary.textContent = `Comparing: ${labels.join(", ")}`;
  wrap.appendChild(summary);

  if (!dataList.length) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = "No data available for comparison.";
    wrap.appendChild(note);
    return wrap;
  }

  const orderedKeys = [];
  const seenKeys = new Set();
  const keyTypes = {};

  const addKey = (key, value) => {
    if (seenKeys.has(key)) {
      return;
    }
    seenKeys.add(key);
    orderedKeys.push(key);
    keyTypes[key] = isScalar(value) ? "scalar" : "complex";
  };

  if (isPlainObject(dataList[0])) {
    Object.keys(dataList[0]).forEach((key) => {
      addKey(key, dataList[0][key]);
    });
  }
  dataList.forEach((data) => {
    if (!isPlainObject(data)) {
      return;
    }
    Object.keys(data).forEach((key) => {
      if (!seenKeys.has(key)) {
        addKey(key, data[key]);
      }
    });
  });

  const plotSection = document.createElement("div");
  plotSection.className = "space-y-3";
  const plotHeader = document.createElement("h3");
  plotHeader.className =
    "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400";
  plotHeader.textContent = "Shared series plots";
  plotSection.appendChild(plotHeader);

  let plotCount = 0;
  orderedKeys.forEach((key) => {
    const values = dataList.map((item) =>
      isPlainObject(item) ? item[key] : undefined
    );
    const listTypes = values.map((value) =>
      Array.isArray(value) ? detectListType(value) : "none"
    );
    const hasNumber = listTypes.includes("number");
    const hasObject = listTypes.includes("object");
    const allNumber = hasNumber &&
      !hasObject &&
      listTypes.every((type) => type === "number" || type === "empty" || type === "none");
    const allObject = hasObject &&
      !hasNumber &&
      listTypes.every((type) => type === "object" || type === "empty" || type === "none");
    const missingLabels = listTypes
      .map((type, idx) => (type === "none" ? labels[idx] : null))
      .filter(Boolean);
    const normalizedLists = values.map((value) =>
      Array.isArray(value) ? value : []
    );
    if (allNumber) {
      plotSection.appendChild(
        renderSharedNumberSeriesChart(normalizedLists, labels, key, {
          missingLabels,
        })
      );
      plotCount += 1;
    } else if (allObject) {
      plotSection.appendChild(
        renderSharedObjectSeriesChart(normalizedLists, labels, key, {
          missingLabels,
        })
      );
      plotCount += 1;
    }
  });

  if (plotCount === 0) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = "No shared numeric series found to plot.";
    plotSection.appendChild(note);
  }

  wrap.appendChild(plotSection);

  const columns = document.createElement("div");
  columns.className = "grid gap-4 lg:grid-cols-2 xl:grid-cols-3";

  dataList.forEach((data, idx) => {
    const card = document.createElement("div");
    card.className =
      "rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm space-y-3 dark:border-slate-700/60 dark:bg-slate-900/80";
    const header = document.createElement("div");
    header.className = "flex flex-wrap items-center justify-between gap-2";
    const title = document.createElement("h3");
    title.className = "text-sm font-semibold text-slate-900 dark:text-slate-100";
    title.textContent = labels[idx];
    title.title = paths[idx];
    header.appendChild(title);
    const size = payloads[idx] && payloads[idx].size ? formatBytes(payloads[idx].size) : "";
    if (size) {
      const badge = document.createElement("span");
      badge.className =
        "rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-200";
      badge.textContent = size;
      header.appendChild(badge);
    }
    card.appendChild(header);

    const options = { showCharts: false };
    if (isPlainObject(data) && orderedKeys.length) {
      options.keyOrder = orderedKeys;
      options.keyTypes = keyTypes;
      options.missingLabel = "(missing)";
    }
    card.appendChild(renderValue(data, null, options));
    columns.appendChild(card);
  });

  wrap.appendChild(columns);

  return wrap;
}

function splitPathSegments(path) {
  const trimmed = path.trim();
  if (!trimmed || trimmed === "." || trimmed === "/") {
    return [];
  }
  const normalized = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  if (normalized.includes("/")) {
    return normalized.split("/").filter(Boolean);
  }
  return normalized.split(".").filter(Boolean);
}

function getByPath(data, path) {
  const segments = splitPathSegments(path);
  if (!segments.length) {
    return data;
  }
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

const TABLE_DEFAULT_QUERY = [
  "filepath_filter=",
  "rows=__file_name__",
  "cols=",
  "values=metrics/0/train_loss,metrics/0/val_loss",
  "grouping=",
  "grouping_agg=",
  "filter=",
  "agg=avg",
  "data_transform=",
  "format_bold=min",
  "format_italic=max",
  "format_underscore=",
  "format_scope=column",
  "data_format=",
  "remove_empty_rows=false",
  "remove_empty_columns=false",
  "table_separator=true",
  "latex_separators=false",
].join("\n");

function average(values) {
  if (!values.length) {
    return null;
  }
  const sum = values.reduce((acc, value) => acc + value, 0);
  return sum / values.length;
}

function secondBest(values, mode) {
  if (!values.length) {
    return null;
  }
  const unique = Array.from(new Set(values)).sort((a, b) => a - b);
  if (unique.length === 1) {
    return unique[0];
  }
  return mode === "max" ? unique[unique.length - 2] : unique[1];
}

const AGGREGATORS = {
  avg: (values) => average(values),
  mean: (values) => average(values),
  sum: (values) => (values.length ? values.reduce((acc, value) => acc + value, 0) : null),
  min: (values) => (values.length ? Math.min(...values) : null),
  max: (values) => (values.length ? Math.max(...values) : null),
  std: (values) => {
    if (!values.length) {
      return null;
    }
    const mean = average(values);
    if (mean === null) {
      return null;
    }
    const variance =
      values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance);
  },
  max2nd: (values) => (values.length ? secondBest(values, "max") : null),
  min2nd: (values) => (values.length ? secondBest(values, "min") : null),
  count: (values) => values.length,
  first: (values) => (values.length ? values[0] : null),
  last: (values) => (values.length ? values[values.length - 1] : null),
};

function splitCommaList(value) {
  const items = [];
  let buffer = "";
  let depth = 0;
  let quote = null;

  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (quote) {
      if (char === "\\" && i + 1 < value.length) {
        buffer += char + value[i + 1];
        i += 1;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      buffer += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      buffer += char;
      continue;
    }
    if (char === "[" || char === "{" || char === "(") {
      depth += 1;
      buffer += char;
      continue;
    }
    if (char === "]" || char === "}" || char === ")") {
      depth = Math.max(0, depth - 1);
      buffer += char;
      continue;
    }
    if (char === "," && depth === 0) {
      const trimmed = buffer.trim();
      if (trimmed) {
        items.push(trimmed);
      }
      buffer = "";
      continue;
    }
    buffer += char;
  }

  const trimmed = buffer.trim();
  if (trimmed) {
    items.push(trimmed);
  }
  return items;
}

function parseList(value) {
  return splitCommaList(value).map((item) => item.trim()).filter(Boolean);
}

function parseBoolean(value, label) {
  if (typeof value === "boolean") {
    return value;
  }
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return false;
  }
  if (["true", "1", "yes", "y"].includes(trimmed)) {
    return true;
  }
  if (["false", "0", "no", "n"].includes(trimmed)) {
    return false;
  }
  throw new Error(`${label} must be true or false.`);
}

function parseValue(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  const quoted =
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'));
  if (quoted) {
    const inner = trimmed.slice(1, -1);
    return inner.replace(/\\(['"\\])/g, "$1");
  }
  if (trimmed === "true") {
    return true;
  }
  if (trimmed === "false") {
    return false;
  }
  if (trimmed === "null") {
    return null;
  }
  const numeric = Number(trimmed);
  if (!Number.isNaN(numeric) && trimmed !== "") {
    return numeric;
  }
  return trimmed;
}

function parseCustomDimension(token) {
  const trimmed = token.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return null;
  }
  const inner = trimmed.slice(1, -1).trim();
  const match = inner.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+)$/i);
  if (!match) {
    throw new Error(`Invalid custom dimension: ${token}`);
  }
  const name = match[1];
  const listRaw = match[2].trim();
  if (!listRaw.startsWith("[") || !listRaw.endsWith("]")) {
    throw new Error(`Custom dimension list must use [..]: ${token}`);
  }
  const values = splitCommaList(listRaw.slice(1, -1)).map(parseValue).filter((value) => value !== "");
  if (!values.length) {
    throw new Error(`Custom dimension list is empty: ${token}`);
  }
  return { type: "custom", name, values };
}

function parseDimensionList(tokens) {
  return tokens.map((token) => {
    const custom = parseCustomDimension(token);
    if (custom) {
      return custom;
    }
    return { type: "field", key: token };
  });
}

function collectCustomDims(rowDims, colDims) {
  const map = new Map();
  [...rowDims, ...colDims].forEach((dim) => {
    if (dim.type !== "custom") {
      return;
    }
    if (map.has(dim.name)) {
      const existing = map.get(dim.name).values;
      const same =
        existing.length === dim.values.length &&
        existing.every((value, idx) => value === dim.values[idx]);
      if (!same) {
        throw new Error(`Custom dimension ${dim.name} has conflicting values.`);
      }
      return;
    }
    map.set(dim.name, dim);
  });
  return Array.from(map.values());
}

function extractTemplateKeys(text) {
  const keys = new Set();
  const matcher = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
  let match = matcher.exec(text);
  while (match) {
    keys.add(match[1]);
    match = matcher.exec(text);
  }
  return Array.from(keys);
}

function validateTemplateUsage(entries, customKeys, label) {
  entries.forEach((entry) => {
    extractTemplateKeys(entry).forEach((key) => {
      if (!customKeys.has(key)) {
        throw new Error(`Unknown template key ${key} in ${label}: ${entry}`);
      }
    });
  });
}

function applyTemplate(text, context, label) {
  if (!text.includes("{")) {
    return text;
  }
  return text.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, key) => {
    if (!context || !(key in context)) {
      throw new Error(`Missing template value for ${key}${label ? ` in ${label}` : ""}.`);
    }
    return String(context[key]);
  });
}

function compileRegex(pattern) {
  const trimmed = pattern.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("/") && trimmed.lastIndexOf("/") > 0) {
    const lastSlash = trimmed.lastIndexOf("/");
    const source = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1);
    return new RegExp(source, flags);
  }
  return new RegExp(trimmed);
}

function compileFilepathRegex(pattern) {
  return compileRegex(pattern);
}

function buildCustomContexts(customDims) {
  if (!customDims.length) {
    return [{}];
  }
  let contexts = [{}];
  customDims.forEach((dim) => {
    const next = [];
    contexts.forEach((context) => {
      dim.values.forEach((value) => {
        next.push({ ...context, [dim.name]: value });
      });
    });
    contexts = next;
  });
  return contexts;
}

function roundNumber(value, digits = 0) {
  if (!Number.isFinite(value)) {
    return value;
  }
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function compileDataTransform(expression) {
  const trimmed = expression.trim();
  if (!trimmed) {
    return null;
  }
  let arg = "x";
  let body = trimmed;
  if (trimmed.startsWith("lambda")) {
    const match = trimmed.match(/^lambda\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*(.+)$/);
    if (!match) {
      throw new Error("data_transform lambda must look like: lambda x: expression");
    }
    arg = match[1];
    body = match[2];
  }
  try {
    const fn = new Function(arg, "round", `return (${body});`);
    return (value) => fn(value, roundNumber);
  } catch (error) {
    throw new Error(`Invalid data_transform: ${error.message}`);
  }
}

function tokenizeFilterExpression(text) {
  const tokens = [];
  let buffer = "";
  let depth = 0;
  let quote = null;
  const lower = text.toLowerCase();

  function isBoundary(char) {
    return !char || /\s/.test(char) || char === "(" || char === ")";
  }

  function flushBuffer() {
    if (buffer.trim()) {
      tokens.push(buffer.trim());
    }
    buffer = "";
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === "\\" && i + 1 < text.length) {
        buffer += char + text[i + 1];
        i += 1;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      buffer += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      buffer += char;
      continue;
    }
    if (char === "[" || char === "{") {
      depth += 1;
      buffer += char;
      continue;
    }
    if (char === "]" || char === "}") {
      depth = Math.max(0, depth - 1);
      buffer += char;
      continue;
    }
    if (depth === 0 && (char === "(" || char === ")")) {
      flushBuffer();
      tokens.push(char);
      continue;
    }
    if (depth === 0) {
      if (
        lower.startsWith("and", i) &&
        isBoundary(text[i - 1]) &&
        isBoundary(text[i + 3])
      ) {
        flushBuffer();
        tokens.push("and");
        i += 2;
        continue;
      }
      if (
        lower.startsWith("or", i) &&
        isBoundary(text[i - 1]) &&
        isBoundary(text[i + 2])
      ) {
        flushBuffer();
        tokens.push("or");
        i += 1;
        continue;
      }
    }
    buffer += char;
  }

  flushBuffer();
  return tokens;
}

function parseFilterList(raw) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
    throw new Error(`Filter list must use [..]: ${raw}`);
  }
  return splitCommaList(trimmed.slice(1, -1))
    .map(parseValue)
    .filter((value) => value !== "");
}

function parseFilterCondition(text) {
  const trimmed = text.trim();
  const notInMatch = trimmed.match(/^(.+?)\s+not\s+in\s+(.+)$/i);
  if (notInMatch) {
    return {
      type: "in",
      negate: true,
      path: notInMatch[1].trim(),
      values: parseFilterList(notInMatch[2]),
    };
  }
  const inMatch = trimmed.match(/^(.+?)\s+in\s+(.+)$/i);
  if (inMatch) {
    return {
      type: "in",
      negate: false,
      path: inMatch[1].trim(),
      values: parseFilterList(inMatch[2]),
    };
  }
  const notMatches = trimmed.match(/^(.+?)\s+not\s+matches\s+(.+)$/i);
  if (notMatches) {
    const regex = compileRegex(notMatches[2].trim());
    if (!regex) {
      throw new Error("Filter matches requires a non-empty regex.");
    }
    return {
      type: "matches",
      negate: true,
      path: notMatches[1].trim(),
      regex,
    };
  }
  const matches = trimmed.match(/^(.+?)\s+matches\s+(.+)$/i);
  if (matches) {
    const regex = compileRegex(matches[2].trim());
    if (!regex) {
      throw new Error("Filter matches requires a non-empty regex.");
    }
    return {
      type: "matches",
      negate: false,
      path: matches[1].trim(),
      regex,
    };
  }
  const compare = trimmed.match(/^(.+?)\s*(==|=|!=|>=|<=|>|<)\s*(.+)$/);
  if (compare) {
    return {
      type: "compare",
      path: compare[1].trim(),
      op: compare[2],
      value: parseValue(compare[3]),
    };
  }
  throw new Error(`Invalid filter condition: ${text}`);
}

function compileFilterExpression(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const tokens = tokenizeFilterExpression(trimmed);
  let index = 0;

  function buildPredicate(condition) {
    return (item, context) => {
      const path = condition.path;
      const resolvedPath = applyTemplate(path, context, "filter");
      const left =
        context && Object.prototype.hasOwnProperty.call(context, resolvedPath)
          ? context[resolvedPath]
          : fieldValue(item, resolvedPath);

      if (condition.type === "in") {
        const matched = condition.values.some((value) => valuesEqual(left, value));
        return condition.negate ? !matched : matched;
      }
      if (condition.type === "matches") {
        const matched =
          left !== undefined &&
          left !== null &&
          condition.regex &&
          condition.regex.test(String(left));
        return condition.negate ? !matched : matched;
      }
      if (condition.type === "compare") {
        return compareValues(left, condition.value, condition.op);
      }
      return true;
    };
  }

  function parseExpression() {
    let left = parseTerm();
    while (tokens[index] === "or") {
      index += 1;
      const right = parseTerm();
      const prev = left;
      left = (item, context) => prev(item, context) || right(item, context);
    }
    return left;
  }

  function parseTerm() {
    let left = parseFactor();
    while (tokens[index] === "and") {
      index += 1;
      const right = parseFactor();
      const prev = left;
      left = (item, context) => prev(item, context) && right(item, context);
    }
    return left;
  }

  function parseFactor() {
    const token = tokens[index];
    if (token === "(") {
      index += 1;
      const expr = parseExpression();
      if (tokens[index] !== ")") {
        throw new Error("Unmatched '(' in filter.");
      }
      index += 1;
      return expr;
    }
    if (!token || token === "and" || token === "or" || token === ")") {
      throw new Error("Invalid filter expression near parentheses.");
    }
    index += 1;
    const condition = parseFilterCondition(token);
    return buildPredicate(condition);
  }

  const predicate = parseExpression();
  if (index < tokens.length) {
    throw new Error("Unexpected tokens at end of filter expression.");
  }
  return predicate;
}

function valuesEqual(left, right) {
  if (right === null || right === undefined) {
    return left === right;
  }
  if (typeof right === "number") {
    const leftNum = Number(left);
    return Number.isFinite(leftNum) && leftNum === right;
  }
  if (typeof right === "boolean") {
    if (typeof left === "boolean") {
      return left === right;
    }
    if (left === "true" || left === "false") {
      return (left === "true") === right;
    }
    return false;
  }
  return String(left) === String(right);
}

function compareValues(left, right, op) {
  if (op === "=" || op === "==") {
    return valuesEqual(left, right);
  }
  if (op === "!=") {
    return !valuesEqual(left, right);
  }
  const leftNum = Number(left);
  const rightNum = Number(right);
  if (!Number.isFinite(leftNum) || !Number.isFinite(rightNum)) {
    return false;
  }
  if (op === ">") {
    return leftNum > rightNum;
  }
  if (op === "<") {
    return leftNum < rightNum;
  }
  if (op === ">=") {
    return leftNum >= rightNum;
  }
  if (op === "<=") {
    return leftNum <= rightNum;
  }
  return false;
}
function parseTableQuery(text) {
  const config = {
    filepath_filter: "",
    rows: [],
    cols: [],
    values: [],
    grouping: [],
    grouping_agg: null,
    filter: "",
    agg: "avg",
    data_transform: "",
    data_format: "",
    remove_empty_rows: false,
    remove_empty_columns: false,
    table_separator: true,
    latex_separators: false,
    format: {
      bold: [],
      italic: [],
      underscore: [],
      scope: "column",
    },
  };

  const formatModes = ["max", "min", "max2nd", "min2nd"];
  const parseFormatModes = (rawValue) => {
    if (!rawValue) {
      return [];
    }
    const values = parseList(rawValue).map((value) => value.toLowerCase());
    const unique = Array.from(new Set(values));
    const invalid = unique.filter((value) => !formatModes.includes(value));
    if (invalid.length) {
      throw new Error(`Unsupported format mode(s): ${invalid.join(", ")}`);
    }
    return unique;
  };

  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.split("#")[0].trim();
    if (!trimmed) {
      return;
    }
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      return;
    }
    const key = trimmed.slice(0, eq).trim();
    const rawValue = trimmed.slice(eq + 1).trim();
    switch (key) {
      case "filepath_filter":
      case "path":
        config.filepath_filter = rawValue;
        break;
      case "rows":
        config.rows = rawValue ? parseList(rawValue) : [];
        break;
      case "cols":
        config.cols = rawValue ? parseList(rawValue) : [];
        break;
      case "values":
        config.values = rawValue ? parseList(rawValue) : [];
        break;
      case "grouping":
        config.grouping = rawValue ? parseList(rawValue) : [];
        break;
      case "grouping_agg":
        config.grouping_agg = rawValue ? rawValue.toLowerCase() : null;
        break;
      case "filter":
        config.filter = rawValue;
        break;
      case "agg":
        config.agg = rawValue.toLowerCase();
        break;
      case "data_transform":
        config.data_transform = rawValue;
        break;
      case "data_format":
        config.data_format = rawValue;
        break;
      case "remove_empty_rows":
        config.remove_empty_rows = parseBoolean(rawValue, "remove_empty_rows");
        break;
      case "remove_empty_columns":
        config.remove_empty_columns = parseBoolean(rawValue, "remove_empty_columns");
        break;
      case "table_separator":
        config.table_separator = parseBoolean(rawValue, "table_separator");
        break;
      case "latex_separators":
      case "latex_seperators":
        config.latex_separators = parseBoolean(rawValue, "latex_separators");
        break;
      case "format_bold":
      case "format.bold":
        config.format.bold = parseFormatModes(rawValue);
        break;
      case "format_italic":
      case "format.italic":
        config.format.italic = parseFormatModes(rawValue);
        break;
      case "format_underscore":
      case "format.underscore":
        config.format.underscore = parseFormatModes(rawValue);
        break;
      case "format_scope":
      case "format.scope":
        config.format.scope = rawValue ? rawValue.toLowerCase() : "column";
        break;
      default:
        throw new Error(`Unknown query key: ${key}`);
    }
  });

  if (!AGGREGATORS[config.agg]) {
    throw new Error(`Unsupported agg: ${config.agg}`);
  }

  if (config.grouping.length && !config.grouping_agg) {
    config.grouping_agg = config.agg;
  }

  if (config.grouping_agg && !AGGREGATORS[config.grouping_agg]) {
    throw new Error(`Unsupported grouping_agg: ${config.grouping_agg}`);
  }

  const rowDims = parseDimensionList(config.rows);
  const colDims = parseDimensionList(config.cols);
  const customDims = collectCustomDims(rowDims, colDims);
  const customKeys = new Set(customDims.map((dim) => dim.name));
  const dimTemplates = [...rowDims, ...colDims]
    .filter((dim) => dim.type === "field")
    .map((dim) => dim.key);

  if (customKeys.size) {
    validateTemplateUsage(dimTemplates, customKeys, "rows/cols");
    validateTemplateUsage(config.values, customKeys, "values");
    validateTemplateUsage(config.grouping, customKeys, "grouping");
    if (config.filter.trim()) {
      validateTemplateUsage([config.filter], customKeys, "filter");
    }
  } else {
    const allTemplates = [
      ...dimTemplates,
      ...config.values,
      ...config.grouping,
      ...(config.filter.trim() ? [config.filter] : []),
    ];
    validateTemplateUsage(allTemplates, customKeys, "query");
  }

  if (config.filepath_filter.trim()) {
    try {
      compileFilepathRegex(config.filepath_filter);
    } catch (error) {
      throw new Error(`Invalid filepath_filter regex: ${error.message}`);
    }
  }

  let filterFn = null;
  if (config.filter.trim()) {
    try {
      filterFn = compileFilterExpression(config.filter);
    } catch (error) {
      throw new Error(`Invalid filter: ${error.message}`);
    }
  }

  let transformFn = null;
  if (config.data_transform.trim()) {
    transformFn = compileDataTransform(config.data_transform);
  }

  let dataFormatFn = null;
  if (config.data_format.trim()) {
    dataFormatFn = compileDataFormat(config.data_format);
  }

  if (!["row", "column", "table"].includes(config.format.scope)) {
    throw new Error("format_scope must be row, column, or table.");
  }

  config.rowDims = rowDims;
  config.colDims = colDims;
  config.customDims = customDims;
  config.filterFn = filterFn;
  config.dataTransformFn = transformFn;
  config.dataFormatFn = dataFormatFn;

  return config;
}

function fieldValue(item, key) {
  if (!key) {
    return undefined;
  }
  const isPath = key.includes("/") || key.includes(".");
  if (isPath) {
    const value = getByPath(item, key);
    if (value !== undefined) {
      return value;
    }
    if (item && item.__root__ !== undefined) {
      return getByPath(item.__root__, key);
    }
    return value;
  }
  if (Object.prototype.hasOwnProperty.call(item, key)) {
    return item[key];
  }
  if (item && item.__root__ !== undefined) {
    return getByPath(item.__root__, key);
  }
  return undefined;
}

function ensureLabelIndex(indexMap, labels, labelArray) {
  const key = labelArray.join("||");
  if (!indexMap.has(key)) {
    indexMap.set(key, labels.length);
    labels.push(labelArray);
  }
  return indexMap.get(key);
}

function aggregateValues(values, agg) {
  if (agg === "count") {
    return values.length;
  }
  if (agg === "first" || agg === "last") {
    return AGGREGATORS[agg](values);
  }
  const numeric = values.filter((value) => Number.isFinite(value));
  return AGGREGATORS[agg](numeric);
}

function isEmptyCell(value) {
  return value === null || value === undefined;
}

function prunePivot(pivot, options) {
  const removeRows = options.remove_empty_rows;
  const removeCols = options.remove_empty_columns;
  if (!removeRows && !removeCols) {
    return pivot;
  }

  let rowIndices = pivot.rowLabels.map((_, idx) => idx);
  if (removeRows) {
    rowIndices = rowIndices.filter((rowIdx) =>
      pivot.matrix[rowIdx].some((value) => !isEmptyCell(value))
    );
  }

  const matrixAfterRows = rowIndices.map((rowIdx) => pivot.matrix[rowIdx]);
  let colIndices = pivot.colLabels.map((_, idx) => idx);
  if (removeCols) {
    colIndices = colIndices.filter((colIdx) =>
      matrixAfterRows.some((row) => !isEmptyCell(row[colIdx]))
    );
  }

  const nextMatrix = rowIndices.map((rowIdx) =>
    colIndices.map((colIdx) => pivot.matrix[rowIdx][colIdx])
  );
  const nextRowLabels = rowIndices.map((rowIdx) => pivot.rowLabels[rowIdx]);
  const nextColLabels = colIndices.map((colIdx) => pivot.colLabels[colIdx]);

  if (!nextRowLabels.length || !nextColLabels.length) {
    throw new Error("No data left after removing empty rows/columns.");
  }

  return {
    ...pivot,
    rowLabels: nextRowLabels,
    colLabels: nextColLabels,
    matrix: nextMatrix,
  };
}

function dimensionLabel(dim) {
  return dim.type === "custom" ? dim.name : dim.key;
}

function resolveDimensionValue(dim, item, context) {
  if (dim.type === "custom") {
    return context ? context[dim.name] : undefined;
  }
  const key = applyTemplate(dim.key, context, "dimension");
  return fieldValue(item, key);
}

function applyDataTransform(value, transformFn) {
  if (!transformFn) {
    return value;
  }
  if (value === null || value === undefined) {
    return value;
  }
  try {
    const result = transformFn(value);
    return Number.isNaN(result) ? null : result;
  } catch (error) {
    throw new Error(`data_transform failed: ${error.message}`);
  }
}

function buildPivotTable(list, config) {
  const rowDims = config.rowDims || parseDimensionList(config.rows || []);
  const colDims = config.colDims || parseDimensionList(config.cols || []);
  const rows = rowDims.map((dim) => dimensionLabel(dim));
  const cols = colDims.map((dim) => dimensionLabel(dim));
  const grouping = config.grouping || [];
  const groupingAgg = grouping.length ? config.grouping_agg || config.agg : null;
  const bucketAgg = grouping.length ? groupingAgg : config.agg;
  const customDims = config.customDims || collectCustomDims(rowDims, colDims);
  const contexts = buildCustomContexts(customDims);
  const filterFn = config.filterFn || null;
  const transformFn = config.dataTransformFn || null;
  const numericFields = collectNumericFields(list);
  const valueKeys = config.values.length
    ? config.values
    : numericFields.slice(0, 3);

  if (!valueKeys.length) {
    throw new Error("No numeric fields found. Set values=...");
  }

  const rowLabels = [];
  const colLabels = [];
  const rowIndex = new Map();
  const colIndex = new Map();
  const cellValues = new Map();

  list.forEach((item) => {
    if (!isPlainObject(item)) {
      return;
    }

    contexts.forEach((context) => {
      if (filterFn && !filterFn(item, context)) {
        return;
      }

      const rowLabel = rowDims.map((dim) =>
        labelFromValue(resolveDimensionValue(dim, item, context))
      );
      ensureLabelIndex(rowIndex, rowLabels, rowLabel);
      const rowKey = rowLabel.join("||");

      const colBase = colDims.map((dim) =>
        labelFromValue(resolveDimensionValue(dim, item, context))
      );
      const groupLabel = grouping.map((key) =>
        labelFromValue(fieldValue(item, applyTemplate(key, context, "grouping")))
      );
      const groupKey = grouping.length ? groupLabel.join("||") : "__all__";
      valueKeys.forEach((valueKey) => {
        const resolvedValueKey = applyTemplate(valueKey, context, "values");
        const colLabel = [...colBase];
        if (valueKeys.length > 1 || colBase.length === 0) {
          colLabel.push(valueKey);
        }
        ensureLabelIndex(colIndex, colLabels, colLabel);
        const colKey = colLabel.join("||");

        if (!cellValues.has(rowKey)) {
          cellValues.set(rowKey, new Map());
        }
        const rowMap = cellValues.get(rowKey);
        if (!rowMap.has(colKey)) {
          rowMap.set(colKey, new Map());
        }
        const colMap = rowMap.get(colKey);
        if (!colMap.has(groupKey)) {
          colMap.set(groupKey, []);
        }
        const bucket = colMap.get(groupKey);

        if (bucketAgg === "count") {
          bucket.push(1);
          return;
        }

        const raw = fieldValue(item, resolvedValueKey);
        if (raw === undefined) {
          return;
        }
        if (bucketAgg === "first" || bucketAgg === "last") {
          bucket.push(raw);
          return;
        }
        if (Number.isFinite(raw)) {
          bucket.push(raw);
        }
      });
    });
  });

  if (!rowLabels.length || !colLabels.length) {
    throw new Error("No rows matched the query.");
  }

  const matrix = rowLabels.map(() => Array(colLabels.length).fill(null));
  rowLabels.forEach((rowLabel, rowIdx) => {
    const rowKey = rowLabel.join("||");
    const rowMap = cellValues.get(rowKey);
    if (!rowMap) {
      return;
    }
    colLabels.forEach((colLabel, colIdx) => {
      const colKey = colLabel.join("||");
      const groupMap = rowMap.get(colKey);
      if (!groupMap) {
        return;
      }
      if (!grouping.length) {
        const bucket = groupMap.get("__all__") || [];
        matrix[rowIdx][colIdx] = applyDataTransform(
          aggregateValues(bucket, config.agg),
          transformFn
        );
        return;
      }
      const groupedValues = [];
      groupMap.forEach((bucket) => {
        const groupedValue = aggregateValues(bucket, groupingAgg);
        if (groupedValue !== null && groupedValue !== undefined) {
          groupedValues.push(groupedValue);
        }
      });
      matrix[rowIdx][colIdx] = applyDataTransform(
        aggregateValues(groupedValues, config.agg),
        transformFn
      );
    });
  });

  const pivot = {
    rowDims: rows,
    colDims: cols,
    valueKeys,
    rowLabels,
    colLabels,
    matrix,
  };

  return prunePivot(pivot, {
    remove_empty_rows: config.remove_empty_rows,
    remove_empty_columns: config.remove_empty_columns,
  });
}

function labelToText(labels) {
  if (!labels.length) {
    return "all";
  }
  return labels.join(" / ");
}

function columnGroups(labels, level) {
  const groups = [];
  let idx = 0;
  while (idx < labels.length) {
    const current = labels[idx];
    const prefix = current.slice(0, level).join("||");
    const label = current[level] || "";
    let span = 1;
    while (idx + span < labels.length) {
      const next = labels[idx + span];
      const nextPrefix = next.slice(0, level).join("||");
      if (nextPrefix !== prefix || next[level] !== label) {
        break;
      }
      span += 1;
    }
    groups.push({ label, span });
    idx += span;
  }
  return groups;
}

function rowSpans(labels, level) {
  const spans = Array(labels.length).fill(0);
  let idx = 0;
  while (idx < labels.length) {
    const current = labels[idx];
    const prefix = current.slice(0, level).join("||");
    const label = current[level] || "";
    let span = 1;
    while (idx + span < labels.length) {
      const next = labels[idx + span];
      const nextPrefix = next.slice(0, level).join("||");
      if (nextPrefix !== prefix || next[level] !== label) {
        break;
      }
      span += 1;
    }
    spans[idx] = span;
    idx += span;
  }
  return spans;
}

function pickRankedValue(values, mode) {
  const numeric = values.filter((value) => Number.isFinite(value));
  if (!numeric.length) {
    return null;
  }
  if (mode === "min") {
    return Math.min(...numeric);
  }
  if (mode === "max") {
    return Math.max(...numeric);
  }
  return mode === "max2nd" ? secondBest(numeric, "max") : secondBest(numeric, "min");
}

function computeFormatSets(matrix, format) {
  const boldSet = new Set();
  const italicSet = new Set();
  const underscoreSet = new Set();

  function markBest(set, mode, values, resolver) {
    const best = pickRankedValue(values, mode);
    if (best === null || best === undefined) {
      return;
    }
    resolver(best, set);
  }

  function applyScopeForMode(set, mode) {
    if (!mode) {
      return;
    }
    if (format.scope === "table") {
      const all = matrix.flat();
      markBest(set, mode, all, (best, target) => {
        matrix.forEach((row, rowIdx) => {
          row.forEach((value, colIdx) => {
            if (value === best) {
              target.add(`${rowIdx}|${colIdx}`);
            }
          });
        });
      });
      return;
    }
    if (format.scope === "row") {
      matrix.forEach((row, rowIdx) => {
        markBest(set, mode, row, (best, target) => {
          row.forEach((value, colIdx) => {
            if (value === best) {
              target.add(`${rowIdx}|${colIdx}`);
            }
          });
        });
      });
      return;
    }
    const colCount = matrix[0] ? matrix[0].length : 0;
    for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
      const values = matrix.map((row) => row[colIdx]);
      markBest(set, mode, values, (best, target) => {
        values.forEach((value, rowIdx) => {
          if (value === best) {
            target.add(`${rowIdx}|${colIdx}`);
          }
        });
      });
    }
  }

  function applyModes(set, modes) {
    if (!modes || !modes.length) {
      return;
    }
    modes.forEach((mode) => applyScopeForMode(set, mode));
  }

  applyModes(boldSet, format.bold);
  applyModes(italicSet, format.italic);
  applyModes(underscoreSet, format.underscore);

  return { boldSet, italicSet, underscoreSet };
}

function compileDataFormat(spec) {
  const trimmed = spec.trim();
  if (!trimmed) {
    return null;
  }
  const match = trimmed.match(/^([0 ])?(\d+)?(?:\.(\d+))?f$/);
  if (!match) {
    throw new Error("data_format must look like .2f or 06.2f.");
  }
  const padChar = match[1] === "0" ? "0" : " ";
  const width = match[2] ? Number(match[2]) : null;
  const precision = match[3] !== undefined ? Number(match[3]) : 0;
  return (value) => {
    if (!Number.isFinite(value)) {
      return formatNumber(value);
    }
    let text = value.toFixed(precision);
    if (width && text.length < width) {
      const padLen = width - text.length;
      if (padChar === "0" && text.startsWith("-")) {
        text = `-${padChar.repeat(padLen)}${text.slice(1)}`;
      } else {
        text = `${padChar.repeat(padLen)}${text}`;
      }
    }
    return text;
  };
}

function formatCellValue(value, dataFormatFn) {
  if (value === null || value === undefined) {
    return "--";
  }
  if (typeof value === "number") {
    return dataFormatFn ? dataFormatFn(value) : formatNumber(value);
  }
  return formatValue(value);
}

function renderPivotTable(pivot, format, dataFormatFn, tableSeparator) {
  const wrap = document.createElement("div");
  wrap.className = "overflow-x-auto";

  const table = document.createElement("table");
  table.className = "min-w-full text-sm";

  const thead = document.createElement("thead");
  const colLevels = pivot.colLabels[0] ? pivot.colLabels[0].length : 0;
  const rowLevels = pivot.rowDims.length;

  for (let level = 0; level < colLevels; level += 1) {
    const tr = document.createElement("tr");
    if (level === 0 && rowLevels) {
      pivot.rowDims.forEach((label, rowIdx) => {
        const th = document.createElement("th");
        const baseClass =
          "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
        const sepClass =
          tableSeparator && rowIdx === rowLevels - 1
            ? " border-r border-slate-200/70 dark:border-slate-700/60"
            : "";
        th.className = `${baseClass}${sepClass}`;
        th.textContent = label;
        th.rowSpan = colLevels;
        tr.appendChild(th);
      });
    }

    const groups = columnGroups(pivot.colLabels, level);
    groups.forEach((group, groupIdx) => {
      const th = document.createElement("th");
      const baseClass =
        "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
      const sepClass =
        tableSeparator && rowLevels && groupIdx === 0
          ? " border-l border-slate-200/70 dark:border-slate-700/60"
          : "";
      th.className = `${baseClass}${sepClass}`;
      th.textContent = group.label || "--";
      th.colSpan = group.span;
      tr.appendChild(th);
    });
    thead.appendChild(tr);
  }

  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const rowSpanMaps = pivot.rowDims.map((_, level) => rowSpans(pivot.rowLabels, level));
  const { boldSet, italicSet, underscoreSet } = computeFormatSets(pivot.matrix, format);

  pivot.rowLabels.forEach((rowLabel, rowIdx) => {
    const tr = document.createElement("tr");
    pivot.rowDims.forEach((_, level) => {
      const span = rowSpanMaps[level][rowIdx];
      if (!span) {
        return;
      }
      const th = document.createElement("th");
      const baseClass =
        "border-b border-slate-200/70 px-2 py-2 text-left text-sm font-semibold text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
      const sepClass =
        tableSeparator && level === rowLevels - 1
          ? " border-r border-slate-200/70 dark:border-slate-700/60"
          : "";
      th.className = `${baseClass}${sepClass}`;
      th.textContent = rowLabel[level] || "--";
      th.rowSpan = span;
      tr.appendChild(th);
    });

    pivot.colLabels.forEach((_, colIdx) => {
      const td = document.createElement("td");
      const baseClass =
        "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
      const sepClass =
        tableSeparator && rowLevels && colIdx === 0
          ? " border-l border-slate-200/70 dark:border-slate-700/60"
          : "";
      td.className = `${baseClass}${sepClass}`;
      const key = `${rowIdx}|${colIdx}`;
      const cellValue = formatCellValue(pivot.matrix[rowIdx][colIdx], dataFormatFn);
      const span = document.createElement("span");
      span.textContent = cellValue;
      if (boldSet.has(key)) {
        span.classList.add("font-semibold");
      }
      if (italicSet.has(key)) {
        span.classList.add("italic");
      }
      if (underscoreSet.has(key)) {
        span.classList.add(
          "underline",
          "decoration-sky-500",
          "dark:decoration-sky-300",
          "decoration-2",
          "underline-offset-4"
        );
      }
      td.appendChild(span);
      tr.appendChild(td);
    });

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderPivotPlot(pivot) {
  const wrap = document.createElement("div");
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-3 dark:border-slate-700/60 dark:bg-slate-900/70";

  const heading = document.createElement("p");
  heading.className =
    "text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400";
  heading.textContent = "Table plot";
  wrap.appendChild(heading);

  const xLabels = pivot.rowLabels.map(labelToText);
  const traces = pivot.colLabels
    .map((colLabel, colIdx) => {
      const yValues = pivot.matrix.map((row) => row[colIdx]);
      if (!yValues.some((value) => Number.isFinite(value))) {
        return null;
      }
      return {
        x: xLabels,
        y: yValues.map((value) => (Number.isFinite(value) ? value : null)),
        type: "scatter",
        mode: "lines+markers",
        name: labelToText(colLabel),
        line: { color: palette[colIdx % palette.length] },
        marker: { color: palette[colIdx % palette.length], size: 6 },
      };
    })
    .filter(Boolean);

  if (!traces.length) {
    const note = document.createElement("p");
    note.className = "text-xs text-slate-500 dark:text-slate-400";
    note.textContent = "No numeric values available for plotting.";
    wrap.appendChild(note);
    return wrap;
  }

  const { box, plot } = createPlotBox();
  wrap.appendChild(box);

  if (!ensurePlotly(wrap)) {
    return wrap;
  }

  renderPlotly(plot, traces, {
    xaxis: { title: "row", automargin: true },
    yaxis: { title: "value", automargin: true },
    showlegend: traces.length > 1,
  });
  attachPlotResizeObserver(plot, box);
  return wrap;
}

function escapeLatex(value) {
  const text = String(value);
  return text
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "\\&")
    .replace(/%/g, "\\%")
    .replace(/\$/g, "\\$")
    .replace(/#/g, "\\#")
    .replace(/_/g, "\\_")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

function formatLatexCell(value, bold, italic, underscore, dataFormatFn) {
  let text = escapeLatex(formatCellValue(value, dataFormatFn));
  if (italic) {
    text = `\\textit{${text}}`;
  }
  if (bold) {
    text = `\\textbf{${text}}`;
  }
  if (underscore) {
    text = `\\underline{${text}}`;
  }
  return text;
}

function buildLatexTable(pivot, format, dataFormatFn, latexSeparators) {
  const colLevels = pivot.colLabels[0] ? pivot.colLabels[0].length : 0;
  const rowLevels = pivot.rowDims.length;
  const separator = rowLevels ? "|" : "";
  const columnSpec =
    `${"l".repeat(rowLevels)}${separator}${"c".repeat(pivot.colLabels.length)}`;
  const { boldSet, italicSet, underscoreSet } = computeFormatSets(pivot.matrix, format);
  const lines = [];
  lines.push(`\\begin{tabular}{${columnSpec}}`);
  if (latexSeparators) {
    lines.push("\\toprule");
  } else {
    lines.push("\\hline");
  }

  for (let level = 0; level < colLevels; level += 1) {
    const parts = [];
    if (rowLevels) {
      if (level === 0) {
        pivot.rowDims.forEach((label) => {
          parts.push(`\\multirow{${colLevels}}{*}{${escapeLatex(label)}}`);
        });
      } else {
        pivot.rowDims.forEach(() => parts.push(""));
      }
    }
    const groups = columnGroups(pivot.colLabels, level);
    groups.forEach((group) => {
      const label = escapeLatex(group.label || "--");
      if (group.span > 1) {
        parts.push(`\\multicolumn{${group.span}}{c}{${label}}`);
      } else {
        parts.push(label);
      }
    });
    lines.push(`${parts.join(" & ")} \\\\`);
  }

  if (latexSeparators) {
    lines.push("\\midrule");
  } else {
    lines.push("\\hline");
  }

  const rowSpanMaps = pivot.rowDims.map((_, level) => rowSpans(pivot.rowLabels, level));
  pivot.rowLabels.forEach((rowLabel, rowIdx) => {
    const parts = [];
    pivot.rowDims.forEach((_, level) => {
      const span = rowSpanMaps[level][rowIdx];
      if (!span) {
        parts.push("");
        return;
      }
      const label = escapeLatex(rowLabel[level] || "--");
      parts.push(`\\multirow{${span}}{*}{${label}}`);
    });

    pivot.colLabels.forEach((_, colIdx) => {
      const key = `${rowIdx}|${colIdx}`;
      const cell = formatLatexCell(
        pivot.matrix[rowIdx][colIdx],
        boldSet.has(key),
        italicSet.has(key),
        underscoreSet.has(key),
        dataFormatFn
      );
      parts.push(cell);
    });
    lines.push(`${parts.join(" & ")} \\\\`);
  });

  if (latexSeparators) {
    lines.push("\\bottomrule");
  } else {
    lines.push("\\hline");
  }
  lines.push("\\end{tabular}");
  return lines.join("\n");
}

function collectFilePaths(node) {
  if (!node) {
    return [];
  }
  if (node.type === "file") {
    return [node.path];
  }
  if (!node.children) {
    return [];
  }
  return node.children.flatMap((child) => collectFilePaths(child));
}

function updateTableFileCount() {
  const countEl = document.getElementById("table-file-count");
  if (!countEl) {
    return;
  }
  const count = state.flatFiles.length;
  countEl.textContent = `${count}`;
}

async function loadTableConfigs() {
  const select = document.getElementById("table-configs");
  if (!select) {
    return;
  }
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a query";
  select.appendChild(placeholder);
  try {
    const payload = await fetchJSON("/api/table-configs");
    payload.configs.forEach((config) => {
      const option = document.createElement("option");
      option.value = config.name;
      option.textContent = config.name;
      select.appendChild(option);
    });
  } catch (error) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Failed to load queries";
    select.appendChild(option);
  }
}

function buildDatasetRows(list, meta) {
  return list.map((item, index) => {
    const row = isPlainObject(item) ? { ...item } : { value: item };
    row.__index__ = index;
    row.__file__ = meta.path;
    row.__file_name__ = meta.name;
    row.__root__ = meta.root;
    return row;
  });
}

function formatPathList(paths, limit = 4) {
  if (!paths.length) {
    return "";
  }
  if (paths.length <= limit) {
    return paths.join(", ");
  }
  return `${paths.slice(0, limit).join(", ")} +${paths.length - limit} more`;
}

async function buildDatasetAcrossFiles(filepathFilter) {
  if (!state.flatFiles.length) {
    throw new Error("No data files available.");
  }
  let matcher = null;
  if (filepathFilter && filepathFilter.trim()) {
    matcher = compileFilepathRegex(filepathFilter);
  }
  const targets = matcher
    ? state.flatFiles.filter((path) => matcher.test(path))
    : [...state.flatFiles];
  if (!targets.length) {
    throw new Error("No files matched filepath_filter.");
  }
  const loadErrors = await ensureFilesLoaded(targets);
  const failed = loadErrors.map((item) => item.path);
  const emptyLists = [];
  const rows = [];

  targets.forEach((filePath) => {
    const payload = state.fileCache.get(filePath);
    if (!payload) {
      return;
    }
    const data = payload.data;
    if (Array.isArray(data)) {
      if (!data.length) {
        emptyLists.push(filePath);
        return;
      }
      rows.push(
        ...buildDatasetRows(data, {
          path: filePath,
          name: filePath.split("/").pop(),
          root: payload.data,
        })
      );
      return;
    }
    rows.push(
      ...buildDatasetRows([data], {
        path: filePath,
        name: filePath.split("/").pop(),
        root: payload.data,
      })
    );
  });

  return {
    rows,
    matchedPaths: targets,
    warnings: {
      failed,
      emptyLists,
    },
  };
}

function renderDatasetWarnings(warnings) {
  const messages = [];
  if (warnings.failed.length) {
    messages.push(
      `Failed to load: ${formatPathList(warnings.failed)}`
    );
  }
  if (warnings.emptyLists.length) {
    messages.push(
      `Empty lists at file root: ${formatPathList(warnings.emptyLists)}`
    );
  }
  if (!messages.length) {
    return null;
  }
  const note = document.createElement("div");
  note.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs text-slate-600 space-y-1 dark:border-slate-700/60 dark:bg-slate-900/70 dark:text-slate-200";
  messages.forEach((message) => {
    const line = document.createElement("div");
    line.textContent = message;
    note.appendChild(line);
  });
  return note;
}

function collectFilteredFiles(rows, config) {
  const filterFn = config.filterFn || null;
  if (!filterFn) {
    const all = new Set();
    rows.forEach((row) => {
      if (row && row.__file__) {
        all.add(row.__file__);
      }
    });
    return all;
  }
  const contexts = buildCustomContexts(config.customDims || []);
  const filtered = new Set();
  rows.forEach((row) => {
    if (!isPlainObject(row)) {
      return;
    }
    const filePath = row.__file__;
    if (!filePath) {
      return;
    }
    for (const context of contexts) {
      if (filterFn(row, context)) {
        filtered.add(filePath);
        break;
      }
    }
  });
  return filtered;
}

function renderTableFileStats(allPaths, matchedPaths, filteredPaths) {
  const wrap = document.createElement("div");
  wrap.className =
    "rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs text-slate-600 space-y-2 dark:border-slate-700/60 dark:bg-slate-900/70 dark:text-slate-200";

  const summary = document.createElement("div");
  summary.textContent = `All files: ${allPaths.length}. Matched: ${matchedPaths.length}. After filter: ${filteredPaths.length}.`;
  wrap.appendChild(summary);

  const details = document.createElement("details");
  const summaryEl = document.createElement("summary");
  summaryEl.className = "cursor-pointer font-semibold text-slate-700 dark:text-slate-200";
  summaryEl.textContent = "Show file list";
  details.appendChild(summaryEl);

  const allHeading = document.createElement("div");
  allHeading.className = "mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200";
  allHeading.textContent = "All files";
  details.appendChild(allHeading);
  allPaths.forEach((path) => {
    const line = document.createElement("div");
    line.textContent = path;
    details.appendChild(line);
  });

  const matchedHeading = document.createElement("div");
  matchedHeading.className = "mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200";
  matchedHeading.textContent = "Matched filepath_filter";
  details.appendChild(matchedHeading);
  matchedPaths.forEach((path) => {
    const line = document.createElement("div");
    line.textContent = path;
    details.appendChild(line);
  });

  const filteredHeading = document.createElement("div");
  filteredHeading.className = "mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200";
  filteredHeading.textContent = "After filter";
  details.appendChild(filteredHeading);
  filteredPaths.forEach((path) => {
    const line = document.createElement("div");
    line.textContent = path;
    details.appendChild(line);
  });

  wrap.appendChild(details);
  return wrap;
}

async function handleTableRun() {
  const error = document.getElementById("table-error");
  const output = document.getElementById("table-output");
  const latexEl = document.getElementById("table-latex");
  if (error) {
    error.textContent = "";
  }
  if (output) {
    output.innerHTML = "";
  }
  if (latexEl) {
    latexEl.textContent = "";
  }
  const latexCopy = document.getElementById("latex-copy");
  if (latexCopy) {
    latexCopy.textContent = "Copy";
    latexCopy.disabled = true;
  }

  const queryInput = document.getElementById("table-query");
  if (!queryInput) {
    return;
  }
  const queryText = queryInput.value.trim();
  if (!queryText) {
    if (error) {
      error.textContent = "Enter a table query first.";
    }
    return;
  }

  let config;
  try {
    config = parseTableQuery(queryText);
  } catch (err) {
    if (error) {
      error.textContent = err.message;
    }
    return;
  }

  const spinner = document.getElementById("table-loading");
  await withLoading(spinner, async () => {
    const dataset = await buildDatasetAcrossFiles(config.filepath_filter);
    if (!dataset.rows.length) {
      throw new Error("No rows found for the query.");
    }
    const pivot = buildPivotTable(dataset.rows, config);
    if (output) {
      const matchedPaths = dataset.matchedPaths || [];
      const filteredSet = collectFilteredFiles(dataset.rows, config);
      const filteredPaths = matchedPaths.filter((path) => filteredSet.has(path));
      const allPaths = state.flatFiles || [];
      output.appendChild(renderTableFileStats(allPaths, matchedPaths, filteredPaths));
      const warnings = renderDatasetWarnings(dataset.warnings);
      if (warnings) {
        output.appendChild(warnings);
      }
      output.appendChild(
        renderPivotTable(
          pivot,
          config.format,
          config.dataFormatFn,
          config.table_separator
        )
      );
      output.appendChild(renderPivotPlot(pivot));
    }
    const latexText = buildLatexTable(
      pivot,
      config.format,
      config.dataFormatFn,
      config.latex_separators
    );
    if (latexEl) {
      latexEl.textContent = latexText;
    }
    if (latexCopy) {
      latexCopy.disabled = !latexText;
    }
  }).catch((err) => {
    if (error) {
      error.textContent = err.message;
    }
  });
}

function handleTableReset() {
  const queryInput = document.getElementById("table-query");
  if (queryInput) {
    queryInput.value = TABLE_DEFAULT_QUERY;
  }
  const output = document.getElementById("table-output");
  if (output) {
    output.innerHTML = "";
  }
  const latexEl = document.getElementById("table-latex");
  if (latexEl) {
    latexEl.textContent = "";
  }
  const error = document.getElementById("table-error");
  if (error) {
    error.textContent = "";
  }
}

async function handleTableSave() {
  const error = document.getElementById("table-error");
  const queryInput = document.getElementById("table-query");
  const nameInput = document.getElementById("table-config-name");
  if (!queryInput || !nameInput) {
    return;
  }
  if (error) {
    error.textContent = "";
  }
  const name = nameInput.value.trim();
  if (!name) {
    if (error) {
      error.textContent = "Query name is required.";
    }
    return;
  }
  const queryText = queryInput.value.trim();
  if (!queryText) {
    if (error) {
      error.textContent = "Query cannot be empty.";
    }
    return;
  }

  let config;
  try {
    config = parseTableQuery(queryText);
  } catch (err) {
    if (error) {
      error.textContent = err.message;
    }
    return;
  }

  try {
    await fetchJSON("/api/table-config", {
      method: "POST",
      body: JSON.stringify({
        name,
        query: queryText,
        config,
        sourcePath: null,
      }),
    });
    if (error) {
      error.textContent = "Query saved.";
    }
    await loadTableConfigs();
    const configSelect = document.getElementById("table-configs");
    if (configSelect) {
      configSelect.value = name;
    }
  } catch (err) {
    if (error) {
      error.textContent = err.message;
    }
  }
}

async function handleConfigSelection(event) {
  const name = event.target.value;
  if (!name) {
    return;
  }
  const error = document.getElementById("table-error");
  if (error) {
    error.textContent = "";
  }
  try {
    const payload = await fetchJSON(
      `/api/table-config?name=${encodeURIComponent(name)}`
    );
    const queryInput = document.getElementById("table-query");
    const nameInput = document.getElementById("table-config-name");
    if (queryInput && payload.query) {
      queryInput.value = payload.query;
    }
    if (nameInput) {
      nameInput.value = payload.name || name;
    }
  } catch (err) {
    if (error) {
      error.textContent = err.message;
    }
  }
}

function initTabs() {
  const buttons = Array.from(document.querySelectorAll(".tab-button"));
  const panels = {
    files: document.getElementById("tab-files"),
    tables: document.getElementById("tab-tables"),
  };
  const sidebar = document.getElementById("file-sidebar");
  const activeClasses = [
    "border-sky-500",
    "text-slate-900",
    "dark:border-sky-400",
    "dark:text-slate-100",
  ];
  const inactiveClasses = ["border-transparent", "text-slate-500", "dark:text-slate-400"];

  function setActive(tabName) {
    buttons.forEach((button) => {
      const isActive = button.dataset.tab === tabName;
      button.classList.remove(...activeClasses, ...inactiveClasses);
      button.classList.add(...(isActive ? activeClasses : inactiveClasses));
      button.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    Object.entries(panels).forEach(([name, panel]) => {
      if (!panel) {
        return;
      }
      panel.classList.toggle("hidden", name !== tabName);
    });
    if (sidebar) {
      sidebar.classList.toggle("hidden", tabName === "tables");
    }
  }

  buttons.forEach((button) => {
    button.addEventListener("click", () => setActive(button.dataset.tab));
  });

  setActive("files");
}

function initLayoutResizeObserver() {
  if (!window.ResizeObserver) {
    return;
  }
  const targets = [
    document.getElementById("file-panel-resizer"),
    document.getElementById("main-panel"),
  ].filter(Boolean);
  if (!targets.length) {
    return;
  }
  let pending = false;
  const observer = new ResizeObserver(() => {
    if (pending) {
      return;
    }
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      clampAllPlotBoxes();
      resizePlotlyIn(document);
      setTimeout(() => {
        clampAllPlotBoxes();
        resizePlotlyIn(document);
      }, 80);
    });
  });
  targets.forEach((target) => observer.observe(target));
}

async function refreshFileTree() {
  const button = document.getElementById("refresh-files");
  if (button) {
    button.disabled = true;
  }
  const spinner = document.getElementById("file-loading");
  const spinnerText = document.getElementById("file-loading-text");
  if (spinnerText) {
    spinnerText.textContent = "Loading files...";
  }
  try {
    await withLoading(spinner, async () => {
      const tree = await fetchJSON("/api/files");
      state.tree = tree;
      state.flatFiles = collectFilePaths(tree);
      updateTableFileCount();
      const treeEl = document.getElementById("file-tree");
      treeEl.innerHTML = "";
      treeEl.appendChild(buildTree(tree, true));

      const available = new Set(state.flatFiles);
      const nextSelected = state.selectedPaths.filter((path) => available.has(path));
      const nextActive = available.has(state.activePath)
        ? state.activePath
        : nextSelected[0] || null;
      await applySelection(nextSelected, nextActive, { force: true });

      const filterInput = document.getElementById("file-filter");
      if (filterInput && filterInput.value) {
        handleFilter({ target: filterInput });
      }
    });
  } catch (error) {
    document.getElementById("file-tree").textContent = error.message;
  } finally {
    if (button) {
      button.disabled = false;
    }
    if (spinnerText) {
      spinnerText.textContent = "Loading...";
    }
  }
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
  initThemeToggle();
  initTabs();
  await refreshFileTree();
  document.getElementById("file-filter").addEventListener("input", handleFilter);
  const refreshButton = document.getElementById("refresh-files");
  if (refreshButton) {
    refreshButton.addEventListener("click", refreshFileTree);
  }
  const tableRun = document.getElementById("table-run");
  if (tableRun) {
    tableRun.addEventListener("click", handleTableRun);
  }
  const tableReset = document.getElementById("table-reset");
  if (tableReset) {
    tableReset.addEventListener("click", handleTableReset);
  }
  const tableSave = document.getElementById("table-save");
  if (tableSave) {
    tableSave.addEventListener("click", handleTableSave);
  }
  const tableConfigs = document.getElementById("table-configs");
  if (tableConfigs) {
    tableConfigs.addEventListener("change", handleConfigSelection);
  }
  const tableQuery = document.getElementById("table-query");
  if (tableQuery && !tableQuery.value.trim()) {
    tableQuery.value = TABLE_DEFAULT_QUERY;
  }

  const latexCopy = document.getElementById("latex-copy");
  if (latexCopy) {
    latexCopy.addEventListener("click", async () => {
      const latexEl = document.getElementById("table-latex");
      const text = latexEl ? latexEl.textContent : "";
      if (!text) {
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        latexCopy.textContent = "Copied!";
        setTimeout(() => {
          latexCopy.textContent = "Copy";
        }, 1500);
      } catch (error) {
        latexCopy.textContent = "Copy failed";
        setTimeout(() => {
          latexCopy.textContent = "Copy";
        }, 1500);
      }
    });
  }

  loadTableConfigs();
  initLayoutResizeObserver();
}

init();
