-- 零基础冲雅思7.0 — personal account storage (Supabase free tier).
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run.
-- Privacy model: one row per account; Row Level Security is ON and every
-- policy requires auth.uid() = user_id, so an account can only ever read,
-- insert, update or delete its OWN learning state. The anon public key is
-- safe to ship in the app only because these policies exist.
-- NEVER use the service_role key in the app: it bypasses RLS.

create table if not exists public.user_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  state      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_state enable row level security;

drop policy if exists "own state select" on public.user_state;
drop policy if exists "own state insert" on public.user_state;
drop policy if exists "own state update" on public.user_state;
drop policy if exists "own state delete" on public.user_state;

create policy "own state select" on public.user_state
  for select using (auth.uid() = user_id);

create policy "own state insert" on public.user_state
  for insert with check (auth.uid() = user_id);

create policy "own state update" on public.user_state
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own state delete" on public.user_state
  for delete using (auth.uid() = user_id);

-- Fill updated_at only when a client omits it. The app sends its own
-- updated_at because the sync merge logic compares it with the local copy.
create or replace function public.touch_user_state_updated_at()
returns trigger language plpgsql as $$
begin
  if new.updated_at is null then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists user_state_touch on public.user_state;
create trigger user_state_touch
  before insert or update on public.user_state
  for each row execute function public.touch_user_state_updated_at();

-- Personal profile （个人主页/头像）. Only public-safe fields live here:
-- nickname, bio, avatar (small client-compressed data URL), visibility and
-- a counts-only stats summary. Email, wrong questions, notes and answers
-- are NEVER stored in this table. Default visibility is private: other
-- accounts cannot read the row at all. When the owner switches to public,
-- others may read only these profile fields.
create table if not exists public.profiles (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  nickname      text not null default '' check (char_length(nickname) <= 30),
  bio           text not null default '' check (char_length(bio) <= 120),
  avatar_data   text not null default '' check (char_length(avatar_data) <= 200000),
  visibility    text not null default 'private'
                check (visibility in ('private', 'public')),
  stats_summary jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profile select own or public" on public.profiles;
drop policy if exists "profile insert own" on public.profiles;
drop policy if exists "profile update own" on public.profiles;
drop policy if exists "profile delete own" on public.profiles;

create policy "profile select own or public" on public.profiles
  for select using (auth.uid() = user_id or visibility = 'public');

create policy "profile insert own" on public.profiles
  for insert with check (auth.uid() = user_id);

create policy "profile update own" on public.profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "profile delete own" on public.profiles
  for delete using (auth.uid() = user_id);

-- Data API access (new Supabase projects disable it per table by default).
-- Grants only open the API door; RLS policies above still decide row access:
-- user_state is authenticated-only and own-row-only; profiles can be read
-- by anon/authenticated but RLS limits that to own row or public profiles.
grant select, insert, update, delete on public.user_state to authenticated;
grant select on public.profiles to anon, authenticated;
grant insert, update, delete on public.profiles to authenticated;

-- Friendships （好友）: one row per pair of accounts. The unique index on
-- (least, greatest) makes A->B and B->A the same pair, so duplicate or
-- reverse-duplicate requests are impossible at the database level.
-- status: 'pending' (request sent, waiting for addressee) or 'accepted'.
-- Reject / withdraw / remove-friend all delete the row.
-- RLS: only the two parties can read a row; only the requester can create
-- a pending request and only to a PUBLIC profile (private profiles cannot
-- be found or added); only the addressee can accept; either party can
-- delete. Email / wrong questions / notes are never in this table.
create table if not exists public.friendships (
  id         uuid primary key default gen_random_uuid(),
  requester  uuid not null references auth.users (id) on delete cascade,
  addressee  uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending'
             check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);

create unique index if not exists friendships_pair_unique
  on public.friendships (least(requester, addressee), greatest(requester, addressee));

alter table public.friendships enable row level security;

drop policy if exists "friendship select parties" on public.friendships;
drop policy if exists "friendship insert requester" on public.friendships;
drop policy if exists "friendship accept addressee" on public.friendships;
drop policy if exists "friendship delete parties" on public.friendships;

create policy "friendship select parties" on public.friendships
  for select using (auth.uid() = requester or auth.uid() = addressee);

create policy "friendship insert requester" on public.friendships
  for insert with check (
    auth.uid() = requester
    and status = 'pending'
    and requester <> addressee
    and exists (select 1 from public.profiles p
                where p.user_id = addressee and p.visibility = 'public'));

create policy "friendship accept addressee" on public.friendships
  for update using (auth.uid() = addressee and status = 'pending')
  with check (auth.uid() = addressee and status = 'accepted');

create policy "friendship delete parties" on public.friendships
  for delete using (auth.uid() = requester or auth.uid() = addressee);

grant select, insert, update, delete on public.friendships to authenticated;

-- Accepted friends may read each other's profile summary even if the
-- owner later switches back to private (private = not searchable / not
-- addable; deleting the friend ends this access). Security-definer
-- helper avoids RLS recursion between profiles and friendships.
create or replace function public.is_accepted_friend(a uuid, b uuid)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from public.friendships f
                 where f.status = 'accepted'
                   and ((f.requester = a and f.addressee = b)
                     or (f.requester = b and f.addressee = a)));
