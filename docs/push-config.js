// Web Push 公開設定。VAPID public key 本來就是前端公開值；
// VAPID private key 只存在本機 hidden 檔案，絕不進 repo / 前端。
// Supabase 路線已棄用（2026-12-22 使用者明說不用），舊 URL/key 已移除不公開。
window.DATA_HUNTER_PUSH_CONFIG = {
  vapidPublicKey: "BETm0mornalNV_AdKFHjX8Reco-OCxjlhX2C-G3_qCNQHJ5cirv9fAoC-wr7qRgOzE3toqx7VGATUmCtXuy-Z_E"
};
