-- Sécurité : un compte créé après le premier est inactif (aucun accès) jusqu'à son activation.
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000ff', 'inconnu@exemple.be');
do $$ begin
  assert (select actif from profils where email = 'inconnu@exemple.be') = false, 'nouveau compte : inactif';
  assert (select actif from profils where role = 'admin' order by created_at limit 1) = true, 'l’administrateur reste actif';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ff', false);
do $$ begin
  assert (select count(*) from enregistrements) = 0, 'compte inactif : ne voit aucune fiche';
  assert not public.est_membre(), 'compte inactif : pas membre';
end $$;
reset role;