$$;

drop policy if exists "profile select own or public" on public.profiles;
create policy "profile select own or public" on public.profiles
  for select using (
    auth.uid() = user_id
    or visibility = 'public'
    or public.is_accepted_friend(auth.uid(), user_id));

-- 起步说号 (friend code): fixed random code per account, e.g. QS-7K3M-9QX2
-- displayed, stored as 8 chars. Charset excludes I/L/O/0/1 (31 symbols,
-- 31^8 combinations) and codes are random, never sequential, so they
-- cannot be enumerated to find/stranger-spam users. Exact-match lookup
-- only, via the RPCs below; there is no list/fuzzy endpoint for codes.
create or replace function public.gen_friend_code()
returns text language plpgsql as $$
declare
  charset constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
  i int;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(charset, 1 + floor(random() * 31)::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where friend_code = code);
  end loop;
  return code;
end;
$$;

alter table public.profiles
  add column if not exists friend_code text
  check (friend_code is null or friend_code ~ '^[A-HJ-KM-NP-Z2-9]{8}$');

-- Backfill existing accounts, then default for new profile rows.
update public.profiles set friend_code = public.gen_friend_code()
  where friend_code is null;

alter table public.profiles
  alter column friend_code set default public.gen_friend_code();

create unique index if not exists profiles_friend_code_unique
  on public.profiles (friend_code) where friend_code is not null;

-- Exact code lookup: returns minimal identity for confirmation.
-- Private profiles expose ONLY avatar + nickname (+ visibility flag);
-- bio/stats are returned only when public. Email/wrong/notes never.
create or replace function public.lookup_friend_code(p_code text)
returns table (user_id uuid, nickname text, avatar_data text,
               visibility text, bio text, stats_summary jsonb)
language sql security definer set search_path = public as $$
  select p.user_id, p.nickname, p.avatar_data, p.visibility,
         case when p.visibility = 'public' then p.bio else '' end,
         case when p.visibility = 'public' then p.stats_summary
              else '{}'::jsonb end
  from public.profiles p
  where p.friend_code = upper(regexp_replace(
          regexp_replace(coalesce(p_code, ''), '^QS-?', '', 'i'),
          '[^A-Za-z0-9]', '', 'g'))
    and auth.uid() is not null
    and p.user_id <> auth.uid();
$$;

-- Send a request to a private profile only by exact code (knowing the
-- code is the permission). Direct table inserts still require public.
create or replace function public.send_friend_request_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  target uuid;
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  select p.user_id into target from public.profiles p
  where p.friend_code = upper(regexp_replace(
          regexp_replace(coalesce(p_code, ''), '^QS-?', '', 'i'),
          '[^A-Za-z0-9]', '', 'g'));
  if target is null then
    raise exception 'friend code not found';
  end if;
  if target = auth.uid() then
    raise exception 'cannot add yourself';
  end if;
  insert into public.friendships (requester, addressee, status)
  values (auth.uid(), target, 'pending')
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.lookup_friend_code(text) from public, anon;
revoke all on function public.send_friend_request_by_code(text) from public, anon;
grant execute on function public.lookup_friend_code(text) to authenticated;
grant execute on function public.send_friend_request_by_code(text) to authenticated;
