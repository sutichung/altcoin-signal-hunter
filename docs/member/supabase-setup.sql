-- cheng 數據獵手會員版：Supabase 一次性設定
-- 在 Supabase Dashboard → SQL Editor 貼上整份執行一次。
-- 密碼由 Supabase Auth 在伺服器端雜湊保存，前端永遠不存密碼。
-- 權限靠 RLS：使用者只能讀自己的 profile；role 不能由使用者自己改。

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'free' check (role in ('free', 'premium', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

-- 不建立 insert/update/delete policy：前端無法自己建立或竄改 role。
-- profile 由下方 trigger 以 security definer 建立；升 premium/admin 只能由專案擁有者在 SQL Editor 執行。

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'free')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 註冊後，把你自己的帳號升為 admin（把 email 換成你的，再單獨執行這一行）：
-- update public.profiles set role = 'admin' where email = '你的email';
-- 把某會員升為 premium：
-- update public.profiles set role = 'premium' where email = '會員email';
