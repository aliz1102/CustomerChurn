"use strict";

const el = (id) => document.getElementById(id);
const int = new Intl.NumberFormat("en-US");
const usd = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD"});
const rate = (ratio) => (ratio * 100).toFixed(1) + "%";
const text = (id, value) => { el(id).textContent = value; };
const example = [
  "account_id,segment,churn,risk_score",
  "AC-001,Monthly,yes,0.82",
  "AC-002,Annual,no,0.62",
  "AC-003,Monthly,yes,0.76",
  "AC-004,Annual,no,0.18",
  "AC-005,Monthly,no,0.39",
  "AC-006,Monthly,yes,0.24",
  "AC-007,Annual,no,0.11",
  "AC-008,Monthly,no,0.54"
].join("\n");

const aliases = {
  account: ["accountid", "customerid", "custid", "account", "id"],
  outcome: ["churn", "churned", "churnoutcome", "observedchurn", "actualchurn"],
  risk: ["riskscore", "churnscore", "churnprobability", "probability", "score"],
  segment: ["segment", "region", "contract", "plan", "custcat"]
};
let dataset = null;
let contacts = [];
let loadNumber = 0;
let targetMapping = null;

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
  if (!value || !/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value)) return null;
  const score = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value);
  return score <= 1 ? score : null;
}

function setDataset(payload, name, isExample = false) {
  dataset = payload;
  for (const [id, names] of Object.entries(aliases)) {
    const field = el(id);
    field.replaceChildren(new Option("None", ""));
    payload.headers.forEach((header, index) => field.add(new Option(header, String(index))));
    const match = payload.headers.findIndex((header) => names.includes(header.toLowerCase().replace(/[^a-z0-9]/g, "")));
    field.value = match < 0 ? "" : String(match);
  }
  targetMapping = null;
  el("basis").value = isExample ? "observed" : "manual";
  el("assumed").value = "";
  el("limit").value = "";
  el("cutoff").value = "50";
  el("analysis").hidden = false;
  el("clear").hidden = false;
  el("status").classList.remove("error");
  text("status", name + " · " + int.format(payload.records.length) + " rows loaded");
  render();
}

function clearData() {
  loadNumber += 1;
  dataset = null;
  contacts = [];
  el("upload").value = "";
  el("analysis").hidden = true;
  el("clear").hidden = true;
  el("status").classList.remove("error");
  text("status", "");
}

el("upload").addEventListener("change", async () => {
  const file = el("upload").files[0];
  if (!file) return;
  const request = ++loadNumber;
  try {
    if (file.size > 10_000_000) throw new Error("Choose a CSV under 10 MB.");
    const bytes = await file.arrayBuffer();
    if (request !== loadNumber) return;
    const content = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    setDataset(parseCsv(content), file.name);
  } catch (error) {
    if (request !== loadNumber) return;
    el("upload").value = "";
    el("status").classList.add("error");
    const message = error instanceof TypeError ? "Save the file as UTF-8 CSV and try again." : error.message;
    text("status", message + (dataset ? " The previous dataset is still loaded." : ""));
  }
});

el("try-example").addEventListener("click", () => {
  loadNumber += 1;
  el("upload").value = "";
  setDataset(parseCsv(example), "Illustrative customer sample", true);
});
el("clear").addEventListener("click", clearData);
for (const field of Object.keys(aliases)) el(field).addEventListener("change", render);
el("campaign-form").addEventListener("input", render);
el("campaign-form").addEventListener("submit", (event) => event.preventDefault());

function numberInput(id) {
  const input = el(id);
  return input.validity.valid && input.value !== "" ? input.valueAsNumber : null;
}

function summarize(rows) {
  let known = 0;
  let churned = 0;
  for (const row of rows) {
    if (row.outcome === null) continue;
    known += 1;
    churned += row.outcome;
  }
  return {known, churned};
}

function renderProjection(selection, basis, selectionError) {
  const projection = el("projection");
  el("manual-field").hidden = basis !== "manual";
  let problem = selectionError;
  const cost = numberInput("offer-cost");
  const value = numberInput("customer-value");
  const saveRate = numberInput("save-rate");
  const assumption = numberInput("assumed");
  let expectedChurners = 0;
  let note = "No contacts selected.";

  if (!problem && [cost, value, saveRate].includes(null)) {
    problem = "Enter valid contact cost, retention value, and save rate.";
  }
  if (!problem && selection.length) {
    if (basis === "observed") {
      const observed = summarize(selection);
      if (observed.known < selection.length) problem = "Backtesting requires an observed outcome for every selected account.";
      expectedChurners = observed.churned;
      note = "Historical backtest using observed outcomes.";
    } else if (basis === "probability") {
      if (selection.some((row) => row.score === null)) problem = "Map a calibrated probability column to Risk score.";
      expectedChurners = selection.reduce((sum, row) => sum + (row.score ?? 0), 0);
      note = "Projection assumes the supplied scores are calibrated probabilities.";
    } else {
      if (assumption === null) problem = "Enter an assumed churn rate for the selected accounts.";
      expectedChurners = selection.length * assumption / 100;
      note = "Projection uses the churn rate you entered.";
    }
  }
  el("breakdown").hidden = Boolean(problem);
  if (problem) {
    projection.parentElement.classList.remove("negative");
    text("projection", "—");
    text("projection-note", problem);
    return;
  }
  const saved = expectedChurners * saveRate / 100;
  const gross = saved * value;
  const spend = selection.length * cost;
  const net = gross - spend;
  projection.parentElement.classList.toggle("negative", net < 0);
  text("projection", usd.format(net));
  text("projection-note", note);
  text("churners", expectedChurners.toFixed(1));
  text("saved", saved.toFixed(1));
  text("gross", usd.format(gross));
  text("spend", usd.format(spend));
}

