"use strict";

const riskFields = [
  {key: "tenure_months", aliases: ["tenuremonths", "tenure"], levels: ["0–12", "13–24", "25–48", "49+"]},
  {key: "region", aliases: ["region", "regioncode"], levels: ["R1", "R2", "R3"]},
  {key: "segment", aliases: ["segment", "custcat", "customercategory", "plan"], levels: ["C1", "C2", "C3", "C4"]},
  {key: "internet_service", aliases: ["internetservice", "internet"], levels: ["No", "Yes"]},
  {key: "electronic_billing", aliases: ["electronicbilling", "ebill", "paperlessbilling"], levels: ["No", "Yes"]}
];

function riskLevels(record) {
  return riskFields.map(({key, levels}) => {
    const raw = String(record[key] ?? "").trim();
    if (!raw) return null;
    if (key === "tenure_months") {
      if (!/^\d+(?:\.0+)?$/.test(raw) || !Number.isSafeInteger(Number(raw))) return null;
      const months = Number(raw);
      return months <= 12 ? levels[0] : months <= 24 ? levels[1] : months <= 48 ? levels[2] : levels[3];
    }
    if (key === "internet_service" || key === "electronic_billing") {
      const item = outcomeValue(raw);
      return item === null ? null : levels[item];
    }
    const label = raw.toUpperCase();
    return levels.includes(label) ? label : null;
  });
}

function riskProbability(logit) {
  return 1 / (1 + Math.exp(-logit));
}

function benchmarkScore(record, model = benchmarkRiskModel) {
  const levels = riskLevels(record);
  let logit = model.intercept;
  let used = 0;
  for (const [index, level] of levels.entries()) {
    if (level === null) continue;
    const {levels: categories} = riskFields[index];
    const {means, weights} = model.groups[index];
    used += 1;
    for (const [position, category] of categories.entries()) {
      logit += weights[position] * (Number(level === category) - means[position]);
    }
  }
  return {score: used ? riskProbability(logit) : null, used};
}

function riskColumns(headers) {
  const simplified = headers.map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return riskFields.map(({key, aliases}) => {
    const indexes = aliases.map((name) => simplified.indexOf(name)).filter((index) => index >= 0);
    return {key, indexes};
  });
}

function scoreFromRow(values, columns) {
  const record = Object.fromEntries(columns.map(({key, indexes}) =>
    [key, indexes.map((index) => values[index]).find((value) => value !== "") ?? ""]));
  return benchmarkScore(record).score;
}
