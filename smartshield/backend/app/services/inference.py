"""Fit and publish a holdout-isolated LightGBM model with additive raw-score TreeSHAP values."""

from dataclasses import dataclass
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import shap
from sklearn.metrics import average_precision_score, roc_auc_score

from .cohorts import SPLIT_SEED
from .feature_eng import FEATURE_COLUMNS


@dataclass(frozen=True)
class RiskResult:
    """Store fitted model, aligned account probabilities, raw contributions and holdout metrics."""

    model: lgb.Booster
    scores: pd.Series
    shap: pd.DataFrame
    metrics: dict[str, float | int]


def fit_and_explain(accounts: pd.DataFrame) -> RiskResult:
    """Fit on TRAIN, evaluate VAL and independently check raw-score TreeSHAP on every account."""
    train = accounts.split.eq("TRAIN")
    val = accounts.split.eq("VAL")
    if not accounts.index.is_unique or not accounts.split.isin(["TRAIN", "VAL", "TEST"]).all():
        raise ValueError("Expected unique account IDs and known split values")
    if accounts.loc[accounts.split.eq("TEST"), "black_flag"].notna().any():
        raise ValueError("TEST accounts must have missing black_flag")
    for split, mask in (("TRAIN", train), ("VAL", val)):
        labels = accounts.loc[mask, "black_flag"]
        if labels.isna().any() or set(labels.unique()) != {0, 1}:
            raise ValueError(f"{split} requires both binary classes and complete labels")
    matrix = accounts.loc[:, list(FEATURE_COLUMNS)].astype("float64")
    if not np.isfinite(matrix.to_numpy()).all():
        raise ValueError("Model feature matrix contains missing or nonfinite values")
    dataset = lgb.Dataset(matrix.loc[train], label=accounts.loc[train, "black_flag"].to_numpy(dtype=int))
    params = {"objective": "binary", "learning_rate": 0.04, "num_leaves": 12, "min_data_in_leaf": 18,
              "seed": SPLIT_SEED, "deterministic": True, "force_col_wise": True, "verbosity": -1, "num_threads": 4}
    model = lgb.train(params, dataset, num_boost_round=110)
    scores = pd.Series(model.predict(matrix, num_threads=4), index=accounts.index, name="risk_score")
    explanation = shap.TreeExplainer(model, model_output="raw")(matrix)
    contributions = pd.DataFrame(explanation.values, index=accounts.index, columns=FEATURE_COLUMNS)
    contributions["base_value"] = np.asarray(explanation.base_values).reshape(-1)
    raw = model.predict(matrix, raw_score=True, num_threads=4)
    reconstructed = contributions.sum(axis=1, skipna=False).to_numpy()
    np.testing.assert_allclose(reconstructed, raw, rtol=1e-7, atol=1e-7)
    targets = accounts.loc[val, "black_flag"].to_numpy(dtype=int)
    metrics = {"training_accounts": int(train.sum()), "validation_accounts": int(val.sum()),
               "roc_auc": float(roc_auc_score(targets, scores[val])),
               "average_precision": float(average_precision_score(targets, scores[val])),
               "max_shap_additivity_error": float(np.abs(reconstructed - raw).max())}
    return RiskResult(model, scores, contributions, metrics)


def publish_model(folder: Path, accounts: pd.DataFrame, ledger: pd.DataFrame) -> dict[str, float | int]:
    """Write and read back the model, scores, TreeSHAP and ledger before publication."""
    result = fit_and_explain(accounts)
    model_path = folder / "lgb_model.txt"
    summary_path = folder / "accounts_summary.parquet"
    shap_path = folder / "shap_values.parquet"
    ledger_path = folder / "transactions_clean.parquet"
    result.model.save_model(str(model_path))
    accounts.join(result.scores).to_parquet(summary_path, engine="pyarrow")
    result.shap.to_parquet(shap_path, engine="pyarrow")
    ledger.to_parquet(ledger_path, engine="pyarrow", index=False)
    saved = pd.read_parquet(summary_path)
    saved_shap = pd.read_parquet(shap_path)
    saved_keys = pd.read_parquet(ledger_path, columns=["zhdh", "jylsxh"])
    pd.testing.assert_index_equal(saved.index, accounts.index)
    pd.testing.assert_index_equal(saved_shap.index, saved.index)
    pd.testing.assert_frame_equal(saved_keys, ledger[["zhdh", "jylsxh"]].reset_index(drop=True), check_dtype=False)
    restored = lgb.Booster(model_file=str(model_path))
    matrix = saved.loc[:, list(FEATURE_COLUMNS)]
    np.testing.assert_allclose(restored.predict(matrix, num_threads=4), saved.risk_score, atol=1e-10, rtol=0)
    raw = restored.predict(matrix, raw_score=True, num_threads=4)
    np.testing.assert_allclose(saved_shap.sum(axis=1, skipna=False), raw, atol=1e-7, rtol=1e-7)
    (folder / "metrics.json").write_text(json.dumps(result.metrics, indent=2), encoding="utf-8")
    return result.metrics
