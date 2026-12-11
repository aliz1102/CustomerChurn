# CustomerChurn

[Open the live dashboard](https://aliz1102.github.io/CustomerChurn/)

An interactive telecom churn dashboard by Alice Nguyen, based on the IS 470/570 customer churn assignment.

- Explore churn by region, tenure, internet service, billing method, and customer category.
- Compare six classification models using repeated stratified five-fold cross-validation.
- Adjust offer cost, retention value, and an assumed save rate to estimate campaign net value.

## Findings

The course file contained 1,000 rows. Matching on all fields except customer ID left 500 distinct records, of which 129 (25.8%) churned. Observed churn was 56.5% at 1–12 months of tenure and 7.5% at 49–72 months. Logistic regression led on average precision (0.605) with the dashboard feature set and achieved a ROC AUC of 0.785.

The campaign simulator uses the 148 records flagged at the 0.59 cutoff in an out-of-fold evaluation. Under the default assumptions, the estimated net value is $4,600. These figures illustrate a scenario with a hypothetical save rate.

## Run and reproduce

Download the repository and open [index.html](index.html) in a browser. The dashboard uses aggregate data and runs offline. The original course CSV is required to regenerate the analysis. Keep it outside the public repository.

~~~powershell
.\build-cohorts.ps1 -Csv 'C:\path\to\CutomerChurnData.csv'
python -m pip install -r requirements.txt
python train.py --data 'C:\path\to\CutomerChurnData.csv'
.\build-model-results.ps1
~~~

The dataset has no temporal split or independent validation. Cohort differences are descriptive, and the ranking score is uncalibrated.
