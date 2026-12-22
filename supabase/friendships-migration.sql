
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
