import {readFileSync, writeFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const beside = (file) => new URL(file, import.meta.url);
const readLocal = (file) => readFileSync(beside(file), "utf8");
const {parseCsv, riskLevels, riskFields, outcomeValue, riskProbability} = runInNewContext(
  readLocal("csv-tools.js") + "\n" + readLocal("risk-score.js") +
  "\n({parseCsv, riskLevels, riskFields, outcomeValue, riskProbability});"
);
const input = process.argv[2] ?? beside("CutomerChurnData.csv");
const output = process.argv[3] ?? beside("risk-model.js");
const {headers, records} = parseCsv(readFileSync(input, "utf8"));
const trainingFields = {
  tenure_months: "tenure",
  region: "region",
  segment: "custcat",
  internet_service: "internet",
  electronic_billing: "ebill"
};
const index = (name) => headers.indexOf(name);
const data = [];
const dedup = new Set();
if (["cust_id", "churn", ...Object.values(trainingFields)].some((name) => index(name) < 0)) {
  throw new Error("Use the published benchmark CSV with its original column headers.");
}
for (const {values} of records) {
  const signature = JSON.stringify(values.filter((_, i) => i !== index("cust_id")));
  if (dedup.has(signature)) continue;
  dedup.add(signature);
  const outcome = outcomeValue(values[index("churn")]);
  const features = Object.fromEntries(Object.entries(trainingFields).map(([key, name]) => [key, values[index(name)]]));
  const x = riskLevels(features);
  if (outcome === null || x.includes(null)) throw new Error("The benchmark contains a missing or unrecognized training value.");
  data.push({x, outcome});
}

function fit(rows) {
  const categories = riskFields.map(({levels}) => levels);
  const means = categories.flatMap((levels, i) => levels.map((level) =>
    rows.filter((row) => row.x[i] === level).length / rows.length));
  const matrix = rows.map((row) => categories.flatMap((levels, i) =>
    levels.map((level) => Number(row.x[i] === level))).map((value, i) => value - means[i]));
  const weights = means.map(() => 0);
  const prevalence = rows.filter((row) => row.outcome === 1).length / rows.length;
  if (!(prevalence > 0 && prevalence < 1)) throw new Error("Training needs both churn outcomes.");
  let intercept = Math.log(prevalence / (1 - prevalence));

  // Minimize mean log loss with L2 regularization on the centered feature weights.
  const penalty = 0.02;
  for (let step = 0; step < 1_500; step += 1) {
    let biasError = 0;
    const gradient = weights.map((weight) => penalty * weight);
    for (const [i, vector] of matrix.entries()) {
      const logit = vector.reduce((sum, x, j) => sum + x * weights[j], intercept);
      const error = riskProbability(logit) - rows[i].outcome;
      biasError += error / rows.length;
      for (const [j, x] of vector.entries()) gradient[j] += error * x / rows.length;
    }
    intercept -= 0.5 * biasError;
    for (const [j, value] of gradient.entries()) weights[j] -= 0.5 * value;
  }
  let offset = 0;
  const groups = categories.map((levels) => {
    const end = offset + levels.length;
    const group = {means: means.slice(offset, end), weights: weights.slice(offset, end)};
    offset = end;
    return group;
  });
  return {intercept, groups};
}

function rankValidation() {
  const folds = Array.from({length: 5}, () => []);
  for (const outcome of [0, 1]) {
    const matching = data.filter((row) => row.outcome === outcome);
    if (matching.length < folds.length) throw new Error("Five-fold validation requires at least five records of each outcome.");
    let seed = 42 + outcome;
    for (let i = matching.length - 1; i > 0; i -= 1) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = Math.floor(seed / 2 ** 32 * (i + 1));
      [matching[i], matching[j]] = [matching[j], matching[i]];
    }
    matching.forEach((row, i) => folds[i % folds.length].push(row));
  }
  const predictions = folds.flatMap((fold, heldOut) => {
    const model = fit(folds.filter((_, i) => i !== heldOut).flat());
    return fold.map((row) => {
      let logit = model.intercept;
      for (const [i, level] of row.x.entries()) {
        const {means, weights} = model.groups[i];
        for (const [j, category] of riskFields[i].levels.entries()) {
          logit += weights[j] * (Number(level === category) - means[j]);
        }
      }
      return {score: riskProbability(logit), outcome: row.outcome};
    });
  });
  const positives = predictions.filter((row) => row.outcome === 1);
  const negatives = predictions.filter((row) => row.outcome === 0);
  let correct = 0;
  for (const positive of positives) {
    for (const negative of negatives) {
      correct += positive.score > negative.score ? 1 : positive.score === negative.score ? 0.5 : 0;
    }
  }
  return correct / (positives.length * negatives.length);
}

const model = fit(data);
model.validation = {rows: data.length, churned: data.filter((row) => row.outcome === 1).length, folds: 5, rocAuc: rankValidation()};
writeFileSync(output, '"use strict";\n\nconst benchmarkRiskModel = ' + JSON.stringify(model, null, 2) + ';\n');
console.log(model.validation);

