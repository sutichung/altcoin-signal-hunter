# 山寨幣訊號獵手 (Altcoin Signal Hunter)

> 自動偵測山寨幣交易訊號 · 多源資料整合 · 做多/做空完整建議 · 勝率追蹤 · **自主困難學習** · ML Ensemble · 紙上交易 · Telegram/Discord · Streamlit Dashboard

**本專案僅供學習與研究使用，不構成任何投資建議。加密貨幣交易風險極高，請自行承擔風險。**

---

## 完整功能一覽

| 模組 | 說明 |
|------|------|
| **多源資料** | Binance/Bybit/OKX OHLCV、Funding、OI、Fear&Greed |
| **技術因子** | EMA、RSI、MACD、Supertrend、Bollinger、ADX、量價 |
| **訊號引擎** | 多因子加權 + 共振門檻 + 資金費率過濾 |
| **交易建議** | 方向、進場、SL、TP、R:R、信心分數、理由 |
| **風險管理** | ATR 動態部位、每筆風險%、最大持倉 |
| **績效追蹤** | 勝率、期望值、累計損益、最佳/最差單筆 |
| **Telegram / Discord** | 訊號即時推播 |
| **ML Ensemble** | 邏輯回歸 + 隨機森林 + 梯度提升投票 |
| **自主困難學習** | 失敗案例挖掘、因子權重自適應、差規則自動標記淘汰 |
| **紙上交易** | 模擬開平倉、自動回寫學習與績效 |
| **鏈上/Smart Money** | Funding+OI 槓桿流向代理，可接 Glassnode/Arkham |
| **Dashboard** | Streamlit 網頁：掃描、紙上、學習狀態、績效 |

---

## 自主困難學習是什麼？

系統會：

1. **記錄每一筆訊號**用了哪些因子、權重多少、最後是贏還是輸  
2. **困難樣本 (Hard Examples)**：大額虧損單優先用來懲罰當時高分但錯誤的因子  
3. **權重自適應**：勝率高的因子權重上升，長期拖後腿的下降  
4. **自動建議淘汰**：樣本足夠且勝率極低的規則標記為「建議停用」  
5. **與紙上交易串接**：平倉當下自動回寫，學習閉環不中斷  

這就是「越用越懂自己錯在哪」的自主學習能力。

---

## 專案結構

```
altcoin-signal-hunter/
├── README.md
├── requirements.txt
├── config/settings.example.yaml
├── dashboard/app.py              # Streamlit
├── src/
│   ├── main.py
│   ├── data/                     # 收集器 + 指標
│   ├── signals/                  # 規則 + 引擎
│   ├── risk/
│   ├── tracker/
│   ├── notify/                   # Telegram + Discord
│   ├── ml/                       # 特徵 + Ensemble
│   ├── learning/                 # 自主困難學習
│   ├── paper/                    # 紙上交易
│   └── onchain/                  # 巨鯨 / 槓桿流向
└── data/                         # 執行時產生（trades、models、learner）
```

---

## 快速開始

```bash
git clone https://github.com/sutichung/altcoin-signal-hunter.git
cd altcoin-signal-hunter
python -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt

cp config/settings.example.yaml config/settings.yaml
# 編輯 settings.yaml（Telegram token、Discord webhook、API Key 選填）
```

### 指令列掃描

```bash
python -m src.main --mode scan --timeframe 4h
python -m src.main --mode stats          # 績效摘要
python -m src.main --mode learn          # 困難學習狀態
```

### Dashboard

```bash
streamlit run dashboard/app.py
```

### 訓練 ML 模型（需先有歷史 K 線）

在程式中呼叫 `EnsemblePredictor().fit(df)`，模型會存到 `data/models/ensemble.pkl`。

---

## 設計原則（提高勝率）

1. **多因子共振**：至少 N 個同向因子才出訊號  
2. **資金費率過濾**：擁擠方向降權  
3. **ATR 動態 SL/TP**：適應山寨幣波動  
4. **強制 R:R ≥ 1.5**  
5. **每筆風險上限 1–2%**  
6. **困難學習閉環**：虧錢的模式被記住並降權  
7. **紙上交易先於實盤**  

---

## 設定重點（settings.yaml）

```yaml
notify:
  telegram_bot_token: ""
  telegram_chat_id: ""
  discord_webhook: ""

signal:
  min_score: 65
  require_confluence: 3
  funding_filter: true

risk:
  risk_per_trade: 0.01
  min_rr: 1.5
  atr_multiplier_sl: 1.5
  atr_multiplier_tp: 3.0
```

---

## 免責聲明

本軟體僅供教育與研究。作者不對任何盈虧負責。過去績效不代表未來。請只使用可承受損失的資金。

## License

MIT
