"use strict";

const $ = (id) => document.getElementById(id);
const fields = [
  {key: "customer_id", label: "Customer ID", source: "cust_id", help: "A unique customer or account reference. Used to identify rows and exports."},
  {key: "region", label: "Region", source: "region", help: "Any market code works for filtering. R1, R2, and R3 also contribute to automatic risk."},
  {key: "tenure_months", label: "Tenure (months)", source: "tenure", help: "Whole months since signup. Used to compare newer and longer-tenured customers."},
  {key: "segment", label: "Plan or segment", source: "custcat", help: "Any plan name works for targeting. Benchmark codes C1–C4 also contribute to automatic risk."},
  {key: "internet_service", label: "Internet service", source: "internet", help: "Yes or no. Lets you compare or filter customers by internet service.", choices: ["Yes", "No"]},
  {key: "electronic_billing", label: "Electronic billing", source: "ebill", help: "Yes or no. Lets you filter by electronic billing enrollment.", choices: ["Yes", "No"]},
  {key: "churn", label: "Observed churn", source: "churn", help: "Yes if the customer left, no if they stayed. For historical analysis. Leave blank if unknown.", choices: ["Yes", "No"]}
];
const headers = fields.map((field) => field.key);
const scoreHeader = "benchmark_risk_score";
const filterSpecs = [
  {key: "region", label: "Region"},
  {key: "tenure_band", label: "Tenure band"},
  {key: "segment", label: "Plan or segment"},
  {key: "internet_service", label: "Internet service"},
  {key: "electronic_billing", label: "Electronic billing"}
];
const tenureBands = ["0–12 months", "13–24 months", "25–48 months", "49+ months"];
const pageSize = 25;
const records = new Map();
let visible = [];
let page = 0;
let editing = null;

function notice(id, message, error = false) {
  $(id).textContent = message;
  $(id).classList.toggle("error", error);
}

function addField(field) {
  const label = document.createElement("label");
  label.textContent = field.label;
  const input = document.createElement(field.choices ? "select" : "input");
  input.id = "entry-" + field.key;
  if (field.choices) {
    input.add(new Option("Unknown", ""));
    for (const choice of field.choices) input.add(new Option(choice, choice));
  } else {
    input.type = field.key === "tenure_months" ? "number" : "text";
    input.maxLength = 120;
    if (input.type === "number") {
      input.min = "0";
      input.step = "1";
    }
  }
  input.required = field.key === "customer_id";
  label.append(input);
  $("entry-fields").append(label);

  const guideItem = document.createElement("div");
  const title = document.createElement("dt");
  title.textContent = field.label;
  const code = document.createElement("code");
  code.textContent = field.key;
  title.append(code);
  const description = document.createElement("dd");
  description.textContent = field.help;
  guideItem.append(title, description);
  $("field-guide").append(guideItem);

  const heading = document.createElement("th");
  heading.scope = "col";
  heading.textContent = field.label;
  $("table-head").append(heading);
}

fields.forEach(addField);
const riskHeading = document.createElement("th");
riskHeading.scope = "col";
riskHeading.textContent = "Estimated risk";
$("table-head").append(riskHeading);
const operations = document.createElement("th");
operations.scope = "col";
operations.textContent = "Actions";
$("table-head").append(operations);

for (const {key, label: name} of filterSpecs) {
  const label = document.createElement("label");
  label.textContent = name;
  const select = document.createElement("select");
  select.id = "filter-" + key;
  select.addEventListener("change", () => { page = 0; renderRows(); });
  label.append(select);
  $("filter-fields").append(label);
}

function normalize(values) {
  const record = Object.fromEntries(fields.map(({key}) => [key, String(values[key] ?? "").trim()]));
  if (!record.customer_id) throw new Error("Enter a customer ID.");
  for (const field of fields) {
    const value = record[field.key];
    if (value.length > 120) throw new Error(field.label + " must be 120 characters or fewer.");
    if (value === "") continue;
    if (field.choices) {
      const flag = outcomeValue(value);
      if (flag === null) throw new Error(field.label + " must be yes or no.");
      record[field.key] = flag ? "Yes" : "No";
    }
  }
  if (record.tenure_months !== "") {
    const tenure = Number(record.tenure_months);
    if (!/^\d+$/.test(record.tenure_months) || !Number.isSafeInteger(tenure)) {
      throw new Error("Tenure must be a whole number of months, zero or above.");
    }
    record.tenure_months = String(tenure);
  }
  record.risk = benchmarkScore(record);
  return record;
}

function displayRisk({score}) {
  return score === null ? "—" : (score * 100).toFixed(1) + " / 100";
}

