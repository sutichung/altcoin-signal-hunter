"""自主困難學習 (Hard Example Mining + Adaptive Rule Weights)

核心概念：
1. 記錄每筆訊號的因子組合與最終結果（勝/負）
2. 失敗案例 (hard examples) 優先被用來調降對應因子權重
3. 成功案例強化有效因子權重
4. 週期性重新訓練 ML 模型，並用 hard set 做困難樣本增強
5. 自動淘汰長期表現差的規則
"""

from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

from loguru import logger


@dataclass
class FactorOutcome:
    factor_name: str
    factor_score: float
    weight_at_time: float
    trade_result: str          # WIN / LOSS / BE
    pnl_pct: float
    symbol: str
    timestamp: str


@dataclass
class RuleStats:
    name: str
    wins: int = 0
    losses: int = 0
    total_pnl: float = 0.0
    weight: float = 1.0
    last_updated: str = ""

    @property
    def win_rate(self) -> float:
        n = self.wins + self.losses
        return self.wins / n if n else 0.0

    @property
    def samples(self) -> int:
        return self.wins + self.losses


class HardLearner:
    """自主困難學習引擎"""

    def __init__(
        self,
        storage_path: str = "data/hard_learner.json",
        min_samples_to_adapt: int = 15,
        decay: float = 0.97,
        hard_boost: float = 1.4,
    ):
        self.storage_path = Path(storage_path)
        self.storage_path.parent.mkdir(parents=True, exist_ok=True)
        self.min_samples = min_samples_to_adapt
        self.decay = decay
        self.hard_boost = hard_boost

        self.rule_stats: Dict[str, RuleStats] = {}
        self.hard_examples: List[dict] = []
        self.history: List[FactorOutcome] = []
        self._load()

    def _load(self):
        if not self.storage_path.exists():
            return
        try:
            data = json.loads(self.storage_path.read_text(encoding="utf-8"))
            for name, s in data.get("rule_stats", {}).items():
                self.rule_stats[name] = RuleStats(**s)
            self.hard_examples = data.get("hard_examples", [])[-500:]
            self.history = [FactorOutcome(**h) for h in data.get("history", [])[-2000:]]
        except Exception as e:
            logger.warning(f"HardLearner 載入失敗: {e}")

    def _save(self):
        payload = {
            "rule_stats": {k: asdict(v) for k, v in self.rule_stats.items()},
            "hard_examples": self.hard_examples[-500:],
            "history": [asdict(h) for h in self.history[-2000:]],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        self.storage_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def record_trade_outcome(
        self,
        factors: List[dict],
        result: str,
        pnl_pct: float,
        symbol: str,
        feature_snapshot: Optional[dict] = None,
    ):
        """交易結束後回寫結果，供學習使用。

        factors: [{"name": str, "score": float, "weight": float}, ...]
        """
        now = datetime.now(timezone.utc).isoformat()
        is_hard = result == "LOSS" and abs(pnl_pct) > 1.0

        for f in factors:
            name = f["name"]
            if name not in self.rule_stats:
                self.rule_stats[name] = RuleStats(name=name)

            stats = self.rule_stats[name]
            if result == "WIN":
                stats.wins += 1
            elif result == "LOSS":
                stats.losses += 1
            stats.total_pnl += pnl_pct
            stats.last_updated = now

            self.history.append(
                FactorOutcome(
                    factor_name=name,
                    factor_score=f.get("score", 0),
                    weight_at_time=f.get("weight", 1.0),
                    trade_result=result,
                    pnl_pct=pnl_pct,
                    symbol=symbol,
                    timestamp=now,
                )
            )

        if is_hard and feature_snapshot:
            self.hard_examples.append({
                "symbol": symbol,
                "pnl_pct": pnl_pct,
                "factors": factors,
                "features": feature_snapshot,
                "timestamp": now,
            })
            logger.info(f"困難樣本已記錄: {symbol} {pnl_pct:+.2f}%")

        self._adapt_weights()
        self._save()

    def _adapt_weights(self):
        """根據勝率與困難樣本自動調整因子權重"""
        for name, stats in self.rule_stats.items():
            if stats.samples < self.min_samples:
                continue

            wr = stats.win_rate
            # 勝率高 → 權重上升；勝率低 → 權重下降
            if wr >= 0.58:
                stats.weight = min(2.0, stats.weight * 1.05)
            elif wr <= 0.42:
                stats.weight = max(0.3, stats.weight * 0.92)

            # 衰減，避免權重無限膨脹
            stats.weight = 0.5 + (stats.weight - 0.5) * self.decay + 0.5 * (1 - self.decay)

        # 困難樣本中頻繁出現且分數高的因子 → 額外懲罰
        hard_count = defaultdict(int)
        for ex in self.hard_examples[-100:]:
            for f in ex.get("factors", []):
                if abs(f.get("score", 0)) >= 40:
                    hard_count[f["name"]] += 1

        for name, cnt in hard_count.items():
            if name in self.rule_stats and cnt >= 5:
                self.rule_stats[name].weight = max(0.25, self.rule_stats[name].weight / self.hard_boost)
                logger.debug(f"困難學習懲罰 {name}: weight → {self.rule_stats[name].weight:.3f}")

    def get_weights(self) -> Dict[str, float]:
        return {name: s.weight for name, s in self.rule_stats.items()}

    def should_disable_rule(self, name: str, min_samples: int = 30, max_wr: float = 0.38) -> bool:
        """長期表現極差的規則建議停用"""
        s = self.rule_stats.get(name)
        if not s or s.samples < min_samples:
            return False
        return s.win_rate < max_wr and s.total_pnl < 0

    def summary(self) -> dict:
        return {
            "rules": {
                name: {
                    "weight": round(s.weight, 3),
                    "win_rate": round(s.win_rate * 100, 1),
                    "samples": s.samples,
                    "total_pnl": round(s.total_pnl, 2),
                    "disabled_candidate": self.should_disable_rule(name),
                }
                for name, s in sorted(self.rule_stats.items(), key=lambda x: -x[1].samples)
            },
            "hard_examples": len(self.hard_examples),
            "history_len": len(self.history),
        }

    def print_summary(self):
        s = self.summary()
        print("\n========== 自主困難學習狀態 ==========")
        print(f"困難樣本數: {s['hard_examples']}  |  歷史紀錄: {s['history_len']}")
        print(f"{'規則':<16} {'權重':>6} {'勝率%':>7} {'樣本':>6} {'累計PnL':>9} 建議")
        for name, info in s["rules"].items():
            flag = "⚠ 建議淘汰" if info["disabled_candidate"] else ""
            print(f"{name:<16} {info['weight']:>6.2f} {info['win_rate']:>7.1f} {info['samples']:>6} {info['total_pnl']:>+9.2f} {flag}")
        print("========================================\n")
