-- MyPinMap : espace « Affiches publicitaires » (suivi des panneaux posés sur le terrain).
-- Ajoute UNIQUEMENT trois tables séparées des références :
--   poster_sites   : emplacements (adresse facultative, position exacte, note) ;
--   poster_events  : historique des poses et des retraits (nombre d'affiches, date) ;
--   poster_photos  : photos facultatives d'un emplacement (fichiers dans l'espace privé « photos »).
-- Une affiche n'est jamais une vente ni une location : aucune table existante n'est modifiée,
-- aucune donnée n'est supprimée, et les statistiques des références ne lisent pas ces tables.

create table public.poster_sites (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  -- adresse facultative : un terrain sans numéro, un coin de rue
  street text check (char_length(street) <= 150),
  number text check (char_length(number) <= 20),
  postal_code text check (postal_code ~ '^[0-9]{4}$'),
  localite text check (char_length(localite) <= 80),
  commune text check (char_length(commune) <= 80),
  commune_ins text check (char_length(commune_ins) <= 10),
  lat double precision not null check (lat between 49.4 and 51.6),
  lng double precision not null check (lng between 2.4 and 6.5),
  position_source text not null default 'manuel' check (position_source in ('icar', 'gps', 'manuel')),
  note text check (char_length(note) <= 500),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index poster_sites_owner_idx on public.poster_sites (owner_id);

create table public.poster_events (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  site_id uuid not null,
  kind text not null check (kind in ('pose', 'retrait')),
  qty int not null check (qty between 1 and 99),
  event_date date not null check (event_date >= date '2000-01-01'),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (site_id, owner_id) references public.poster_sites (id, owner_id) on delete cascade
);
create index poster_events_site_idx on public.poster_events (site_id, event_date);

create table public.poster_photos (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  site_id uuid not null,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes int not null check (bytes > 0 and bytes <= 12582912),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (site_id, owner_id) references public.poster_sites (id, owner_id) on delete cascade
);
create index poster_photos_site_idx on public.poster_photos (site_id);

-- ---------------------------------------------------------------- Règles d'accès : mon compte uniquement
alter table public.poster_sites enable row level security;
alter table public.poster_events enable row level security;
alter table public.poster_photos enable row level security;
revoke all on public.poster_sites, public.poster_events, public.poster_photos from anon, public;
grant select, insert, update, delete on public.poster_sites, public.poster_events, public.poster_photos to authenticated;
do $$ declare t text; begin
  foreach t in array array['poster_sites', 'poster_events', 'poster_photos'] loop
    execute format('create policy "mon compte : lecture" on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('create policy "mon compte : ajout" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
    execute format('create policy "mon compte : modification" on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
    execute format('create policy "mon compte : suppression" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Sauvegarde automatique : lecture seule, comme pour les références
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'mpm_backup') then
    grant select on public.poster_sites, public.poster_events, public.poster_photos to mpm_backup;
    create policy "sauvegarde : lecture seule" on public.poster_sites for select to mpm_backup using (true);
    create policy "sauvegarde : lecture seule" on public.poster_events for select to mpm_backup using (true);
    create policy "sauvegarde : lecture seule" on public.poster_photos for select to mpm_backup using (true);
  end if;
end $$;

-- ---------------------------------------------------------------- Cohérence : jamais moins de zéro affiche en place
create or replace function private.poster_check_count()
returns trigger language plpgsql security definer set search_path = '' as $$
declare sid uuid; n int; first_pose date; bad_date boolean;
begin
  sid := coalesce(new.site_id, old.site_id);
  if tg_op = 'DELETE' and not exists (select 1 from public.poster_sites where id = sid) then return null; end if;
  select coalesce(sum(case when kind = 'pose' then qty else -qty end), 0), min(event_date) filter (where kind = 'pose')
    into n, first_pose from public.poster_events where site_id = sid;
  if n < 0 then
    raise exception 'Vous ne pouvez pas retirer plus d’affiches qu’il n’y en a en place.' using errcode = 'P0001';
  end if;
  select exists (select 1 from public.poster_events where site_id = sid and kind = 'retrait' and (first_pose is null or event_date < first_pose))
    into bad_date;
  if bad_date then
    raise exception 'La date de retrait ne peut pas précéder la première pose.' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger poster_events_count after insert or update or delete on public.poster_events
  for each row execute function private.poster_check_count();

-- ---------------------------------------------------------------- Enregistrement en une seule opération
-- p_site : l'emplacement (créé ou mis à jour) ; p_event : une pose ou un retrait (facultatif) ;
-- p_photo : {id, mime, bytes} d'une photo déjà envoyée dans l'espace privé (facultatif).
-- Fonction « security invoker » : les règles d'accès ci-dessus s'appliquent à chaque ligne.
create or replace function public.save_poster(p_site jsonb, p_event jsonb default null, p_photo jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare sid uuid := (p_site->>'id')::uuid; d date;
begin
  if auth.uid() is null then raise exception 'Session expirée.' using errcode = '42501'; end if;
  if sid is null then raise exception 'Emplacement invalide.' using errcode = 'P0001'; end if;
  if p_site ? 'lat' then
    insert into public.poster_sites as s (id, street, number, postal_code, localite, commune, commune_ins, lat, lng, position_source, note, is_demo)
    values (sid, nullif(trim(p_site->>'street'), ''), nullif(trim(p_site->>'number'), ''), nullif(p_site->>'postal_code', ''),
            nullif(trim(p_site->>'localite'), ''), nullif(trim(p_site->>'commune'), ''), nullif(p_site->>'commune_ins', ''),
            (p_site->>'lat')::double precision, (p_site->>'lng')::double precision, coalesce(p_site->>'position_source', 'manuel'),
            nullif(trim(p_site->>'note'), ''), coalesce((p_site->>'is_demo')::boolean, false))
    on conflict (id) do update set street = excluded.street, number = excluded.number, postal_code = excluded.postal_code,
      localite = excluded.localite, commune = excluded.commune, commune_ins = excluded.commune_ins, lat = excluded.lat, lng = excluded.lng,
      position_source = excluded.position_source, note = excluded.note, updated_at = now()
    where s.owner_id = (select auth.uid());
  end if;
  if not exists (select 1 from public.poster_sites where id = sid) then
    raise exception 'Emplacement introuvable.' using errcode = 'P0001';
  end if;
  if p_event is not null then
    d := (p_event->>'event_date')::date;
    if d is null or d > (now() at time zone 'Europe/Brussels')::date + 1 then
      raise exception 'Indiquez une date qui n’est pas dans le futur.' using errcode = 'P0001';
    end if;
    insert into public.poster_events (id, site_id, kind, qty, event_date, is_demo)
    values ((p_event->>'id')::uuid, sid, p_event->>'kind', (p_event->>'qty')::int, d, coalesce((p_site->>'is_demo')::boolean, false))
    on conflict (id) do nothing; -- renvoi après une coupure réseau : pas de doublon
  end if;
  if p_photo is not null then
    insert into public.poster_photos (id, site_id, mime, bytes, is_demo)
    values ((p_photo->>'id')::uuid, sid, p_photo->>'mime', (p_photo->>'bytes')::int, coalesce((p_site->>'is_demo')::boolean, false))
    on conflict (id) do nothing;
  end if;
  update public.poster_sites set updated_at = now() where id = sid;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;
revoke execute on function public.save_poster(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_poster(jsonb, jsonb, jsonb) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'mpm_backup') then
    revoke execute on function public.save_poster(jsonb, jsonb, jsonb) from mpm_backup;
  end if;
end $$;
