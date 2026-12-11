"""Train and evaluate customer-churn models.

Usage:  python src/train.py [--data data/CutomerChurnData.csv]
                            [--offer-cost 50 --churn-value 500 --save-rate 0.3]

Steps: load -> drop duplicate customers -> repeated stratified CV over several models
and feature sets -> pick final model -> choose alert threshold by expected net value ->
save model + figures + metrics.
"""
import argparse, json, warnings
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_validate, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent

# Feature sets. "assignment" = the 12 columns picked in the original course notebook.
# "app" uses monthly spend (easy to enter in the app) instead of lifetime totals.
FEATURE_SETS = {
    "assignment": ["tenure", "age", "address", "employ", "equip", "callcard", "internet",
                   "equipmon", "longten", "cardten", "custcat", "ebill"],
    "app": ["tenure", "age", "address", "employ", "income", "longmon", "cardmon", "equipmon",
            "equip", "callcard", "internet", "ebill", "custcat"],
}


def load(path):
    raw = pd.read_csv(path)
    key = [c for c in raw.columns if c != "cust_id"]
    df = raw.drop_duplicates(subset=key).reset_index(drop=True)
    print(f"Rows in file: {len(raw)} | unique customers: {len(df)} "
          f"({len(raw) - len(df)} duplicate rows removed)")
    return raw, df


def make_pipe(cols, X, model, scale):
    cat = [c for c in cols if not pd.api.types.is_numeric_dtype(X[c])]
    num = [c for c in cols if c not in cat]
    ct = ColumnTransformer([("c", OneHotEncoder(drop="first", handle_unknown="ignore", sparse_output=False), cat),
                            ("n", StandardScaler() if scale else "passthrough", num)])
    return Pipeline([("prep", ct), ("model", model)])


def models():
    return {
        "Decision tree (depth 2)": (DecisionTreeClassifier(max_depth=2, class_weight="balanced", random_state=1), False),
        "Decision tree (depth 4)": (DecisionTreeClassifier(max_depth=4, class_weight="balanced", random_state=1), False),
        "Decision tree (depth 6)": (DecisionTreeClassifier(max_depth=6, class_weight="balanced", random_state=1), False),
        "Logistic regression": (LogisticRegression(C=0.05, class_weight="balanced", max_iter=3000), True),
        "Random forest": (RandomForestClassifier(300, min_samples_leaf=5, class_weight="balanced_subsample",
                                                 random_state=1, n_jobs=-1), False),
        "Gradient boosting": (HistGradientBoostingClassifier(max_depth=2, learning_rate=0.05, max_iter=100,
                                                             class_weight="balanced", random_state=1), False),
    }


def compare(df, y):
    cv = RepeatedStratifiedKFold(n_splits=5, n_repeats=5, random_state=0)
    rows = []
    for fs_name, cols in FEATURE_SETS.items():
        for name, (m, scale) in models().items():
            pipe = make_pipe(cols, df[cols], m, scale)
            s = cross_validate(pipe, df[cols], y, cv=cv, n_jobs=-1,
                               scoring=["roc_auc", "average_precision", "recall", "precision", "accuracy"])
            rows.append({"feature_set": fs_name, "model": name,
                         **{k: round(float(np.mean(s["test_" + k])), 3) for k in
                            ["roc_auc", "average_precision", "recall", "precision", "accuracy"]}})
            print(f"{fs_name:10s} {name:26s} ROC {rows[-1]['roc_auc']:.3f}  PR {rows[-1]['average_precision']:.3f}")
    return pd.DataFrame(rows)


