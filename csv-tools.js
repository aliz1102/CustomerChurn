function parseCsv(input) {
  const source = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const records = [];
  let cells = [];
  let value = "";
  let state = "start";
  let line = 1;
  let recordLine = 1;

  function finishCell() {
    cells.push(value.trim());
    value = "";
    state = "start";
  }

  function finishRecord() {
    finishCell();
    if (cells.length > 1 || cells[0] !== "") {
      records.push({values: cells, line: recordLine});
      if (records.length > 50_001) throw new Error("Use a CSV with at most 50,000 data rows.");
    }
    cells = [];
    recordLine = line + 1;
  }

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (state === "quoted") {
      if (char === '"' && source[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (char === '"') {
        state = "closed";
      } else {
        value += char;
      }
    } else if (char === ",") {
      finishCell();
    } else if (char === "\n") {
      finishRecord();
    } else if (char === '"' && state === "start") {
      state = "quoted";
    } else if (char === '"' || state === "closed") {
      throw new Error("Check the quotation marks on CSV line " + line + ".");
    } else {
      state = "plain";
      value += char;
    }
    if (char === "\n") line += 1;
  }

  if (state === "quoted") throw new Error("A quoted field is unfinished on CSV line " + recordLine + ".");
  finishRecord();
  if (records.length < 2) throw new Error("Include a header and at least one account row.");
  const headers = records.shift().values;
  if (headers.some((header) => header === "") ||
      new Set(headers.map((header) => header.toLowerCase())).size !== headers.length) {
    throw new Error("Give each column a unique, nonempty header.");
  }
  if (headers.length > 250) throw new Error("Use a CSV with at most 250 columns.");
  const inconsistent = records.find((record) => record.values.length !== headers.length);
  if (inconsistent) throw new Error("CSV line " + inconsistent.line + " has a different column count from the header.");
  return {headers, records};
}

function outcomeValue(value) {
  const flag = value?.toLowerCase();
  if (["yes", "y", "true", "1", "churned", "churn"].includes(flag)) return 1;
  if (["no", "n", "false", "0", "retained", "stayed"].includes(flag)) return 0;
  return null;
}

function scoreValue(value) {
  if (!value || !/^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(value)) return null;
  const score = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value);
  return score <= 1 ? score : null;
}

function csvCell(value) {
  let safe = String(value);
  if (/^\s*[=+@-]/.test(safe)) safe = "'" + safe;
  return '"' + safe.replace(/"/g, '""') + '"';
}


function downloadCsv(filename, headers, rows) {
  const lines = [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))];
  const blob = new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], {type: "text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

