# CustomerChurn

[Open the benchmark dashboard](https://aliz1102.github.io/CustomerChurn/) · [Dataset builder](https://aliz1102.github.io/CustomerChurn/builder.html) · [Retention planner](https://aliz1102.github.io/CustomerChurn/workspace.html) · [Download the original benchmark CSV](CutomerChurnData.csv)

An interactive churn analysis and retention planning tool by Alice Nguyen.

## Build a customer dataset

Open **Dataset builder** to enter, edit, or remove customer records, download a CSV template, or load the 500 distinct benchmark records into the preset fields. The original benchmark CSV is also available separately.

| Preset CSV header | Purpose |
| --- | --- |
| customer_id | Required unique account identifier. |
| region | Market or territory filter. |
| tenure_months | Whole months since signup, used in tenure filters. |
| segment | Plan, tier, or other customer grouping. |
| internet_service | Yes/no internet enrollment. |
| electronic_billing | Yes/no electronic billing enrollment. |
| churn | Observed yes/no churn outcome for historical analysis. |

CSV columns can be in any order. Only customer ID is required. Download all rows or just the filtered rows. Choose **Plan for filtered records** to pass the subset to the retention planner. Customer data stays in your browser.

## Automatic risk scoring

The builder scores each customer as you type or import records and ranks higher-risk accounts first. The planner can also calculate scores from its CSV uploads. The browser model uses tenure band, internet service, electronic billing, and benchmark codes for region (R1–R3) and segment (C1–C4). Any region or plan name can still be used for filters. Missing or unrecognized predictors contribute their benchmark average. Records with no usable predictors stay unscored. The builder adds an estimated score to its exports.

The score comes from a regularized logistic regression fit on 500 distinct benchmark records. Five-fold out-of-fold ROC AUC was 0.774 for this browser model. The leaderboard below compares separate models and feature sets. The browser scores are for ranking and have no external validation. For campaign economics, supply a churn assumption or use historical outcomes. To regenerate the browser model, run **node train-browser-risk.mjs**.

## Plan a campaign with your own data

Open **Retention planner** and upload a UTF-8, comma-separated CSV with headers and one row per account. The file stays in the current browser tab. Try the built-in example to explore the planner before uploading a file.

| Column role | How the planner uses it |
| --- | --- |
| Account ID | Identifies the accounts in the exported contact list. The CSV includes the original line number. |
| Observed churn | Calculates churn rates and can backtest a campaign. Use yes/no, true/false, churned/retained, or 1/0. |
| Risk score | Use the automatic benchmark model, or map your own 0–1 score or percentage. Scores rank accounts and support a cutoff and contact limit. |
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


