"""Create reproducible account-level splits before fitting any risk model."""

import numpy as np
import pandas as pd


SPLIT_SEED = 6127


def assign_splits(labels: pd.Series) -> pd.Series:
    """Reserve 30 percent of each known label in sorted-ID order and preserve the unlabeled test set."""
    if not labels.index.is_unique or not labels.dropna().isin([0, 1]).all():
        raise ValueError("splits require unique zhdh and binary or missing black_flag")
    splits = pd.Series("TRAIN", index=labels.index, name="split")
    splits.loc[labels.isna()] = "TEST"
    rng = np.random.default_rng(SPLIT_SEED)
    for label in (0, 1):
        keys = labels.index[labels.eq(label).fillna(False)].sort_values()
        reserved = rng.permutation(keys.to_numpy())[:len(keys) * 3 // 10]
        splits.loc[reserved] = "VAL"
    return splits