def best_threshold(pipe, X, y, offer_cost, churn_value, save_rate, repeats=5):
    """Pick the score cutoff that maximises expected net value on out-of-fold scores.
    Net value = (# true churners flagged) * save_rate * churn_value - (# flagged) * offer_cost."""
    grid = np.linspace(0.05, 0.95, 91)
    curves = []
    for seed in range(repeats):
        p = cross_val_predict(pipe, X, y, cv=StratifiedKFold(5, shuffle=True, random_state=seed),
                              method="predict_proba")[:, 1]
        curve = []
        for t in grid:
            flag = p >= t
            curve.append((flag & (y == 1)).sum() * save_rate * churn_value - flag.sum() * offer_cost)
        curves.append(curve)
    mean_curve = np.mean(curves, axis=0) / len(y)  # per customer in the base
    t_star = float(grid[int(np.argmax(mean_curve))])
    return t_star, grid, mean_curve


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "data" / "CutomerChurnData.csv"))
    ap.add_argument("--offer-cost", type=float, default=50, help="cost of one retention offer ($)")
    ap.add_argument("--churn-value", type=float, default=500, help="value of keeping a customer ($)")
    ap.add_argument("--save-rate", type=float, default=0.3, help="share of contacted churners who stay")
    ap.add_argument("--quick", action="store_true", help="skip the model comparison (used in CI)")
    a = ap.parse_args()

    raw, df = load(a.data)
    y = (df["churn"] == "Y").astype(int)
    for d in ("reports", "models", "data"):
        (ROOT / d).mkdir(exist_ok=True)

    table = None
    if not a.quick:
        table = compare(df, y)
        table.to_csv(ROOT / "reports" / "model_comparison.csv", index=False)

    # Final model: logistic regression on the app feature set (best PR-AUC, simplest, explainable).
    cols = FEATURE_SETS["app"]; X = df[cols]
    m, scale = models()["Logistic regression"]
    pipe = make_pipe(cols, X, m, scale)
    t_star, grid, curve = best_threshold(pipe, X, y, a.offer_cost, a.churn_value, a.save_rate,
                                         repeats=1 if a.quick else 5)
    oof = cross_val_predict(pipe, X, y, cv=StratifiedKFold(5, shuffle=True, random_state=0),
                            method="predict_proba")[:, 1]
    pipe.fit(X, y)

    # Everything the app needs. Out-of-fold scores/labels let the dashboard estimate precision at any threshold.
    num = [c for c in cols if pd.api.types.is_numeric_dtype(X[c])]
    cat = [c for c in cols if c not in num]
    meta = {
        "threshold": t_star, "features": cols, "numeric": num, "categorical": cat,
        "ranges": {c: [float(X[c].min()), float(X[c].max()), float(X[c].median())] for c in num},
        "levels": {c: sorted(X[c].unique().tolist()) for c in cat},
        "default_cat": {c: X[c].mode()[0] for c in cat},
        "train_mean_vec": pipe.named_steps["prep"].transform(X).mean(axis=0).tolist(),
        "assumptions": {"offer_cost": a.offer_cost, "churn_value": a.churn_value, "save_rate": a.save_rate},
        "oof_score": np.round(oof, 4).tolist(), "oof_y": y.tolist(),
    }
    joblib.dump({"pipeline": pipe, "meta": meta}, ROOT / "models" / "churn_model.joblib")


    flag = oof >= t_star
    tp = int((flag & (y == 1)).sum())
    out = {"rows_in_file": len(raw), "unique_customers": len(df), "churn_rate": round(float(y.mean()), 3),
           "threshold": round(t_star, 2), "flagged_share": round(float(flag.mean()), 3),
           "recall_at_threshold": round(tp / int(y.sum()), 3),
           "precision_at_threshold": round(tp / max(int(flag.sum()), 1), 3),
           "max_net_value_per_customer": round(float(curve.max()), 2), "assumptions": meta["assumptions"]}
    json.dump(out, open(ROOT / "reports" / "metrics.json", "w"), indent=2)
    print(json.dumps(out, indent=2))

    # Figures
    if table is not None:
        t = table[table.feature_set == "assignment"].set_index("model")[["roc_auc", "average_precision"]]
        ax = t.plot.barh(figsize=(8, 4.5)); ax.axvline(y.mean(), color="gray", ls="--", lw=1)
        ax.set_title("Cross-validated performance (500 unique customers)")
        ax.set_xlabel("score (dashed = PR-AUC of a no-skill model)"); ax.legend(["ROC-AUC", "PR-AUC"])
        plt.tight_layout(); plt.savefig(ROOT / "reports" / "model_comparison.png", dpi=150); plt.close()

    plt.figure(figsize=(7, 4)); plt.plot(grid, curve); plt.axvline(t_star, color="red", ls="--")
    plt.title("Expected net value per customer vs. alert threshold"); plt.xlabel("risk-score threshold")
    plt.ylabel("$ per customer"); plt.tight_layout(); plt.savefig(ROOT / "reports" / "threshold_curve.png", dpi=150); plt.close()

    names = pipe.named_steps["prep"].get_feature_names_out()
    coef = pd.Series(pipe.named_steps["model"].coef_[0], index=[n.split("__")[1] for n in names]).sort_values()
    top = pd.concat([coef.head(6), coef.tail(6)])
    top.plot.barh(figsize=(7, 5), color=["#2a9d8f" if v < 0 else "#e76f51" for v in top])
    plt.title("Logistic regression coefficients\nred = raises churn risk, teal = lowers it")
    plt.tight_layout(); plt.savefig(ROOT / "reports" / "drivers.png", dpi=150); plt.close()


if __name__ == "__main__":
    main()
