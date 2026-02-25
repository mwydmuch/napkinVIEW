(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.NapkinTableEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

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

  function splitPathSegments(path) {
    const trimmed = String(path || "").trim();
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
    const trimmed = String(value || "").trim().toLowerCase();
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
    const trimmed = String(raw || "").trim();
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
    const trimmed = String(pattern || "").trim();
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
    const trimmed = String(expression || "").trim();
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
    const trimmed = String(raw || "").trim();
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

  function compileFilterExpression(text) {
    const trimmed = String(text || "").trim();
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

    String(text || "").split(/\r?\n/).forEach((line) => {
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

  function collectNumericFields(list) {
    const counts = new Map();
    list.slice(0, 200).forEach((item) => {
      if (!isPlainObject(item)) {
        return;
      }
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

  function labelFromValue(value) {
    if (value === undefined || value === null) {
      return "(missing)";
    }
    return formatValue(value);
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
    const trimmed = String(spec || "").trim();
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

  function escapeHtml(value) {
    const text = String(value);
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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

  function buildHtmlTable(pivot, format, dataFormatFn) {
    const colLevels = pivot.colLabels[0] ? pivot.colLabels[0].length : 0;
    const rowLevels = pivot.rowDims.length;
    const { boldSet, italicSet, underscoreSet } = computeFormatSets(pivot.matrix, format);
    const lines = [];
    lines.push("<table>");

    if (colLevels > 0) {
      lines.push("<thead>");
      for (let level = 0; level < colLevels; level += 1) {
        lines.push("<tr>");
        if (level === 0 && rowLevels) {
          pivot.rowDims.forEach((label) => {
            lines.push(`<th rowspan="${colLevels}">${escapeHtml(label)}</th>`);
          });
        }
        const groups = columnGroups(pivot.colLabels, level);
        groups.forEach((group) => {
          const label = group.label || "--";
          lines.push(`<th colspan="${group.span}">${escapeHtml(label)}</th>`);
        });
        lines.push("</tr>");
      }
      lines.push("</thead>");
    }

    lines.push("<tbody>");
    const rowSpanMaps = pivot.rowDims.map((_, level) => rowSpans(pivot.rowLabels, level));
    pivot.rowLabels.forEach((rowLabel, rowIdx) => {
      lines.push("<tr>");

      pivot.rowDims.forEach((_, level) => {
        const span = rowSpanMaps[level][rowIdx];
        if (!span) {
          return;
        }
        const label = rowLabel[level] || "--";
        lines.push(`<th rowspan="${span}">${escapeHtml(label)}</th>`);
      });

      const colCount = pivot.matrix[rowIdx] ? pivot.matrix[rowIdx].length : pivot.colLabels.length;
      for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
        const key = `${rowIdx}|${colIdx}`;
        let cell = escapeHtml(formatCellValue(pivot.matrix[rowIdx][colIdx], dataFormatFn));
        if (italicSet.has(key)) {
          cell = `<em>${cell}</em>`;
        }
        if (boldSet.has(key)) {
          cell = `<strong>${cell}</strong>`;
        }
        if (underscoreSet.has(key)) {
          cell = `<u>${cell}</u>`;
        }
        lines.push(`<td>${cell}</td>`);
      }
      lines.push("</tr>");
    });
    lines.push("</tbody>");
    lines.push("</table>");

    return lines.join("\n");
  }

  function buildHtmlFromResult(result) {
    if (!isPlainObject(result) || !isPlainObject(result.pivot)) {
      throw new Error("Result with pivot is required.");
    }
    const config = isPlainObject(result.config) ? result.config : {};
    const format = isPlainObject(config.format)
      ? {
          bold: Array.isArray(config.format.bold) ? config.format.bold : [],
          italic: Array.isArray(config.format.italic) ? config.format.italic : [],
          underscore: Array.isArray(config.format.underscore) ? config.format.underscore : [],
          scope: config.format.scope || "column",
        }
      : { bold: [], italic: [], underscore: [], scope: "column" };
    const dataFormatFn = compileDataFormat(config.data_format || "");
    return buildHtmlTable(result.pivot, format, dataFormatFn);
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

  function normalizeLoadedItems(loadedItems) {
    if (!Array.isArray(loadedItems)) {
      throw new Error("loaded items must be an array.");
    }

    return loadedItems.map((entry, index) => {
      const fallbackPath = `item_${String(index + 1).padStart(4, "0")}.json`;
      if (isPlainObject(entry) && Object.prototype.hasOwnProperty.call(entry, "data")) {
        const path = typeof entry.path === "string" && entry.path.trim() ? entry.path.trim() : fallbackPath;
        const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : path.split("/").pop();
        return {
          path,
          name,
          data: entry.data,
        };
      }
      return {
        path: fallbackPath,
        name: fallbackPath.split("/").pop(),
        data: entry,
      };
    });
  }

  function buildDatasetFromLoaded(loadedItems, filepathFilter) {
    const items = normalizeLoadedItems(loadedItems);
    let matcher = null;
    if (filepathFilter && filepathFilter.trim()) {
      matcher = compileFilepathRegex(filepathFilter);
    }
    const targets = matcher
      ? items.filter((item) => matcher.test(item.path))
      : [...items];
    if (!targets.length) {
      throw new Error("No files matched filepath_filter.");
    }

    const matchedPaths = targets.map((item) => item.path);
    const warnings = {
      emptyLists: [],
    };
    const rows = [];

    targets.forEach((item) => {
      const data = item.data;
      if (Array.isArray(data)) {
        if (!data.length) {
          warnings.emptyLists.push(item.path);
          return;
        }
        rows.push(
          ...buildDatasetRows(data, {
            path: item.path,
            name: item.name,
            root: data,
          })
        );
        return;
      }
      rows.push(
        ...buildDatasetRows([data], {
          path: item.path,
          name: item.name,
          root: data,
        })
      );
    });

    return {
      rows,
      allPaths: items.map((item) => item.path),
      matchedPaths,
      warnings,
    };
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

  function serializeDims(dims) {
    return dims.map((dim) => {
      if (dim.type === "custom") {
        return { type: "custom", name: dim.name, values: [...dim.values] };
      }
      return { type: "field", key: dim.key };
    });
  }

  function stripConfigForJson(config) {
    return {
      filepath_filter: config.filepath_filter,
      rows: [...config.rows],
      cols: [...config.cols],
      values: [...config.values],
      grouping: [...config.grouping],
      grouping_agg: config.grouping_agg,
      filter: config.filter,
      agg: config.agg,
      data_transform: config.data_transform,
      data_format: config.data_format,
      remove_empty_rows: config.remove_empty_rows,
      remove_empty_columns: config.remove_empty_columns,
      table_separator: config.table_separator,
      latex_separators: config.latex_separators,
      format: {
        bold: [...config.format.bold],
        italic: [...config.format.italic],
        underscore: [...config.format.underscore],
        scope: config.format.scope,
      },
      rowDims: serializeDims(config.rowDims || []),
      colDims: serializeDims(config.colDims || []),
      customDims: serializeDims(config.customDims || []),
    };
  }

  function generateFromLoaded(loadedItems, queryText, options) {
    const query = String(queryText || "").trim();
    if (!query) {
      throw new Error("Query text is required.");
    }
    const config = parseTableQuery(query);
    const dataset = buildDatasetFromLoaded(loadedItems, config.filepath_filter);
    if (!dataset.rows.length) {
      throw new Error("No rows found for the query.");
    }

    const pivot = buildPivotTable(dataset.rows, config);
    const latex = buildLatexTable(
      pivot,
      config.format,
      config.dataFormatFn,
      config.latex_separators
    );
    const filteredSet = collectFilteredFiles(dataset.rows, config);
    const filteredPaths = dataset.matchedPaths.filter((path) => filteredSet.has(path));

    const result = {
      config: stripConfigForJson(config),
      pivot,
      latex,
      stats: {
        allPaths: dataset.allPaths,
        matchedPaths: dataset.matchedPaths,
        filteredPaths,
      },
      warnings: dataset.warnings,
    };
    if (options && options.includeHtml) {
      result.html = buildHtmlTable(pivot, config.format, config.dataFormatFn);
    }
    return result;
  }

  return {
    TABLE_DEFAULT_QUERY,
    columnGroups,
    rowSpans,
    computeFormatSets,
    parseTableQuery,
    buildPivotTable,
    buildLatexTable,
    buildHtmlTable,
    buildHtmlFromResult,
    buildDatasetFromLoaded,
    collectFilteredFiles,
    generateFromLoaded,
  };
});
