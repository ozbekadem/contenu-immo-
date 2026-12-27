-- Étape 7 : récapitulatif 8 h 30, relance à heure précise, rappel 17 h 30, rendez-vous 30 min avant.
reset role;
delete from notifications_envoyees;
delete from enregistrements;
delete from abonnements_push;
delete from preferences_notifications;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a7', 'adem7@exemple.be');
insert into abonnements_push (endpoint, user_id, p256dh, auth) values ('https://push.exemple/a7', '00000000-0000-0000-0000-0000000000a7', 'k', 'a');
-- Lundi 11 janvier 2027 (heure d'hiver : Bruxelles = UTC+1)
insert into enregistrements (entite, id, donnees, created_by) values
  ('biens', 'b7000000-0000-0000-0000-000000000001', '{"adresse":{"rue":"Rue du Test","numero":"1","ville":"Charleroi"}}', '00000000-0000-0000-0000-0000000000a7'),
  -- en retard (vendredi), sans heure précise
  ('pistes', 'a7000000-0000-0000-0000-000000000001', '{"categorie":"maison_vide","statut":"en_cours","bienId":"b7000000-0000-0000-0000-000000000001","prochaineRelanceAt":"2027-01-08T08:00:00.000Z","prochaineAction":"appeler"}', '00000000-0000-0000-0000-0000000000a7'),
  -- aujourd'hui à 10 h précises
  ('pistes', 'a7000000-0000-0000-0000-000000000002', '{"categorie":"maison_vide","statut":"en_cours","bienId":"b7000000-0000-0000-0000-000000000001","prochaineRelanceAt":"2027-01-11T09:00:00.000Z","relanceHeure":true,"prochaineAction":"appeler"}', '00000000-0000-0000-0000-0000000000a7'),
  -- aujourd'hui, sans heure précise (pas de notification individuelle)
  ('pistes', 'a7000000-0000-0000-0000-000000000003', '{"categorie":"maison_vide","statut":"en_cours","bienId":"b7000000-0000-0000-0000-000000000001","prochaineRelanceAt":"2027-01-11T08:00:00.000Z","prochaineAction":"appeler"}', '00000000-0000-0000-0000-0000000000a7'),
  -- annonce : appel plus tard, vérification aujourd'hui
  ('pistes', 'a7000000-0000-0000-0000-000000000004', '{"categorie":"annonce","statut":"en_cours","bienId":"b7000000-0000-0000-0000-000000000001","prochaineRelanceAt":"2027-01-25T08:00:00.000Z","prochaineAction":"appeler","veilleProchaine":"2027-01-11T08:00:00.000Z"}', '00000000-0000-0000-0000-0000000000a7'),
  -- clôturé : ignoré
  ('pistes', 'a7000000-0000-0000-0000-000000000005', '{"categorie":"maison_vide","statut":"perdu","cloture":{"motif":"abandonne"},"bienId":"b7000000-0000-0000-0000-000000000001","prochaineRelanceAt":null}', '00000000-0000-0000-0000-0000000000a7'),
  -- relance oubliée depuis 75 jours : toujours comptée
  ('contacts', 'c7000000-0000-0000-0000-000000000001', '{"nom":"Oublié","prochaineRelanceAt":"2026-10-28T08:00:00.000Z"}', '00000000-0000-0000-0000-0000000000a7'),
  -- « Ne plus contacter » : jamais
  ('contacts', 'c7000000-0000-0000-0000-000000000002', '{"nom":"Opposé","nePasContacter":true,"prochaineRelanceAt":"2027-01-11T09:00:00.000Z","relanceHeure":true}', '00000000-0000-0000-0000-0000000000a7'),
  ('evenements', 'e7000000-0000-0000-0000-000000000001', '{"titre":"Visite Rue du Test","debut":"2027-01-11T14:00:00.000Z","journee":false}', '00000000-0000-0000-0000-0000000000a7');

do $$
declare r record; n int;
begin
  -- 8 h 30 : un seul récapitulatif
  select count(*) into n from rappels_a_envoyer('2027-01-11 07:31:00+00');
  assert n = 1, format('8 h 30 : 1 notification attendue, %s reçue(s)', n);
  select * into r from rappels_a_envoyer('2027-01-11 07:31:00+00');
  assert r.cle = 'matin:2027-01-11', r.cle;
  assert r.titre = 'Bonjour ! 2 en retard, 2 aujourd’hui, 1 annonce à vérifier, 1 rendez-vous', r.titre;
  -- 10 h : seule la relance à heure précise
  select count(*) into n from rappels_a_envoyer('2027-01-11 09:01:00+00');
  assert n = 1, format('10 h : 1 notification attendue, %s', n);
  select * into r from rappels_a_envoyer('2027-01-11 09:01:00+00');
  assert r.cle like 'relance:pistes:a7000000-0000-0000-0000-000000000002%', r.cle;
  -- 14 h 30 : rendez-vous à 15 h
  select * into r from rappels_a_envoyer('2027-01-11 13:31:00+00');
  assert r.titre = '📅 Visite Rue du Test à 15h00', r.titre;
  -- 17 h 30 : désactivé par défaut
  select count(*) into n from rappels_a_envoyer('2027-01-11 16:31:00+00');
  assert n = 0, 'rappel du soir désactivé par défaut';
end $$;

insert into preferences_notifications (user_id, rappel_soir) values ('00000000-0000-0000-0000-0000000000a7', true);
do $$
declare r record;
begin
  select * into r from rappels_a_envoyer('2027-01-11 16:31:00+00');
  assert r.cle = 'soir:2027-01-11' and r.titre = 'Il reste 5 prospects à traiter', coalesce(r.titre, 'aucune');
end $$;

-- Une notification envoyée (vue ou ignorée) ne traite rien : le compte du soir reste le même
insert into notifications_envoyees (user_id, cle) values ('00000000-0000-0000-0000-0000000000a7', 'matin:2027-01-11');
do $$ begin
  assert (select titre from rappels_a_envoyer('2027-01-11 16:31:00+00')) = 'Il reste 5 prospects à traiter';
end $$;
-- Prospects réellement traités (échéances déplacées à demain) : le compte baisse
update enregistrements set donnees = jsonb_set(donnees, '{prochaineRelanceAt}', '"2027-01-12T08:00:00.000Z"') where id in ('a7000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000002');
do $$ begin
  assert (select titre from rappels_a_envoyer('2027-01-11 16:31:00+00')) = 'Il reste 3 prospects à traiter', (select titre from rappels_a_envoyer('2027-01-11 16:31:00+00'));
end $$;
-- Week-end : rien (sauf réglage)
do $$ begin
  assert (select count(*) from rappels_a_envoyer('2027-01-16 07:31:00+00')) = 0, 'samedi : rien';
end $$;

-- ── Bouton « test dans 2 minutes » ──────────────────────────────────────────
do $t$
declare u uuid := (select id from profils where actif order by id limit 1); n int;
begin
  insert into tests_notification(user_id, envoyer_at, cree_at) values (u, now() + interval '2 minutes', now());
  select count(*) into n from rappels_a_envoyer(now()) r where r.cle like 'test:%';
  if n <> 0 then raise exception 'test envoyé trop tôt (%)', n; end if;
  select count(*) into n from rappels_a_envoyer(now() + interval '2 minutes 30 seconds') r where r.cle like 'test:%' and r.user_id = u;
  if n <> 1 then raise exception 'test non envoyé après 2 min (%)', n; end if;
  insert into notifications_envoyees(user_id, cle) select r.user_id, r.cle from rappels_a_envoyer(now() + interval '3 minutes') r where r.cle like 'test:%';
  select count(*) into n from rappels_a_envoyer(now() + interval '4 minutes') r where r.cle like 'test:%';
  if n <> 0 then raise exception 'test envoyé deux fois (%)', n; end if;
  delete from tests_notification;
  raise notice 'OK : test dans 2 minutes envoyé une seule fois, au bon moment';
end $t$;
