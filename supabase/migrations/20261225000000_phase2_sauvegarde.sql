-- MyPinMap phase 2 : sauvegarde automatique.
-- Ajoute UNIQUEMENT :
--   1) un rôle technique « mpm_backup » en LECTURE SEULE sur les données et les photos (utilisé par la tâche de nuit) ;
--   2) un journal des sauvegardes (private.backup_runs), que ce rôle ne peut alimenter que par une fonction contrôlée ;
--   3) les fonctions de lecture de l'état pour l'écran Réglages (propriétaire uniquement).
-- Aucune table existante n'est modifiée, aucune donnée n'est supprimée.

-- ---------------------------------------------------------------- Rôle de sauvegarde (lecture seule)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mpm_backup') then
    create role mpm_backup nologin noinherit;
  end if;
end $$;
-- Permet à l'API (PostgREST / Storage) d'agir sous ce rôle quand un jeton « role: mpm_backup » est présenté
grant mpm_backup to authenticator;

grant usage on schema public to mpm_backup;
grant select on public.addresses, public.units, public.transactions, public.photos to mpm_backup;
do $$ declare t text; begin
  foreach t in array array['addresses', 'units', 'transactions', 'photos'] loop
    execute format('create policy "sauvegarde : lecture seule" on public.%I for select to mpm_backup using (true)', t);
  end loop;
end $$;

-- Photos : lecture seule de l'espace privé « photos »
grant usage on schema storage to mpm_backup;
grant select on storage.objects, storage.buckets to mpm_backup;
create policy "photos : lecture par la sauvegarde" on storage.objects for select to mpm_backup
  using (bucket_id = 'photos');
create policy "photos : espace visible par la sauvegarde" on storage.buckets for select to mpm_backup
  using (id = 'photos');

-- Les fonctions d'écriture existantes ne sont pas accessibles à ce rôle
revoke execute on function public.save_reference(jsonb, jsonb, jsonb, jsonb) from mpm_backup;
revoke execute on function public.delete_transactions(uuid[]) from mpm_backup;

-- ---------------------------------------------------------------- Journal des sauvegardes
create table private.backup_runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('sauvegarde', 'test_restauration')),
  ok boolean not null,
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  snapshot text check (snapshot ~ '^[0-9a-f]{8,64}$'),
  versions int check (versions between 0 and 100000),
  photos int check (photos between 0 and 10000000),
  photos_transferred int check (photos_transferred between 0 and 10000000),
  bytes_transferred bigint check (bytes_transferred >= 0),
  bytes_total bigint check (bytes_total >= 0),
  transactions int check (transactions >= 0),
  message text check (char_length(message) <= 500)
);
create index backup_runs_kind_idx on private.backup_runs (kind, finished_at desc);
revoke all on private.backup_runs from public, anon, authenticated, mpm_backup;

-- Écriture d'une ligne du journal : seule écriture permise au rôle de sauvegarde, et seulement ici.
create or replace function public.backup_record(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Journal : format invalide.' using errcode = '22023'; end if;
  insert into private.backup_runs (kind, ok, started_at, snapshot, versions, photos, photos_transferred,
                                   bytes_transferred, bytes_total, transactions, message)
  values (p->>'kind', (p->>'ok')::boolean, (p->>'started_at')::timestamptz, p->>'snapshot', (p->>'versions')::int,
          (p->>'photos')::int, (p->>'photos_transferred')::int, (p->>'bytes_transferred')::bigint,
          (p->>'bytes_total')::bigint, (p->>'transactions')::int, left(p->>'message', 500));
  -- Le journal garde 400 jours
  delete from private.backup_runs where finished_at < now() - interval '400 days';
end $$;
revoke execute on function public.backup_record(jsonb) from public, anon, authenticated;
grant execute on function public.backup_record(jsonb) to mpm_backup;

-- Liste des fichiers photos (nom, taille, empreinte, date) : sert à ne transférer que les photos nouvelles ou modifiées
create or replace function public.backup_photo_objects()
returns table (name text, size bigint, etag text, updated_at timestamptz, mimetype text)
language sql stable security invoker set search_path = '' as $$
  select o.name, (o.metadata->>'size')::bigint, trim(both '"' from o.metadata->>'eTag'), o.updated_at, o.metadata->>'mimetype'
  from storage.objects o where o.bucket_id = 'photos' order by o.name
$$;
revoke execute on function public.backup_photo_objects() from public, anon, authenticated;
grant execute on function public.backup_photo_objects() to mpm_backup;

-- Schéma de la base (migrations appliquées) : rend chaque sauvegarde restaurable sans autre source
create or replace function public.backup_schema()
returns table (version text, name text, statements text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return; end if;
  return query execute 'select version::text, name::text, statements from supabase_migrations.schema_migrations order by version';
end $$;
revoke execute on function public.backup_schema() from public, anon, authenticated;
grant execute on function public.backup_schema() to mpm_backup;

-- Veille : dernière sauvegarde et dernier test réussis (pour l'alerte « aucune sauvegarde »)
create or replace function public.backup_watch()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'last_success', (select max(finished_at) from private.backup_runs where kind = 'sauvegarde' and ok),
    'last_test_success', (select max(finished_at) from private.backup_runs where kind = 'test_restauration' and ok),
    'runs', (select count(*) from private.backup_runs), 'now', now())
$$;
revoke execute on function public.backup_watch() from public, anon, authenticated;
grant execute on function public.backup_watch() to mpm_backup;

-- ---------------------------------------------------------------- État affiché dans les Réglages (propriétaire seulement)
create or replace function public.backup_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner uuid; r jsonb;
begin
  select id into owner from auth.users order by created_at, id limit 1;
  if auth.uid() is null or auth.uid() is distinct from owner then return null; end if;
  select jsonb_build_object(
    'activated', exists (select 1 from private.backup_runs),
    'now', now(),
    'last_success', (select to_jsonb(b) - 'id' from private.backup_runs b where kind = 'sauvegarde' and ok order by finished_at desc limit 1),
    'last_run', (select to_jsonb(b) - 'id' from private.backup_runs b where kind = 'sauvegarde' order by finished_at desc limit 1),
    'last_test', (select to_jsonb(b) - 'id' from private.backup_runs b where kind = 'test_restauration' order by finished_at desc limit 1),
    'last_test_success', (select max(finished_at) from private.backup_runs where kind = 'test_restauration' and ok),
    'history', coalesce((select jsonb_agg(x order by x.finished_at desc) from (
        select kind, ok, finished_at, snapshot, photos_transferred, bytes_transferred, message
        from private.backup_runs order by finished_at desc limit 8) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke execute on function public.backup_status() from public, anon, mpm_backup;
grant execute on function public.backup_status() to authenticated;