function previewRisk() {
  const inputs = Object.fromEntries(headers.map((key) => [key, $("entry-" + key).value]));
  const risk = benchmarkScore(inputs);
  $("risk-preview").textContent = displayRisk(risk);
  $("risk-inputs").textContent = risk.used
    ? risk.used + " of " + riskFields.length + " model inputs used · ranking score"
    : "Enter tenure, service status, or a recognized region or plan code to estimate risk.";
}

$("customer-form").addEventListener("input", previewRisk);
$("risk-sort").addEventListener("change", () => { page = 0; renderRows(); });

function filteredValue(record, key) {
  if (key !== "tenure_band") return record[key];
  if (record.tenure_months === "") return "";
  const tenure = Number(record.tenure_months);
  return tenure <= 12 ? tenureBands[0] : tenure <= 24 ? tenureBands[1] : tenure <= 48 ? tenureBands[2] : tenureBands[3];
}

function updateFilters() {
  for (const {key} of filterSpecs) {
    const input = $("filter-" + key);
    const previous = input.value;
    const names = new Set([...records.values()].map((record) => filteredValue(record, key)).filter(Boolean));
    const order = key === "tenure_band" ? tenureBands : [...names].sort((a, b) => a.localeCompare(b));
    input.replaceChildren(new Option("All", ""));
    for (const name of order) {
      if (names.has(name)) input.add(new Option(name, name));
    }
    input.value = names.has(previous) ? previous : "";
    input.disabled = names.size === 0;
  }
  renderRows();
}

function renderRows() {
  const filters = filterSpecs.map(({key}) => [key, $("filter-" + key).value]).filter(([, value]) => value);
  visible = [...records.values()].filter((record) => filters.every(([key, value]) => filteredValue(record, key) === value));
  if ($("risk-sort").value !== "entry") {
    visible.sort((left, right) => (right.risk.score ?? -1) - (left.risk.score ?? -1));
  }
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  page = Math.min(page, pageCount - 1);
  const pageRows = visible.slice(page * pageSize, (page + 1) * pageSize);
  $("record-count").textContent = visible.length.toLocaleString() + " shown of " + records.size.toLocaleString() + " total";
  $("dataset-table").hidden = visible.length === 0;
  $("pagination").hidden = pageCount <= 1;
  $("page-number").textContent = "Page " + (page + 1) + " of " + pageCount;
  $("previous-page").disabled = page === 0;
  $("next-page").disabled = page + 1 === pageCount;
  $("export-all").disabled = records.size === 0;
  $("clear-records").disabled = records.size === 0;
  $("export-filtered").disabled = visible.length === 0;
  $("send-to-planner").disabled = visible.length === 0;
  $("customer-rows").replaceChildren(...pageRows.map((record) => {
    const row = document.createElement("tr");
    for (const key of headers) {
      const value = record[key];
      const cell = row.insertCell();
      cell.textContent = value || "—";
      if (value) cell.title = value;
    }
    const risk = row.insertCell();
    risk.textContent = displayRisk(record.risk);
    risk.title = record.risk.used ? record.risk.used + " model inputs used" : "No usable predictor";
    const actions = row.insertCell();
    for (const [name, action] of [["Edit", editRecord], ["Remove", removeRecord]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      button.textContent = name;
      button.setAttribute("aria-label", name + " " + record.customer_id);
      button.addEventListener("click", () => action(record.customer_id));
      actions.append(button);
    }
    return row;
  }));
}

function resetEntry() {
  editing = null;
  $("customer-form").reset();
  $("entry-title").textContent = "Add a customer";
  $("save-customer").textContent = "Add customer";
  $("cancel-edit").hidden = true;
  previewRisk();
}

function editRecord(id) {
  editing = id;
  const record = records.get(id);
  for (const key of headers) $("entry-" + key).value = record[key];
  $("entry-title").textContent = "Edit customer";
  $("save-customer").textContent = "Save changes";
  $("cancel-edit").hidden = false;
  previewRisk();
  notice("entry-status", "Editing " + id + ".");
  $("entry-customer_id").focus();
}

function removeRecord(id) {
  if (!window.confirm("Remove customer " + id + " from this dataset?")) return;
  records.delete(id);
  if (editing === id) resetEntry();
  updateFilters();
  notice("table-status", "Removed " + id + ".");
}

$("customer-form").addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const record = normalize(Object.fromEntries(headers.map((key) => [key, $("entry-" + key).value])));
    if (record.customer_id !== editing && records.has(record.customer_id)) throw new Error("That customer ID already exists. Edit the existing row or use a different ID.");
    if (editing === null && records.size >= 50_000) throw new Error("The builder supports at most 50,000 customer rows.");
    const wasEditing = editing !== null;
    if (wasEditing && editing !== record.customer_id) records.delete(editing);
    records.set(record.customer_id, record);
    resetEntry();
    updateFilters();
    notice("entry-status", (wasEditing ? "Saved " : "Added ") + record.customer_id + ".");
    $("entry-customer_id").focus();
  } catch (error) {
    notice("entry-status", error.message, true);
  }
});
$("cancel-edit").addEventListener("click", () => { resetEntry(); notice("entry-status", "Edit canceled."); });
$("clear-records").addEventListener("click", () => {
  if (!window.confirm("Clear all records from this tab? Download a copy first if you want to keep them.")) return;
  records.clear();
  page = 0;
  resetEntry();
  updateFilters();
  notice("table-status", "Dataset cleared.");
});
$("previous-page").addEventListener("click", () => { page -= 1; renderRows(); });
$("next-page").addEventListener("click", () => { page += 1; renderRows(); });

