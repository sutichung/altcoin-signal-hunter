"""簡單 Ensemble：邏輯回歸 + 隨機森林 + 梯度提升（可選）"""

from __future__ import annotations

import pickle
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
from loguru import logger

try:
    from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from sklearn.pipeline import Pipeline
    SKLEARN_OK = True
except ImportError:
    SKLEARN_OK = False
    logger.warning("sklearn 未安裝，ML 模組將以規則模式降級")

from src.ml.features import FEATURE_COLS, build_features, make_labels


class EnsemblePredictor:
    """三模型投票 Ensemble，輸出 -1 / 0 / 1 與信心"""

    def __init__(self, model_dir: str = "data/models"):
        self.model_dir = Path(model_dir)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        self.models = {}
        self.is_fitted = False

    def _build_models(self):
        if not SKLEARN_OK:
            return
        self.models = {
            "lr": Pipeline([
                ("scaler", StandardScaler()),
                ("clf", LogisticRegression(max_iter=500, class_weight="balanced")),
            ]),
            "rf": RandomForestClassifier(
                n_estimators=120, max_depth=6, min_samples_leaf=5,
                class_weight="balanced", random_state=42, n_jobs=-1,
            ),
            "gb": GradientBoostingClassifier(
                n_estimators=80, max_depth=3, learning_rate=0.08, random_state=42,
            ),
        }

    def fit(self, df: pd.DataFrame, horizon: int = 6) -> dict:
        if not SKLEARN_OK:
            return {"status": "sklearn_missing"}

        self._build_models()
        feats = build_features(df)
        labels = make_labels(df, horizon=horizon).reindex(feats.index).dropna()
        common = feats.index.intersection(labels.index)
        X = feats.loc[common]
        y = labels.loc[common]

        if len(X) < 80:
            logger.warning(f"訓練樣本不足 ({len(X)})，跳過擬合")
            return {"status": "insufficient_data", "n": len(X)}

        # 去掉過近的未來標籤（避免泄漏）
        X = X.iloc[:-horizon]
        y = y.iloc[:-horizon]

        metrics = {}
        for name, model in self.models.items():
            model.fit(X, y)
            acc = (model.predict(X) == y).mean()
            metrics[name] = round(float(acc), 4)
            logger.info(f"ML {name} 訓練準確率: {acc:.3f}")

        self.is_fitted = True
        self._save()
        return {"status": "ok", "n_samples": len(X), "train_acc": metrics}

    def predict(self, df: pd.DataFrame) -> tuple[int, float]:
        """回傳 (方向: -1/0/1, 信心 0~1)"""
        if not self.is_fitted or not SKLEARN_OK:
            return 0, 0.0

        feats = build_features(df)
        if feats.empty:
            return 0, 0.0

        x = feats.iloc[[-1]]
        votes = []
        probs = []
        for model in self.models.values():
            pred = int(model.predict(x)[0])
            votes.append(pred)
            if hasattr(model, "predict_proba"):
                proba = model.predict_proba(x)[0]
                # 對應 class 順序可能不同，取最大機率
                probs.append(float(proba.max()))
            else:
                probs.append(0.5)

        # 多數決
        from collections import Counter
        majority = Counter(votes).most_common(1)[0][0]
        agreement = votes.count(majority) / len(votes)
        confidence = float(np.mean(probs) * agreement)
        return majority, confidence

    def _save(self):
        path = self.model_dir / "ensemble.pkl"
        with open(path, "wb") as f:
            pickle.dump({"models": self.models, "fitted": self.is_fitted}, f)
        logger.info(f"模型已儲存: {path}")

    def load(self) -> bool:
        path = self.model_dir / "ensemble.pkl"
        if not path.exists():
            return False
        try:
            with open(path, "rb") as f:
                data = pickle.load(f)
            self.models = data["models"]
            self.is_fitted = data["fitted"]
            return True
        except Exception as e:
            logger.error(f"載入模型失敗: {e}")
            return False
