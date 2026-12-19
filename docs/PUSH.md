# 合格訊號推播（PWA Web Push，免費）

## 架構
- 前端（GitHub Pages 靜態）：`manifest.webmanifest` + `sw.js` + `push.js` + `push-config.js`（VAPID 公鑰）。
- 訂閱儲存：既有 Supabase 專案 `push_subscriptions` 表（anon 只能寫、不能讀清單）。
- 發送端：本機 `~/workspace/push-sender/send_push.mjs`（零依賴 Node，RFC 8291/8292），
  由既有約 4 小時自動通知掃描在「新合格訊號」時呼叫；VAPID 私鑰與 sender token 只存本機 hidden 檔案。
- 本機通知 fallback：頁面開著掃到新合格訊號，經 Service Worker 跳系統通知（72 小時去重），不需後台。

## 使用者步驟（iPhone）
1. Safari 開 https://sutichung.github.io/altcoin-signal-hunter/
2. 分享 → 加入主畫面。
3. 從主畫面圖示開啟（不要用 Safari 分頁），按「開啟合格訊號推播」→ 允許通知。
4. 看到測試通知即完成；之後 App 關閉也能收到新合格訊號推播。

## 一次性後台步驟（管理員）
Supabase SQL Editor 整份貼上 `push-setup.sql` 按 Run（建訂閱表與發送 RPC）。
未跑之前：訂閱只存手機本機、頁面開著的本機通知可用，關閉 App 的真推播不會送達。

## 限制（誠實版）
- iOS 需 16.4 以上，且推播只給「加入主畫面」的 PWA；Safari 分頁、Chrome iOS 都不行（Apple 規定）。
- GitHub Pages 是靜態站、不能自己發推播；真推播靠本機掃描器發送，掃描節奏約 4 小時，
  不是秒級即時。頁面開著時則是掃描當下即時本機通知。
- Supabase 免費專案閒置約 7 天會暫停，暫停期間訂閱寫入/發送會失敗，Restore 後恢復。
- 推播只通知「新合格訊號」，0 合格不吵；同一幣同方向 72 小時內不重複。
- 通知是提醒不是下單指令，進場前仍須看即時價位；不保證獲利。

## 關注幣推播（2026-12-19 新增）
- 網站「關注幣推播」面板：輸入幣種加入關注（上限 30 檔，預設 BTC），
  四個開關：BTC 多空方向變化／關注幣合格訊號／關注幣方向變化／全部幣合格訊號。
- 偏好存手機 localStorage，並同步到 Supabase 訂閱列
  （`watch_coins`、`notify_btc`、`notify_watch_qualified`、`notify_watch_dir`、
  `notify_all_qualified`）；改設定即自動同步（需已開啟推播訂閱）。
- 頁面開著：掃描當下即時本機通知。BTC 以 4H regime（EMA12/50 已收盤）翻向為準；
  關注幣方向以合約評分方向翻轉且 |score|>=20 為準（遲滯防飄）；第一次只建基準不吵。
- App 關閉：後台 `~/workspace/push-sender/watch_alerts.mjs`
  （可帶 `--scan-json <整合掃描器 JSON>`）偵測 BTC 翻向／新合格／方向翻轉，
  經 `send_push.mjs --type btc|watch-qualified|watch-dir|all-qualified --sym <幣>`
  依訂閱偏好過濾發送；合格 72 小時去重。由約 4 小時自動通知掃描呼叫，不是秒級。
- 一次性後台步驟不變：Supabase SQL Editor 整份跑更新後的 `push-setup.sql`
  （含關注欄位；已跑過舊版的整份重跑即可，冪等）。未跑之前關注偏好只存本機、
  頁面開著的通知可用，關閉 App 的真推播不會送達。

## 爆倉地圖 + 資金費率異常（2026-12-19 新增）
- 網站摺疊面板「爆倉地圖 · 資金費率結論」（預設收起一行，不佔版面）：
  BTC/ETH/SOL + 關注幣可選。OKX 即時價、OI、多空帳戶比、資金費率、
  近期實際爆倉樣本（最近100筆），模型以槓桿分層（100/50/25/10x）推估上下爆倉牆，
  直接給方向結論（偏多逼空磁吸／偏空多頭爆倉磁吸／中性）與操作提醒。
  誠實邊界：交易所不公開真實倉位，金額是推估不是掛單，不保證漲跌。
- 資金費率異常推播：關注幣 + BTC/ETH/SOL，|費率| ≥0.05%/8h 擁擠、
  ≥0.10%/8h 極端，跨入異常區/升級/換邊才推，含方向結論
  （多頭擁擠=偏空風險不追多；空頭擁擠=偏多逼空不追空），回正常重置，
  極端持續 8 小時提醒一次。網站開著即時本機通知（liq.js 每 5 分鐘檢查
  + 掃描結果順帶檢查）；App 關閉由後台 watch_alerts.mjs 偵測
  （BTC/ETH/SOL 直抓 OKX，掃描 JSON 帶 fundingRate 的幣一併檢查），
  經 send_push.mjs --type funding 依關注偏好過濾。
- 開關：關注幣推播設定裡「資金費率異常推播」，偏好同步 Supabase
  `notify_funding` 欄位（push-setup.sql 整份重跑即可，冪等）。