function convertImport(payload, benchmark = false) {
  const names = payload.headers.map((name) => name.toLowerCase());
  const indexes = fields.map((field) => names.indexOf(benchmark ? field.source : field.key));
  if (indexes[0] < 0) throw new Error("The CSV needs a customer_id column. Download the template for the preset field names.");
  const seen = new Set();
  const staged = new Map();
  for (const row of payload.records) {
    if (benchmark) {
      const signature = JSON.stringify(row.values.filter((_, i) => i !== indexes[0]));
      if (seen.has(signature)) continue;
      seen.add(signature);
    }
    try {
      const data = Object.fromEntries(headers.map((key, i) => [key, row.values[indexes[i]] ?? ""]));
      const record = normalize(data);
      if (staged.has(record.customer_id) || records.has(record.customer_id)) {
        throw new Error("Customer ID " + record.customer_id + " already exists.");
      }
      staged.set(record.customer_id, record);
    } catch (error) {
      throw new Error("Line " + row.line + ": " + error.message);
    }
  }
  if (records.size + staged.size > 50_000) throw new Error("The builder supports at most 50,000 customer rows in total.");
  for (const [id, record] of staged) records.set(id, record);
  page = 0;
  updateFilters();
  return staged.size;
}

$("builder-import").addEventListener("change", async () => {
  const input = $("builder-import");
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  try {
    if (file.size > 10_000_000) throw new Error("Choose a CSV under 10 MB.");
    const contents = new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer());
    const count = convertImport(parseCsv(contents));
    notice("import-status", "Imported " + count.toLocaleString() + " customer records from " + file.name + ".");
  } catch (error) {
    notice("import-status", error instanceof TypeError ? "Save the file as UTF-8 CSV and try again." : error.message, true);
  } finally {
    input.value = "";
    input.disabled = false;
  }
});
$("benchmark").addEventListener("click", async () => {
  const button = $("benchmark");
  button.disabled = true;
  notice("import-status", "Loading the published benchmark…");
  try {
    const response = await fetch("CutomerChurnData.csv");
    if (!response.ok) throw new Error("The benchmark couldn’t load. Try again from the published site.");
    const count = convertImport(parseCsv(await response.text()), true);
    notice("import-status", "Added " + count.toLocaleString() + " distinct benchmark records and estimated their churn risk.");
  } catch (error) {
    notice("import-status", error instanceof TypeError
      ? "Open the published site to load the benchmark sample, or import a CSV with the preset headers."
      : error.message, true);
  } finally {
    button.disabled = false;
  }
});

function valuesFor(record) {
  return headers.map((key) => record[key]);
}

function exportDataset(filename, list) {
  const rows = list.map((record) => [...valuesFor(record), record.risk.score ?? ""]);
  downloadCsv(filename, [...headers, scoreHeader], rows);
}

$("template").addEventListener("click", () => downloadCsv("customer-dataset-template.csv", headers, []));
$("export-all").addEventListener("click", () => exportDataset("customer-dataset.csv", [...records.values()]));
$("export-filtered").addEventListener("click", () => exportDataset("customer-dataset-filtered.csv", visible));
$("send-to-planner").addEventListener("click", () => {
  try {
    const rows = [...records.values()].map(valuesFor);
    const selected = visible.map((record) => record.customer_id);
    sessionStorage.setItem("retention-builder-handoff", JSON.stringify({headers, rows, selected}));
    window.location.assign("workspace.html?source=builder");
  } catch {
    notice("table-status", "Download the filtered CSV and open it in the planner to continue.", true);
  }
});
function restoreDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem("retention-builder-handoff"));
    if (!draft) return;
    const draftRecords = draft.rows.map((row) => normalize(Object.fromEntries(headers.map((key, index) => [key, row[index]]))));
    for (const record of draftRecords) records.set(record.customer_id, record);
    sessionStorage.removeItem("retention-builder-handoff");
    notice("import-status", "Restored the dataset you opened in the planner.");
  } catch {
    notice("import-status", "Import your saved CSV to restore earlier work.");
  }
}
restoreDraft();
updateFilters();
previewRisk();
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  try {
    sessionStorage.removeItem("retention-builder-handoff");
  } catch {
    // The live page already has the dataset when restored from the back-forward cache.
  }
});