function renderGroups(rows, selection, mapped) {
  el("groups-table").hidden = !mapped;
  if (!mapped) {
    text("groups-note", "Choose a segment column for a breakdown.");
    return;
  }
  const selectedSet = new Set(selection);
  const buckets = new Map();
  for (const row of rows) {
    if (!buckets.has(row.segment)) buckets.set(row.segment, {total: 0, known: 0, churned: 0, selected: 0});
    const group = buckets.get(row.segment);
    group.total += 1;
    if (row.outcome !== null) {
      group.known += 1;
      group.churned += row.outcome;
    }
    if (selectedSet.has(row)) group.selected += 1;
  }
  const sorted = [...buckets.entries()].sort((a, b) => b[1].total - a[1].total || String(a[0]).localeCompare(String(b[0])));
  text("groups-note", sorted.length > 30
    ? "Showing the 30 largest segments by account count. Churn rates use known outcomes."
    : "Churn rates use known outcomes. Outreach counts reflect the current selection.");
  const groupRows = sorted.slice(0, 30).map(([name, group]) => {
    const row = document.createElement("tr");
    const label = document.createElement("th");
    label.scope = "row";
    label.textContent = name === null ? "(Missing)" : name;
    row.append(label);
    for (const entry of [int.format(group.total), int.format(group.known),
      group.known ? rate(group.churned / group.known) : "—", int.format(group.selected)]) {
      row.insertCell().textContent = entry;
    }
    return row;
  });
  el("group-rows").replaceChildren(...groupRows);
}

function updateTarget(column, rows) {
  const target = el("target-segment");
  if (column === targetMapping) return;
  targetMapping = column;
  target.replaceChildren(new Option("All segments", ""));
  const names = [...new Set(rows.map((row) => row.segment))].filter((name) => name !== null);
  names.sort((a, b) => a.localeCompare(b));
  for (const name of names) target.add(new Option(name, name));
  target.disabled = column === "" || names.length === 0;
}

function render() {
  if (!dataset) return;
  const columns = Object.fromEntries(Object.keys(aliases).map((id) => [id, el(id).value]));
  const mapped = Object.values(columns).filter((value) => value !== "");
  const duplicateMapping = new Set(mapped).size !== mapped.length;
  el("mapping-error").classList.toggle("error", duplicateMapping);
  text("mapping-error", duplicateMapping ? "Choose a different column for each role you map." : "");
  el("results").hidden = duplicateMapping;
  if (duplicateMapping) {
    contacts = [];
    return;
  }

  const rows = dataset.records.map(({values, line}) => ({
    line, id: values[columns.account] || "",
    outcome: outcomeValue(values[columns.outcome]),
    score: scoreValue(values[columns.risk]),
    segment: values[columns.segment] || null
  }));
  updateTarget(columns.segment, rows);
  const target = el("target-segment").value;
  const pool = target === "" ? rows : rows.filter((row) => row.segment === target);
  const scoredRows = rows.filter((row) => row.score !== null);
  const known = summarize(rows);
  const hasRisk = columns.risk !== "";
  el("cutoff").disabled = !hasRisk;
  el("limit").disabled = !hasRisk;
  const cutoff = numberInput("cutoff");
  const limit = numberInput("limit");
  const invalidSelection = hasRisk && (cutoff === null || !el("limit").validity.valid);
  let selectionError = invalidSelection ? "Enter a cutoff from 0% to 100% and a nonnegative whole contact limit." : "";
  const eligible = hasRisk ? pool.filter((row) => row.score !== null && row.score >= cutoff / 100) : pool;
  if (hasRisk) eligible.sort((a, b) => b.score - a.score || a.line - b.line);
  contacts = invalidSelection ? [] : hasRisk && limit !== null ? eligible.slice(0, limit) : eligible;

  const contactIds = contacts.map((row) => row.id).filter(Boolean);
  if (new Set(contactIds).size !== contactIds.length) {
    selectionError = "Selected rows have duplicate account IDs. Keep one row per account before running the campaign.";
    contacts = [];
  }

  text("row-count", int.format(rows.length));
  text("scored", hasRisk ? int.format(scoredRows.length) + " with valid scores" : "No risk score mapped");
  text("observed", known.known ? rate(known.churned / known.known) : "—");
  text("observed-detail", columns.outcome !== "" ? known.churned + " churned · " + known.known + " known outcomes" : "No churn outcome mapped");
  text("selected", selectionError ? "—" : int.format(contacts.length));
  text("selected-detail", selectionError ? "Check the campaign settings" : rate(contacts.length / rows.length) + " of uploaded accounts");
  text("selection-note", hasRisk
    ? int.format(rows.length - scoredRows.length) + " rows excluded for missing or invalid scores. Ties follow file order."
    : "With no risk score mapped, the scenario includes every account in the chosen segment scope.");
  renderProjection(contacts, el("basis").value, selectionError);
  renderGroups(rows, contacts, columns.segment !== "");
  el("download").disabled = contacts.length === 0;
}

function csvCell(value) {
  let safe = String(value);
  if (/^\s*[=+@-]/.test(safe)) safe = "'" + safe;
  return '"' + safe.replace(/"/g, '""') + '"';
}

el("download").addEventListener("click", () => {
  if (!contacts.length) return;
  const lines = contacts.map((row) => [row.line, row.id, row.score ?? "", row.segment ?? ""].map(csvCell).join(","));
  const blob = new Blob(["\uFEFF", "source_line,account_id,risk_score,segment\r\n", lines.join("\r\n"), "\r\n"],
    {type: "text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "retention-contacts.csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
