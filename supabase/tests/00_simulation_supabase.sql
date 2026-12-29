-- Simulation minimale de Supabase pour tester le schéma sur un PostgreSQL local :
-- schéma auth, fonction auth.uid(), rôles « anon », « authenticated » et « service_role ».
drop schema if exists auth cascade;
drop schema if exists public cascade;
create schema public;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
-- Comme Supabase : toute nouvelle fonction est ouverte à ces rôles tant qu'on ne le retire pas.
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
