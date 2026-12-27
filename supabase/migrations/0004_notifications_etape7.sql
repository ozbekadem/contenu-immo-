-- ════════════════════════════════════════════════════════════════════════════
-- Prospect’Immo — étape 7 : notifications (version de test, PAS encore appliqué en production)
-- Trois systèmes réglables + rendez-vous :
--   • matin  : récapitulatif quotidien (8 h 30 par défaut, heure de Bruxelles) ;
--   • relance: notification individuelle UNIQUEMENT pour une relance à heure précise ;
--   • soir   : rappel facultatif (17 h 30) s'il reste des prospects à traiter ;
--   • rdv    : N minutes avant un rendez-vous (30 par défaut).
-- Une notification vue ou ignorée ne traite jamais un prospect : le compte ne baisse que
-- lorsque l'échéance a été déplacée (résultat, report) ou le dossier clôturé.
-- Ne modifie aucune donnée : ajoute 3 réglages et remplace la fonction de calcul.
-- Ré-exécutable sans risque.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.preferences_notifications add column if not exists rdv boolean not null default true;
alter table public.preferences_notifications add column if not exists rappel_soir boolean not null default false;
alter table public.preferences_notifications add column if not exists heure_soir time not null default '17:30';

-- Bouton « Recevoir une notification de test dans 2 minutes » : l'app programme un test,
-- la planification (toutes les minutes) l'envoie par le serveur, application fermée.
create table if not exists public.tests_notification (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  envoyer_at timestamptz not null,
  cree_at timestamptz not null default now()
);
alter table public.tests_notification enable row level security;
drop policy if exists "tests_notification: les miens" on public.tests_notification;
create policy "tests_notification: les miens" on public.tests_notification for select using (user_id = auth.uid());

create or replace function public.programmer_test_notification(p_delai_secondes int default 120)
returns timestamptz language plpgsql security definer set search_path = public as $f$
declare quand timestamptz := now() + make_interval(secs => greatest(0, least(p_delai_secondes, 600)));
begin
  if auth.uid() is null or not exists (select 1 from profils where id = auth.uid() and actif) then
    raise exception 'Compte actif requis';
  end if;
  -- au plus 5 tests par heure, pour éviter les abus
  if (select count(*) from tests_notification where user_id = auth.uid() and cree_at > now() - interval '1 hour') >= 5 then
    raise exception 'Trop de tests : réessaie dans une heure';
  end if;
  insert into tests_notification(user_id, envoyer_at) values (auth.uid(), quand);
  return quand;
end $f$;
revoke all on function public.programmer_test_notification(int) from public;
grant execute on function public.programmer_test_notification(int) to authenticated;

