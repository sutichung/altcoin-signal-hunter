// Web Push 公開設定。VAPID public key 與 Supabase publishable key 本來就是前端公開值；
// VAPID private key 與 sender token 只存在本機 hidden 檔案，絕不進 repo / 前端。
window.DATA_HUNTER_PUSH_CONFIG = {
  vapidPublicKey: "BETm0mornalNV_AdKFHjX8Reco-OCxjlhX2C-G3_qCNQHJ5cirv9fAoC-wr7qRgOzE3toqx7VGATUmCtXuy-Z_E",
  supabaseUrl: "https://vbhmvszewwmrsytugklp.supabase.co",
  supabaseAnonKey: "sb_publishable_XuYZOhPcf0kAhs8kQAQmGQ_1uP6LVI7"
};
