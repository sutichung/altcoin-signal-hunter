-- 數據獵手 Web Push 訂閱表：在 Supabase SQL Editor 整份貼上 Run（一次性）。
-- 安全設計：anon 只能新增/更新自己的訂閱，不能讀取訂閱清單；
-- 發送端讀取/刪除必須帶 sender token，SQL 裡只存 token 的 SHA-256（公開 repo 看不到 token 本體）。
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 關注幣推播偏好（使用者在網站選的幣與開關，發送端依此過濾）
alter table public.push_subscriptions add column if not exists watch_coins text[] not null default '{}';
alter table public.push_subscriptions add column if not exists notify_btc boolean not null default true;
alter table public.push_subscriptions add column if not exists notify_watch_qualified boolean not null default true;
alter table public.push_subscriptions add column if not exists notify_watch_dir boolean not null default true;
alter table public.push_subscriptions add column if not exists notify_all_qualified boolean not null default true;
alter table public.push_subscriptions add column if not exists notify_funding boolean not null default true;
alter table public.push_subscriptions enable row level security;

drop policy if exists "anon insert push subscription" on public.push_subscriptions;
create policy "anon insert push subscription"
  on public.push_subscriptions for insert to anon with check (true);
drop policy if exists "anon update push subscription" on public.push_subscriptions;
create policy "anon update push subscription"
  on public.push_subscriptions for update to anon using (true) with check (true);
-- 注意：沒有 select/delete policy，anon 讀不到任何訂閱。

drop function if exists public.get_push_subscriptions(text);
create function public.get_push_subscriptions(sender_token text)
returns table(endpoint text, p256dh text, auth text, watch_coins text[],
              notify_btc boolean, notify_watch_qualified boolean,
              notify_watch_dir boolean, notify_all_qualified boolean,
              notify_funding boolean)
language plpgsql security definer set search_path = public, extensions
as $$
begin
  if encode(sha256(sender_token::bytea), 'hex') <>
     '64063977163165673a9d851165b229061fb448d0fe2e23f8776bacff8c526757' then
    raise exception 'invalid sender token';
  end if;
  return query select s.endpoint, s.p256dh, s.auth, s.watch_coins, s.notify_btc,
    s.notify_watch_qualified, s.notify_watch_dir, s.notify_all_qualified,
    s.notify_funding
    from public.push_subscriptions s;
end $$;

create or replace function public.delete_push_subscription(sender_token text, sub_endpoint text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  if encode(sha256(sender_token::bytea), 'hex') <>
     '64063977163165673a9d851165b229061fb448d0fe2e23f8776bacff8c526757' then
    raise exception 'invalid sender token';
  end if;
  delete from public.push_subscriptions where endpoint = sub_endpoint;
end $$;

revoke all on function public.get_push_subscriptions(text) from public;
revoke all on function public.delete_push_subscription(text, text) from public;
grant execute on function public.get_push_subscriptions(text) to anon;
grant execute on function public.delete_push_subscription(text, text) to anon;
