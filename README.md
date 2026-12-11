# CustomerChurn

[Open the benchmark dashboard](https://aliz1102.github.io/CustomerChurn/) · [Use your data](https://aliz1102.github.io/CustomerChurn/workspace.html) · [Download the original benchmark CSV](CutomerChurnData.csv)

An interactive churn analysis and retention planning tool by Alice Nguyen.

## Plan a campaign with your own data

Open **Use your data** and upload a UTF-8, comma-separated CSV with headers and one row per account. The file stays in the current browser tab. Try the built-in example to explore the planner before uploading a file.

| Column role | How the planner uses it |
| --- | --- |
| Account ID | Identifies the accounts in the exported contact list. The CSV includes the original line number. |
| Observed churn | Calculates churn rates and can backtest a campaign. Use yes/no, true/false, churned/retained, or 1/0. |
| Risk score | Ranks accounts and applies a cutoff and contact limit. Use 0–1 or a percentage with a percent sign. |
| Segment | Breaks out churn and outreach counts, and lets you target one segment. |

Map whichever columns you have. Set cost per contact, customer retention value, and the assumed share of would-be churners the campaign could save. Estimate would-be churn using your own rate, complete historical outcomes for the selected accounts, or the sum of calibrated churn probabilities. Generic ranking scores can be used with an assumed churn rate. Export the selected contact list as CSV.

## Benchmark analysis

The bundled telecommunications benchmark has 1,000 original rows. Exact matching across all fields except customer ID leaves 500 distinct records, including 129 churn cases (25.8%). The benchmark dashboard uses the deduplicated counts. Observed churn was 56.5% for tenure of 1–12 months and 7.5% for tenure of 49–72 months.

The model comparison uses five repeats of stratified five-fold cross-validation. With the dashboard feature set, logistic regression led on average precision (0.605) and achieved a ROC AUC of 0.785. The benchmark simulator uses the 148 records flagged at 0.59 in one out-of-fold evaluation.

## Run and reproduce

Download the repository and open [index.html](index.html) in a browser. The site runs offline and needs no runtime installation. To regenerate the benchmark analysis, run the following from the repository directory.

~~~powershell
.\build-cohorts.ps1 -Csv '.\CutomerChurnData.csv'
python -m pip install -r requirements.txt
python train.py --data '.\CutomerChurnData.csv'
.\build-model-results.ps1
~~~

The benchmark has no temporal split or independent external validation. Cohort differences are descriptive. Campaign projections depend on the assumptions entered, including the share of customers the offer would save.