create or replace function public.rappels_a_envoyer(p_maintenant timestamptz default now(), p_fenetre interval default interval '10 minutes')
returns table (user_id uuid, cle text, titre text, corps text, url text)
language sql stable security definer set search_path = public as $$
  with horloge as (
    select (p_maintenant at time zone 'Europe/Brussels') as local,
           (date_trunc('day', p_maintenant at time zone 'Europe/Brussels') at time zone 'Europe/Brussels') as debut,
           ((date_trunc('day', p_maintenant at time zone 'Europe/Brussels') + interval '1 day') at time zone 'Europe/Brussels') as fin,
           to_char(p_maintenant at time zone 'Europe/Brussels', 'YYYY-MM-DD') as jour,
           extract(isodow from p_maintenant at time zone 'Europe/Brussels') as isodow
  ),
  prefs as (
    select p.id as user_id,
           coalesce(n.relances, true) as relances,
           coalesce(n.rdv, true) as rdv,
           coalesce(n.rdv_minutes, 30) as rdv_minutes,
           coalesce(n.resume_matin, true) as resume_matin,
           coalesce(n.heure_matin, '08:30') as heure_matin,
           coalesce(n.rappel_soir, false) as rappel_soir,
           coalesce(n.heure_soir, '17:30') as heure_soir,
           coalesce(n.week_end, false) as week_end
    from profils p
    left join preferences_notifications n on n.user_id = p.id
    where p.actif and exists (select 1 from abonnements_push a where a.user_id = p.id)
  ),
  fiches as (
    select e.entite, e.id, e.donnees as d, coalesce((e.donnees->>'collaborateurId')::uuid, e.created_by) as pour, e.created_by as cree_par
    from enregistrements e
    where e.entite in ('contacts', 'pistes', 'evenements') and e.donnees->>'archivedAt' is null
  ),
  contacts as (
    select f.* from fiches f where f.entite = 'contacts'
  ),
  pistes_en_cours as (
    select f.id, f.d, coalesce((f.d->>'collaborateurId')::uuid, (pr.d->>'collaborateurId')::uuid, f.cree_par) as pour, pr.id as proprio_id, pr.d as proprio
    from fiches f
    left join contacts pr on pr.id::text = f.d->>'contactId'
    where f.entite = 'pistes'
      and coalesce(f.d->>'statut', '') not in ('gagne', 'perdu')
      and (f.d->'cloture' is null or jsonb_typeof(f.d->'cloture') = 'null')
      and coalesce((pr.d->>'nePasContacter')::boolean, false) = false
  ),
  -- Tout ce qui reste à traiter (même règle que l'accueil) : une ligne par échéance.
  echeances as (
    select p.pour, case when p.d->>'prochaineRelanceAt' is null then '-infinity'::timestamptz else (p.d->>'prochaineRelanceAt')::timestamptz end as quand, 'relance' as genre
    from pistes_en_cours p
    union all
    select c.pour, (c.d->>'prochaineRelanceAt')::timestamptz, 'relance'
    from contacts c
    where coalesce((c.d->>'nePasContacter')::boolean, false) = false and c.d->>'prochaineRelanceAt' is not null
    union all
    select p.pour, (p.d->>'veilleProchaine')::timestamptz, 'verification'
    from pistes_en_cours p
    where p.d->>'categorie' = 'annonce' and coalesce(p.d->>'prochaineAction', '') <> 'verifier_annonce' and p.d->>'veilleProchaine' is not null
  ),
  comptes as (
    select pr.user_id,
           count(*) filter (where e.genre = 'relance' and e.quand < h.debut) as retard,
           count(*) filter (where e.genre = 'relance' and e.quand >= h.debut and e.quand < h.fin) as aujourdhui,
           count(*) filter (where e.genre = 'verification' and e.quand < h.fin) as verifications
    from prefs pr cross join horloge h
    left join echeances e on e.pour = pr.user_id
    group by pr.user_id
  ),
  rdv_jour as (
    select f.pour, count(*) as n from fiches f, horloge h
    where f.entite = 'evenements' and (f.d->>'debut')::timestamptz >= h.debut and (f.d->>'debut')::timestamptz < h.fin
    group by f.pour
  ),
  relances_heure as (
    select c.pour, 'relance:contacts:' || c.id || ':' || (c.d->>'prochaineRelanceAt') as cle,
           '📞 Relancer ' || nom_contact(c.d) as titre,
           coalesce('Téléphone : ' || (c.d->'telephones'->0->>'numero'), 'Prévue maintenant') as corps,
           '/contacts/' || c.id as url,
           (c.d->>'prochaineRelanceAt')::timestamptz as quand
    from contacts c
    where coalesce((c.d->>'nePasContacter')::boolean, false) = false
      and coalesce((c.d->>'relanceHeure')::boolean, false) and c.d->>'prochaineRelanceAt' is not null
    union all
    select p.pour, 'relance:pistes:' || p.id || ':' || (p.d->>'prochaineRelanceAt'),
           '📞 ' || case p.d->>'categorie' when 'maison_vide' then 'Maison vide' else 'Annonce' end || ' – ' || coalesce(adresse_bien(b.donnees), 'bien'),
           case when p.proprio_id is null then 'Propriétaire encore inconnu' else 'Appeler ' || nom_contact(p.proprio) end || coalesce(' · ' || (p.d->>'alerte'), ''),
           '/pistes/' || p.id,
           (p.d->>'prochaineRelanceAt')::timestamptz
    from pistes_en_cours p
    left join enregistrements b on b.entite = 'biens' and b.id::text = p.d->>'bienId'
    where coalesce((p.d->>'relanceHeure')::boolean, false) and p.d->>'prochaineRelanceAt' is not null
  ),
  rdv as (
    select f.pour, 'rdv:' || f.id || ':' || (f.d->>'debut') as cle,
           '📅 ' || coalesce(nullif(f.d->>'titre', ''), 'Rendez-vous') || ' à ' || to_char((f.d->>'debut')::timestamptz at time zone 'Europe/Brussels', 'HH24"h"MI') as titre,
           coalesce(nullif(f.d->>'lieu', ''), 'Rendez-vous') as corps,
           '/agenda' as url,
           (f.d->>'debut')::timestamptz as debut
    from fiches f
    where f.entite = 'evenements' and coalesce((f.d->>'journee')::boolean, false) = false
  ),
  dus as (
    -- Tests programmés depuis le bouton (dus depuis moins d'une heure)
    select t.user_id, 'test:' || t.id as cle, '✅ Test reçu du serveur' as titre,
           'Programmé à ' || to_char(t.cree_at at time zone 'Europe/Brussels', 'HH24"h"MI') || ', envoyé par le serveur. Les notifications fonctionnent application fermée.' as corps, '/parametres' as url
    from tests_notification t
    where t.envoyer_at <= p_maintenant and t.envoyer_at > p_maintenant - interval '1 hour'
    union all
    select r.pour as user_id, r.cle, r.titre, r.corps, r.url
    from relances_heure r join prefs p on p.user_id = r.pour
    where p.relances and r.quand <= p_maintenant and r.quand > p_maintenant - p_fenetre
    union all
    select r.pour, r.cle, r.titre, r.corps, r.url
    from rdv r join prefs p on p.user_id = r.pour
    where p.rdv and r.debut - make_interval(mins => p.rdv_minutes) <= p_maintenant
      and r.debut - make_interval(mins => p.rdv_minutes) > p_maintenant - p_fenetre
    union all
    -- Récapitulatif du matin
    select p.user_id, 'matin:' || h.jour,
           'Bonjour ! ' || concat_ws(', ',
             nullif(c.retard, 0) || ' en retard',
             nullif(c.aujourdhui, 0) || ' aujourd’hui',
             nullif(c.verifications, 0) || case when c.verifications > 1 then ' annonces à vérifier' else ' annonce à vérifier' end,
             nullif(coalesce(v.n, 0), 0) || ' rendez-vous'),
           'Ouvre Prospect’Immo pour traiter tes prospects.', '/'
    from prefs p cross join horloge h
    join comptes c on c.user_id = p.user_id
    left join rdv_jour v on v.pour = p.user_id
    where p.resume_matin and (p.week_end or h.isodow < 6)
      and h.local::time >= p.heure_matin and h.local::time < p.heure_matin + p_fenetre
      and c.retard + c.aujourdhui + c.verifications + coalesce(v.n, 0) > 0
    union all
    -- Rappel du soir (facultatif) : seulement s'il reste des prospects à traiter
    select p.user_id, 'soir:' || h.jour,
           'Il reste ' || (c.retard + c.aujourdhui + c.verifications) || case when c.retard + c.aujourdhui + c.verifications > 1 then ' prospects' else ' prospect' end || ' à traiter',
           concat_ws(', ', nullif(c.retard, 0) || ' en retard', nullif(c.aujourdhui, 0) || ' prévu(s) aujourd’hui', nullif(c.verifications, 0) || ' annonce(s) à vérifier'), '/'
    from prefs p cross join horloge h
    join comptes c on c.user_id = p.user_id
    where p.rappel_soir and (p.week_end or h.isodow < 6)
      and h.local::time >= p.heure_soir and h.local::time < p.heure_soir + p_fenetre
      and c.retard + c.aujourdhui + c.verifications > 0
  )
  select d.user_id, d.cle, d.titre, d.corps, d.url from dus d
  where not exists (select 1 from notifications_envoyees n where n.user_id = d.user_id and n.cle = d.cle)
$$;
revoke all on function public.rappels_a_envoyer(timestamptz, interval) from public;
revoke all on function public.rappels_a_envoyer(timestamptz, interval) from authenticated;
