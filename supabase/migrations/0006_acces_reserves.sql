-- ════════════════════════════════════════════════════════════════════════════
-- Prospect’Immo — sécurité : inscriptions sur liste et rappels réservés au serveur
-- DÉJÀ appliqué en production le 26 et le 28/12/2026 (indépendant de 0004 et 0005).
-- Ré-exécutable sans risque.
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Seules les adresses de cette liste peuvent recevoir un compte, y compris depuis
--    l'écran Supabase « Add user ». Liste gérée par l'administrateur, en minuscules.
create table if not exists public.emails_autorises (
  email text primary key check (email = lower(trim(email)) and email <> ''),
  created_at timestamptz not null default now()
);
alter table public.emails_autorises enable row level security;
revoke all on public.emails_autorises from public, anon, authenticated;
grant select, insert, delete on public.emails_autorises to authenticated;
drop policy if exists emails_autorises_admin on public.emails_autorises;
create policy emails_autorises_admin on public.emails_autorises
  for all to authenticated using (public.est_admin()) with check (public.est_admin());

-- Première installation de la liste : les comptes existants restent autorisés.
-- (Liste déjà remplie : on n'y remet pas une adresse que l'administrateur a retirée.)
insert into public.emails_autorises (email)
select distinct lower(trim(email)) from auth.users
where coalesce(trim(email), '') <> '' and not exists (select 1 from public.emails_autorises)
on conflict do nothing;

create or replace function public.verifier_inscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serveur neuf (aucun compte, liste vide) : le premier compte est l'administrateur.
  if coalesce(trim(new.email), '') <> ''
     and not exists (select 1 from public.emails_autorises)
     and not exists (select 1 from auth.users) then
    insert into public.emails_autorises (email) values (lower(trim(new.email)));
    return new;
  end if;
  if not exists (select 1 from public.emails_autorises where email = lower(trim(new.email))) then
    raise exception 'Adresse non autorisée' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.verifier_inscription() from public, anon, authenticated;

drop trigger if exists verifier_inscription on auth.users;
create trigger verifier_inscription before insert on auth.users
  for each row execute function public.verifier_inscription();

-- 2. Les rappels contiennent des noms, téléphones et adresses : serveur uniquement.
--    Supabase donne aussi l'accès au rôle « anon » (sans connexion) : il faut le retirer
--    explicitement, ce que 0003 et 0004 ne faisaient pas.
revoke all on function public.rappels_a_envoyer(timestamptz, interval) from public, anon, authenticated;
grant execute on function public.rappels_a_envoyer(timestamptz, interval) to service_role;
