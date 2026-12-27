-- ════════════════════════════════════════════════════════════════════════════
-- Prospect’Immo — sécurité (PAS encore appliqué, à faire à l'étape 8 avec l'accord d'Adem)
-- Complément à la fermeture des inscriptions dans Supabase (Authentication → Sign In / Providers →
-- « Allow new users to sign up » désactivé) : si un compte apparaît malgré tout, il est INACTIF
-- (aucun accès aux données) jusqu'à ce que l'administrateur l'active. Les comptes existants ne changent pas.
-- ════════════════════════════════════════════════════════════════════════════
create or replace function public.creer_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profils (id, email, nom, role, actif)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'nom', split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profils) then 'collaborateur' else 'admin' end,
    not exists (select 1 from public.profils)
  )
  on conflict (id) do nothing;
  return new;
end $$;
