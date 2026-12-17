-- Redwyrm: community (profili, mazzi pubblici, voti). Eseguibile più volte.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 32),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_name_lower on public.profiles (lower(name));

create table if not exists public.public_decks (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  format text not null check (char_length(format) <= 30),
  description text not null default '' check (char_length(description) <= 2000),
  commander text[] not null default '{}' check (cardinality(commander) <= 2),
  cards jsonb not null check (jsonb_typeof(cards) = 'object' and pg_column_size(cards) < 30000),
  colors text not null default '' check (colors ~ '^[WUBRG]{0,5}$'),
  score integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists public_decks_score on public.public_decks (score desc, created_at desc);
create index if not exists public_decks_new on public.public_decks (created_at desc);
create index if not exists public_decks_format on public.public_decks (format);
create index if not exists public_decks_owner on public.public_decks (owner);

create table if not exists public.votes (
  deck_id uuid not null references public.public_decks(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  primary key (deck_id, user_id)
);

-- punteggio sempre coerente con i voti (calcolato dal server, non dal client)
create or replace function public.refresh_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare d uuid := coalesce(new.deck_id, old.deck_id);
begin
  update public.public_decks set score = coalesce((select sum(value) from public.votes where deck_id = d), 0) where id = d;
  return null;
end $$;
drop trigger if exists votes_score on public.votes;
create trigger votes_score after insert or update or delete on public.votes for each row execute function public.refresh_score();

-- il client non può falsificare punteggio, autore o date
create or replace function public.guard_deck() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.owner := auth.uid(); new.score := 0; new.created_at := now(); new.updated_at := now();
  else
    new.owner := old.owner; new.created_at := old.created_at; new.updated_at := now();
    if current_user not in ('postgres', 'supabase_admin') then new.score := old.score; end if;
  end if;
  return new;
end $$;
drop trigger if exists decks_guard on public.public_decks;
create trigger decks_guard before insert or update on public.public_decks for each row execute function public.guard_deck();

alter table public.profiles enable row level security;
alter table public.public_decks enable row level security;
alter table public.votes enable row level security;

drop policy if exists "profili leggibili" on public.profiles;
create policy "profili leggibili" on public.profiles for select using (true);
drop policy if exists "crea il tuo profilo" on public.profiles;
create policy "crea il tuo profilo" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "modifica il tuo profilo" on public.profiles;
create policy "modifica il tuo profilo" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "mazzi leggibili" on public.public_decks;
create policy "mazzi leggibili" on public.public_decks for select using (true);
drop policy if exists "pubblica i tuoi mazzi" on public.public_decks;
create policy "pubblica i tuoi mazzi" on public.public_decks for insert to authenticated with check (owner = auth.uid());
drop policy if exists "modifica i tuoi mazzi" on public.public_decks;
create policy "modifica i tuoi mazzi" on public.public_decks for update to authenticated using (owner = auth.uid());
drop policy if exists "elimina i tuoi mazzi" on public.public_decks;
create policy "elimina i tuoi mazzi" on public.public_decks for delete to authenticated using (owner = auth.uid());

drop policy if exists "voti leggibili" on public.votes;
create policy "voti leggibili" on public.votes for select using (true);
drop policy if exists "vota" on public.votes;
create policy "vota" on public.votes for insert to authenticated with check (user_id = auth.uid() and not exists (select 1 from public.public_decks d where d.id = deck_id and d.owner = auth.uid()));
drop policy if exists "cambia voto" on public.votes;
create policy "cambia voto" on public.votes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "togli voto" on public.votes;
create policy "togli voto" on public.votes for delete to authenticated using (user_id = auth.uid());

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.public_decks, public.votes to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, update, delete on public.public_decks, public.votes to authenticated;

-- usata dal workflow giornaliero per tenere sveglio il progetto gratuito
create or replace function public.ping() returns text language sql stable as $$ select 'ok' $$;
grant execute on function public.ping() to anon;

-- Cancellazione del proprio account: elimina l'utente; profilo, mazzi pubblici e voti spariscono a cascata.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Collezione personale: una riga per carta + edizione + lingua + foil. Ognuno vede e modifica solo la propria.
-- "updated" (millisecondi) serve a unire le modifiche fatte su più dispositivi: vince la più recente.
-- Le righe con qty = 0 sono cancellazioni (così non ricompaiono da un altro dispositivo).
create table if not exists public.collection_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null check (char_length(key) <= 120),
  oid text not null check (char_length(oid) <= 40),
  pid text not null default '' check (char_length(pid) <= 40),
  set_code text not null default '' check (char_length(set_code) <= 10),
  cn text not null default '' check (char_length(cn) <= 12),
  lang text not null default '' check (char_length(lang) <= 5),
  foil boolean not null default false,
  qty integer not null check (qty between 0 and 9999),
  eur numeric(10, 2),
  added bigint not null default 0,
  updated bigint not null default 0,
  primary key (user_id, key)
);
alter table public.collection_items enable row level security;
drop policy if exists "leggi la tua collezione" on public.collection_items;
create policy "leggi la tua collezione" on public.collection_items for select to authenticated using (user_id = auth.uid());
drop policy if exists "aggiungi alla tua collezione" on public.collection_items;
create policy "aggiungi alla tua collezione" on public.collection_items for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "modifica la tua collezione" on public.collection_items;
create policy "modifica la tua collezione" on public.collection_items for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "togli dalla tua collezione" on public.collection_items;
create policy "togli dalla tua collezione" on public.collection_items for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.collection_items to authenticated;
