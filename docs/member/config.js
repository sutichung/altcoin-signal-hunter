// Supabase 公開設定：Project URL 與 anon/publishable key 本來就是給前端用的公開值，
// 真正的權限靠 Supabase Auth + Row Level Security (RLS)，不是靠藏 key。
// 絕對不要把 service_role key 放在這裡或任何前端檔案。
window.DATA_HUNTER_AUTH_CONFIG = {
  supabaseUrl: "",      // 例：https://xxxxxxxxxxxx.supabase.co
  supabaseAnonKey: ""   // Supabase Dashboard → Project Settings → API → anon public / publishable key
};
