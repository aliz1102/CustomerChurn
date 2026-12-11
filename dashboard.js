"use strict";

const { rawRows, cohorts } = window.churnCohorts;
const { comparison, metrics } = window.churnModels;
const element = (id) => document.getElementById(id);
const count = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
});
const percent = (share) => (share * 100).toFixed(1) + "%";
const region = element("region");
const dimension = element("dimension");
const features = element("features");

for (const code of Object.keys(cohorts).filter((key) => key !== "all").sort()) {
  region.add(new Option("Region " + code, code));
}

function renderCohort() {
  const cohort = cohorts[region.value];
  element("total").textContent = count.format(cohort.total);
  element("denominator").textContent = region.value === "all"
    ? "From " + count.format(rawRows) + " original rows"
    : "Deduplicated cohort";
  element("rate").textContent = percent(cohort.churned / cohort.total);
  element("churn-count").textContent = count.format(cohort.churned) + " customers churned";
  element("mean-tenure").textContent = cohort.meanTenure.toFixed(1);

  const segments = cohort.groups[dimension.value].slice();
  const byRate = (left, right) => right.churned / right.total - left.churned / left.total;
  const highest = segments.slice().sort(byRate)[0];
  if (dimension.value === "tenure") {
    segments.sort((left, right) => parseInt(left.label, 10) - parseInt(right.label, 10));
  } else {
    segments.sort(byRate);
  }
  element("segments").replaceChildren(...segments.map((segment) => {
    const share = percent(segment.churned / segment.total);
    const row = document.createElement("li");
    row.innerHTML = '<div class="bar-label"><b></b><span><strong></strong><small></small></span></div>' +
      '<div class="track" aria-hidden="true"><div class="fill"></div></div>';
    row.querySelector("b").textContent = segment.label;
    row.querySelector("strong").textContent = share;
    row.querySelector("small").textContent = " (" + segment.churned + "/" + segment.total + ")";
    row.querySelector(".fill").style.width = share;
    return row;
  }));
  element("takeaway").textContent = "Highest observed churn: " + highest.label +
    " (" + percent(highest.churned / highest.total) + ").";
}

const flagged = Math.round(metrics.flagged_share * metrics.unique_customers);
const flaggedChurners = Math.round(metrics.precision_at_threshold * flagged);
element("cutoff").textContent = metrics.threshold.toFixed(2);
element("cost").value = metrics.assumptions.offer_cost;
element("value").value = metrics.assumptions.churn_value;
element("save").value = metrics.assumptions.save_rate * 100;

function renderCampaign() {
  const saveRate = element("save").valueAsNumber;
  element("save-label").value = saveRate + "%";
  const cost = element("cost");
  const value = element("value");
  const net = element("net");
  const detail = element("campaign-detail");
  if (!cost.validity.valid || !value.validity.valid) {
    net.textContent = "—";
    detail.textContent = "Enter amounts from $0 to $1,000,000, with up to two decimals.";
    net.parentElement.classList.remove("negative");
    return;
  }
  const campaignCost = flagged * cost.valueAsNumber;
  const estimatedSaved = flaggedChurners * saveRate / 100;
  const netValue = estimatedSaved * value.valueAsNumber - campaignCost;
  net.textContent = dollars.format(netValue);
  detail.textContent = flagged + " offers · " + estimatedSaved.toFixed(1) +
    " expected saves · " + dollars.format(campaignCost) + " offer cost";
  net.parentElement.classList.toggle("negative", netValue < 0);
}

function renderModels() {
  const rows = comparison.filter((model) => model.feature_set === features.value);
  rows.sort((left, right) => right.average_precision - left.average_precision);
  element("model-rows").replaceChildren(...rows.map((model, index) => {
    const row = document.createElement("tr");
    if (index === 0) row.classList.add("best");
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = model.model;
    row.append(heading);
    for (const metric of ["average_precision", "roc_auc", "recall", "precision"]) {
      row.insertCell().textContent = Number(model[metric]).toFixed(3);
    }
    return row;
  }));
  element("model-note").textContent = "Sorted by average precision. Baseline average precision is about " +
    percent(metrics.churn_rate) + ", the observed churn rate.";
}

region.addEventListener("change", renderCohort);
dimension.addEventListener("change", renderCohort);
features.addEventListener("change", renderModels);
element("assumptions").addEventListener("input", renderCampaign);
element("assumptions").addEventListener("submit", (event) => event.preventDefault());
renderCohort();
renderCampaign();
renderModels();
