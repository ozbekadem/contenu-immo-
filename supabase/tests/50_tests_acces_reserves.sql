-- Sécurité : inscriptions sur liste, rappels réservés au serveur.
reset role;
do $$ begin
  assert (select count(*) from emails_autorises) = (select count(distinct lower(email)) from auth.users), 'comptes existants autorisés';
  begin
    insert into auth.users (id, email) values (gen_random_uuid(), 'pirate@exemple.be');
    raise exception 'adresse inconnue acceptée';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into auth.users (id) values (gen_random_uuid());
    raise exception 'compte sans adresse accepté';
  exception when insufficient_privilege then null;
  end;
  insert into emails_autorises (email) values ('nouvelle@exemple.be');
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'Nouvelle@exemple.be');
  assert (select role from profils where id = '00000000-0000-0000-0000-0000000000f1') = 'collaborateur', 'adresse autorisée : collaborateur';
  assert not has_function_privilege('anon', 'public.rappels_a_envoyer(timestamptz, interval)', 'execute'), 'rappels : interdits sans connexion';
  assert not has_function_privilege('authenticated', 'public.rappels_a_envoyer(timestamptz, interval)', 'execute'), 'rappels : interdits aux utilisateurs';
  assert has_function_privilege('service_role', 'public.rappels_a_envoyer(timestamptz, interval)', 'execute'), 'rappels : permis au serveur';
end $$;

-- Un collaborateur ne voit ni ne modifie la liste ; l'administrateur oui.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
do $$ begin
  assert (select count(*) from emails_autorises) = 0, 'collaborateur : ne voit pas la liste';
  begin
    insert into emails_autorises (email) values ('ami@exemple.be');
    raise exception 'collaborateur : ajout accepté';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  insert into emails_autorises (email) values ('stagiaire@exemple.be');
  assert (select count(*) from emails_autorises where email = 'stagiaire@exemple.be') = 1, 'administrateur : gère la liste';
end $$;
reset role;

-- Serveur neuf : le premier compte passe, le suivant non (annulé à la fin).
begin;
truncate auth.users cascade;
delete from emails_autorises;
do $$ begin
  insert into auth.users (id, email) values (gen_random_uuid(), 'premier@exemple.be');
  assert (select role from profils) = 'admin', 'premier compte : administrateur';
  begin
    insert into auth.users (id, email) values (gen_random_uuid(), 'second@exemple.be');
    raise exception 'second compte accepté sans autorisation';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
select '✅ Tests des accès réservés passés.';
