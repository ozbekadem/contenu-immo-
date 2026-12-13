-- MyPinMap : schéma, règles d'accès (RLS), espace photos privé, compte unique.
-- Toutes les données appartiennent au compte connecté (owner_id = auth.uid()).
-- Personne d'autre (visiteur déconnecté ou autre compte) ne peut lire ni modifier quoi que ce soit.

-- ---------------------------------------------------------------- Compte unique
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.settings (
  id boolean primary key default true check (id),
  max_accounts int not null default 1 check (max_accounts between 1 and 5)
);
insert into private.settings default values;

-- Refuse toute création de compte au-delà du nombre autorisé (1 par défaut),
-- y compris si les inscriptions publiques étaient réactivées par erreur dans le tableau de bord.
create or replace function private.enforce_single_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; maxn int;
begin
  select max_accounts into maxn from private.settings;
  select count(*) into n from auth.users;
  if n >= coalesce(maxn, 1) then
    raise exception 'MyPinMap : création de compte refusée (compte unique).' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.enforce_single_account() from public, anon, authenticated;

create trigger mypinmap_single_account
  before insert on auth.users
  for each row execute function private.enforce_single_account();

-- ---------------------------------------------------------------- Tables
create table public.addresses (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  street text not null check (char_length(street) between 1 and 150),
  number text check (char_length(number) <= 20),
  postal_code text not null check (postal_code ~ '^[0-9]{4}$'),
  localite text not null check (char_length(localite) between 1 and 80),
  commune text not null check (char_length(commune) between 1 and 80),
  commune_ins text check (char_length(commune_ins) <= 10),
  lat double precision not null check (lat between 49.4 and 51.6),
  lng double precision not null check (lng between 2.4 and 6.5),
  position_source text not null default 'icar' check (position_source in ('icar', 'manuel')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.units (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  address_id uuid not null,
  label text check (char_length(label) <= 60),
  property_type text not null check (property_type in
    ('maison','appartement','studio','immeuble','commerce','entrepot','terrain','garage','autre')),
  bedrooms int check (bedrooms between 0 and 50),
  living_area numeric check (living_area between 1 and 100000),
  land_area numeric check (land_area between 1 and 10000000),
  -- trois états : null = inconnu, 0 = non, 1 = oui
  garden smallint check (garden in (0, 1)),
  terrace smallint check (terrace in (0, 1)),
  parking smallint check (parking in (0, 1)),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  -- une unité ne peut dépendre que d'une adresse du même compte
  foreign key (address_id, owner_id) references public.addresses (id, owner_id) on delete cascade
);
create index units_address_idx on public.units (address_id);

create table public.photos (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes int not null check (bytes > 0 and bytes <= 12582912),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.transactions (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  unit_id uuid not null,
  kind text not null check (kind in ('vente', 'location')),
  tx_date date not null check (tx_date >= date '1950-01-01'),
  price numeric check (price between 1 and 100000000),
  asking_price numeric check (asking_price between 1 and 100000000),
  rent numeric check (rent between 1 and 1000000),
  charges numeric check (charges between 0 and 100000),
  asking_rent numeric check (asking_rent between 1 and 1000000),
  condition text check (condition in ('neuf','renove','bon','a_rafraichir','a_renover','a_demolir')),
  peb text check (peb in ('A++','A+','A','B','C','D','E','F','G')),
  notes text check (char_length(notes) <= 5000),
  photo_id uuid,
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- une vente a un prix obtenu, une location un loyer hors charges
  check ((kind = 'vente' and price is not null and rent is null and charges is null and asking_rent is null)
      or (kind = 'location' and rent is not null and price is null and asking_price is null)),
  foreign key (unit_id, owner_id) references public.units (id, owner_id) on delete cascade,
  foreign key (photo_id, owner_id) references public.photos (id, owner_id) on delete set null (photo_id)
);
create index transactions_unit_idx on public.transactions (unit_id);
create index transactions_photo_idx on public.transactions (photo_id);

-- Indique si une transaction a des notes, sans transmettre les notes elles-mêmes dans la liste
create or replace function public.has_notes(t public.transactions)
returns boolean language sql stable set search_path = '' as $$ select t.notes is not null $$;

-- Horodatage et intégrité : propriétaire, adresse et unité d'origine ne changent jamais
create or replace function private.guard_row()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id then
      raise exception 'Propriétaire non modifiable.' using errcode = '42501';
    end if;
    -- (tests imbriqués : PL/pgSQL n'évalue pas « and » en court-circuit)
    if tg_table_name = 'units' then
      if new.address_id is distinct from old.address_id then
        raise exception 'Cette unité appartient à une autre adresse.' using errcode = 'P0001';
      end if;
    elsif tg_table_name = 'transactions' then
      if new.unit_id is distinct from old.unit_id then
        raise exception 'Cette transaction appartient à une autre unité.' using errcode = 'P0001';
      end if;
    end if;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger guard before insert or update on public.addresses for each row execute function private.guard_row();
create trigger guard before insert or update on public.units for each row execute function private.guard_row();
create trigger guard before insert or update on public.transactions for each row execute function private.guard_row();

-- ---------------------------------------------------------------- Règles d'accès
alter table public.addresses enable row level security;
alter table public.units enable row level security;
alter table public.transactions enable row level security;
alter table public.photos enable row level security;

revoke all on public.addresses, public.units, public.transactions, public.photos from anon, public;
grant select, insert, update, delete on public.addresses, public.units, public.transactions, public.photos to authenticated;
revoke execute on function public.has_notes(public.transactions) from anon, public;
grant execute on function public.has_notes(public.transactions) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['addresses', 'units', 'transactions', 'photos'] loop
    execute format('create policy "lecture : mon compte" on public.%I for select to authenticated using ((select auth.uid()) = owner_id)', t);
    execute format('create policy "ajout : mon compte" on public.%I for insert to authenticated with check ((select auth.uid()) = owner_id)', t);
    execute format('create policy "modification : mon compte" on public.%I for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', t);
    execute format('create policy "suppression : mon compte" on public.%I for delete to authenticated using ((select auth.uid()) = owner_id)', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- Enregistrement atomique et idempotent
-- Les identifiants sont générés par l'appareil : renvoyer la même fiche (réseau coupé puis
-- « Réessayer ») met à jour les mêmes lignes au lieu d'en créer de nouvelles.
-- Une relocation est une nouvelle transaction sur la même unité : l'historique est conservé.
create or replace function public.save_reference(p_address jsonb, p_unit jsonb, p_tx jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  a public.addresses; u public.units; t public.transactions;
  v uuid;
begin
  if uid is null then raise exception 'Non connecté.' using errcode = '42501'; end if;
  a := jsonb_populate_record(null::public.addresses, p_address);
  u := jsonb_populate_record(null::public.units, p_unit);

  select address_id into v from public.units where id = u.id;
  if found and v <> a.id then
    return jsonb_build_object('error', 'Cette unité appartient à une autre adresse.');
  end if;

  insert into public.addresses (id, owner_id, street, number, postal_code, localite, commune, commune_ins, lat, lng, position_source, is_demo)
  values (a.id, uid, a.street, a.number, a.postal_code, a.localite, a.commune, a.commune_ins, a.lat, a.lng,
          coalesce(a.position_source, 'icar'), coalesce(a.is_demo, false))
  on conflict (id) do update set street = excluded.street, number = excluded.number, postal_code = excluded.postal_code,
    localite = excluded.localite, commune = excluded.commune, commune_ins = excluded.commune_ins,
    lat = excluded.lat, lng = excluded.lng, position_source = excluded.position_source;

  insert into public.units (id, owner_id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, is_demo)
  values (u.id, uid, a.id, u.label, u.property_type, u.bedrooms, u.living_area, u.land_area, u.garden, u.terrace, u.parking, coalesce(u.is_demo, false))
  on conflict (id) do update set label = excluded.label, property_type = excluded.property_type, bedrooms = excluded.bedrooms,
    living_area = excluded.living_area, land_area = excluded.land_area, garden = excluded.garden,
    terrace = excluded.terrace, parking = excluded.parking;

  if p_tx is not null then
    t := jsonb_populate_record(null::public.transactions, p_tx);
    select unit_id into v from public.transactions where id = t.id;
    if found and v <> u.id then
      raise exception 'Cette transaction appartient à une autre unité.' using errcode = 'P0001';
    end if;
    if t.tx_date > current_date + 1 then
      raise exception 'La date de transaction ne peut pas être dans le futur.' using errcode = 'P0001';
    end if;
    insert into public.transactions (id, owner_id, unit_id, kind, tx_date, price, asking_price, rent, charges, asking_rent,
      condition, peb, notes, photo_id, is_demo)
    values (t.id, uid, u.id, t.kind, t.tx_date, t.price, t.asking_price, t.rent, t.charges, t.asking_rent,
      t.condition, t.peb, t.notes, t.photo_id, coalesce(t.is_demo, false))
    on conflict (id) do update set kind = excluded.kind, tx_date = excluded.tx_date, price = excluded.price,
      asking_price = excluded.asking_price, rent = excluded.rent, charges = excluded.charges, asking_rent = excluded.asking_rent,
      condition = excluded.condition, peb = excluded.peb, notes = excluded.notes, photo_id = excluded.photo_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.save_reference(jsonb, jsonb, jsonb) from anon, public;
grant execute on function public.save_reference(jsonb, jsonb, jsonb) to authenticated;

-- Suppression définitive d'une transaction (depuis les archives). Retire aussi l'unité et l'adresse
-- devenues vides, et renvoie les photos qui ne servent plus (à effacer de l'espace photos).
create or replace function public.delete_transactions(p_ids uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare n int; photo_ids uuid[]; unit_ids uuid[];
begin
  if auth.uid() is null then raise exception 'Non connecté.' using errcode = '42501'; end if;
  select array_agg(distinct photo_id) filter (where photo_id is not null), array_agg(distinct unit_id)
    into photo_ids, unit_ids from public.transactions where id = any(p_ids);
  delete from public.transactions where id = any(p_ids);
  get diagnostics n = row_count;
  with gone as (
    delete from public.units u where u.id = any(coalesce(unit_ids, '{}'))
      and not exists (select 1 from public.transactions t where t.unit_id = u.id)
    returning address_id)
  delete from public.addresses a where a.id in (select address_id from gone)
    and not exists (select 1 from public.units u where u.address_id = a.id);
  delete from public.photos p where p.id = any(coalesce(photo_ids, '{}'))
    and not exists (select 1 from public.transactions t where t.photo_id = p.id);
  return jsonb_build_object('deleted', n, 'photos',
    coalesce((select jsonb_agg(x) from unnest(photo_ids) x where not exists (select 1 from public.photos p where p.id = x)), '[]'::jsonb));
end $$;
revoke execute on function public.delete_transactions(uuid[]) from anon, public;
grant execute on function public.delete_transactions(uuid[]) to authenticated;

-- ---------------------------------------------------------------- Espace photos privé
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 12582912, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Chaque photo est rangée dans un dossier au nom du compte : <id du compte>/<id de la photo>
create policy "photos : lecture mon compte" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos : ajout mon compte" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos : modification mon compte" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos : suppression mon compte" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
