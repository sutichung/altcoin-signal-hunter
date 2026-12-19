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
