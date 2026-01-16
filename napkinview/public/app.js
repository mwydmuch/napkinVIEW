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

const TABLE_DEFAULT_QUERY = [
  "path=metrics",
  "rows=epoch",
  "cols=__file_name__",
  "values=train_loss,val_loss",
  "agg=mean",
  "format.bold=min",
  "format.italic=max",
  "format.scope=column",
].join("\n");

const AGGREGATORS = {
  mean: (values) => {
    if (!values.length) {
      return null;
    }
    const sum = values.reduce((acc, value) => acc + value, 0);
    return sum / values.length;
  },
  sum: (values) => (values.length ? values.reduce((acc, value) => acc + value, 0) : null),
  min: (values) => (values.length ? Math.min(...values) : null),
  max: (values) => (values.length ? Math.max(...values) : null),
  count: (values) => values.length,
  first: (values) => (values.length ? values[0] : null),
  last: (values) => (values.length ? values[values.length - 1] : null),
};

function parseList(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseTableQuery(text) {
  const config = {
    path: ".",
    rows: [],
    cols: [],
    values: [],
    agg: "mean",
    format: {
      bold: null,
      italic: null,
      scope: "column",
    },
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
      case "path":
        config.path = rawValue || ".";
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
      case "agg":
        config.agg = rawValue.toLowerCase();
        break;
      case "format.bold":
        config.format.bold = rawValue ? rawValue.toLowerCase() : null;
        break;
      case "format.italic":
        config.format.italic = rawValue ? rawValue.toLowerCase() : null;
        break;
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

  if (
    config.format.bold &&
    !["max", "min"].includes(config.format.bold)
  ) {
    throw new Error("format.bold must be max or min.");
  }

  if (
    config.format.italic &&
    !["max", "min"].includes(config.format.italic)
  ) {
    throw new Error("format.italic must be max or min.");
  }

  if (!["row", "column", "table"].includes(config.format.scope)) {
    throw new Error("format.scope must be row, column, or table.");
  }

  return config;
}

function fieldValue(item, key) {
  if (!key) {
    return undefined;
  }
  if (key.includes(".")) {
    return getByPath(item, key);
  }
  return item[key];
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

function buildPivotTable(list, config) {
  const rows = config.rows;
  const cols = config.cols;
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

    const rowLabel = rows.map((key) => labelFromValue(fieldValue(item, key)));
    ensureLabelIndex(rowIndex, rowLabels, rowLabel);
    const rowKey = rowLabel.join("||");

    const colBase = cols.map((key) => labelFromValue(fieldValue(item, key)));
    valueKeys.forEach((valueKey) => {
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
        rowMap.set(colKey, []);
      }
      const bucket = rowMap.get(colKey);

      if (config.agg === "count") {
        bucket.push(1);
        return;
      }

      const raw = fieldValue(item, valueKey);
      if (Number.isFinite(raw)) {
        bucket.push(raw);
      } else if (config.agg === "first" || config.agg === "last") {
        if (raw !== undefined) {
          bucket.push(raw);
        }
      }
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
      const bucket = rowMap.get(colKey) || [];
      matrix[rowIdx][colIdx] = aggregateValues(bucket, config.agg);
    });
  });

  return {
    rowDims: rows,
    colDims: cols,
    valueKeys,
    rowLabels,
    colLabels,
    matrix,
  };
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

function computeFormatSets(matrix, format) {
  const boldSet = new Set();
  const italicSet = new Set();

  function markBest(set, mode, values, resolver) {
    const numeric = values.filter((value) => Number.isFinite(value));
    if (!numeric.length) {
      return;
    }
    const best = mode === "min" ? Math.min(...numeric) : Math.max(...numeric);
    resolver(best, set);
  }

  function applyScope(set, mode) {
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

  applyScope(boldSet, format.bold);
  applyScope(italicSet, format.italic);

  return { boldSet, italicSet };
}

function formatCellValue(value) {
  if (value === null || value === undefined) {
    return "--";
  }
  if (typeof value === "number") {
    return formatNumber(value);
  }
  return formatValue(value);
}

function renderPivotTable(pivot, format) {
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
      pivot.rowDims.forEach((label) => {
        const th = document.createElement("th");
        th.className =
          "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
        th.textContent = label;
        th.rowSpan = colLevels;
        tr.appendChild(th);
      });
    }

    const groups = columnGroups(pivot.colLabels, level);
    groups.forEach((group) => {
      const th = document.createElement("th");
      th.className =
        "border-b border-slate-200/70 px-2 py-2 text-left text-xs uppercase tracking-[0.2em] text-slate-500 dark:border-slate-700/60 dark:text-slate-400";
      th.textContent = group.label || "--";
      th.colSpan = group.span;
      tr.appendChild(th);
    });
    thead.appendChild(tr);
  }

  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const rowSpanMaps = pivot.rowDims.map((_, level) => rowSpans(pivot.rowLabels, level));
  const { boldSet, italicSet } = computeFormatSets(pivot.matrix, format);

  pivot.rowLabels.forEach((rowLabel, rowIdx) => {
    const tr = document.createElement("tr");
    pivot.rowDims.forEach((_, level) => {
      const span = rowSpanMaps[level][rowIdx];
      if (!span) {
        return;
      }
      const th = document.createElement("th");
      th.className =
        "border-b border-slate-200/70 px-2 py-2 text-left text-sm font-semibold text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
      th.textContent = rowLabel[level] || "--";
      th.rowSpan = span;
      tr.appendChild(th);
    });

    pivot.colLabels.forEach((_, colIdx) => {
      const td = document.createElement("td");
      td.className =
        "border-b border-slate-200/70 px-2 py-2 text-sm text-slate-700 dark:border-slate-700/60 dark:text-slate-200";
      const key = `${rowIdx}|${colIdx}`;
      const cellValue = formatCellValue(pivot.matrix[rowIdx][colIdx]);
      const span = document.createElement("span");
      span.textContent = cellValue;
      if (boldSet.has(key)) {
        span.classList.add("font-semibold");
      }
      if (italicSet.has(key)) {
        span.classList.add("italic");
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

function formatLatexCell(value, bold, italic) {
  let text = escapeLatex(formatCellValue(value));
  if (italic) {
    text = `\\textit{${text}}`;
  }
  if (bold) {
    text = `\\textbf{${text}}`;
  }
  return text;
}

function buildLatexTable(pivot, format) {
  const colLevels = pivot.colLabels[0] ? pivot.colLabels[0].length : 0;
  const rowLevels = pivot.rowDims.length;
  const columnSpec =
    `${"l".repeat(rowLevels)}${"c".repeat(pivot.colLabels.length)}`;
  const { boldSet, italicSet } = computeFormatSets(pivot.matrix, format);
  const lines = [];
  lines.push(`\\begin{tabular}{${columnSpec}}`);
  lines.push("\\hline");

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

  lines.push("\\hline");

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
        italicSet.has(key)
      );
      parts.push(cell);
    });
    lines.push(`${parts.join(" & ")} \\\\`);
  });

  lines.push("\\hline");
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
  placeholder.textContent = "Select a config";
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
    option.textContent = "Failed to load configs";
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

async function buildDatasetAcrossFiles(path) {
  if (!state.flatFiles.length) {
    throw new Error("No data files available.");
  }
  const loadErrors = await ensureFilesLoaded(state.flatFiles);
  const failed = loadErrors.map((item) => item.path);
  const missingPath = [];
  const emptyLists = [];
  const rows = [];

  state.flatFiles.forEach((filePath) => {
    const payload = state.fileCache.get(filePath);
    if (!payload) {
      return;
    }
    const target = getByPath(payload.data, path);
    if (!Array.isArray(target)) {
      missingPath.push(filePath);
      return;
    }
    if (!target.length) {
      emptyLists.push(filePath);
      return;
    }
    rows.push(
      ...buildDatasetRows(target, {
        path: filePath,
        name: filePath.split("/").pop(),
        root: payload.data,
      })
    );
  });

  return {
    rows,
    warnings: {
      failed,
      missingPath,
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
  if (warnings.missingPath.length) {
    messages.push(
      `Missing list path: ${formatPathList(warnings.missingPath)}`
    );
  }
  if (warnings.emptyLists.length) {
    messages.push(
      `Empty lists: ${formatPathList(warnings.emptyLists)}`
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
    const dataset = await buildDatasetAcrossFiles(config.path);
    if (!dataset.rows.length) {
      throw new Error("No rows found for the query path.");
    }
    const pivot = buildPivotTable(dataset.rows, config);
    if (output) {
      const warnings = renderDatasetWarnings(dataset.warnings);
      if (warnings) {
        output.appendChild(warnings);
      }
      output.appendChild(renderPivotTable(pivot, config.format));
      output.appendChild(renderPivotPlot(pivot));
    }
    if (latexEl) {
      latexEl.textContent = buildLatexTable(pivot, config.format);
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
      error.textContent = "Config name is required.";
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
      error.textContent = "Config saved.";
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
  const originalLabel = button ? button.textContent : "";
  if (button) {
    button.textContent = "Refreshing...";
    button.disabled = true;
  }
  try {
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
  } catch (error) {
    document.getElementById("file-tree").textContent = error.message;
  } finally {
    if (button) {
      button.textContent = originalLabel || "Refresh";
      button.disabled = false;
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

  loadTableConfigs();
  initLayoutResizeObserver();
}

init();
