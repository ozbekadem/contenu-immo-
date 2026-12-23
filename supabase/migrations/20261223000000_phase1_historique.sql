-- MyPinMap phase 1 : chaque transaction garde SES caractéristiques, historique de commercialisation,
-- date connue ou seulement l'année. Aucune donnée existante n'est supprimée.
--
-- Avant : chambres, surfaces, jardin, terrasse, parking et type étaient enregistrés sur le lot (unité) ;
-- modifier le lot changeait aussi l'affichage des anciennes ventes. Désormais ils sont copiés dans chaque
-- transaction (photographie du bien à sa date). Le lot garde le type et les caractéristiques de sa
-- transaction la plus récente (situation actuelle), mis à jour automatiquement.

-- ---------------------------------------------------------------- Copie de sécurité des lots avant migration
create table if not exists private.units_avant_phase1 as select * from public.units;
revoke all on private.units_avant_phase1 from public, anon, authenticated;

-- ---------------------------------------------------------------- Nouvelles colonnes des transactions
alter table public.transactions
  add column property_type text check (property_type in
    ('maison','appartement','studio','immeuble','commerce','entrepot','terrain','garage','autre')),
  add column bedrooms int check (bedrooms between 0 and 50),
  add column living_area numeric check (living_area between 1 and 100000),
  add column land_area numeric check (land_area between 1 and 10000000),
  add column garden smallint check (garden in (0, 1)),
  add column terrace smallint check (terrace in (0, 1)),
  add column parking smallint check (parking in (0, 1)),
  -- null : encodées par l'utilisateur ; 'reprise' : recopiées automatiquement du lot lors de la migration (à vérifier) ;
  -- 'inconnue' : transaction plus ancienne du lot, caractéristiques de l'époque inconnues (seul le type est repris, à vérifier)
  add column features_review text check (features_review in ('reprise', 'inconnue')),
  -- 'jour' : date exacte ; 'annee' : seule l'année est connue (tx_date est alors le 1er janvier de cette année)
  add column tx_date_precision text not null default 'jour' check (tx_date_precision in ('jour', 'annee')),
  -- commercialisation (toutes facultatives) : mise en vente / en location, changements de prix, acte / début du bail
  add column listed_on date check (listed_on >= date '1950-01-01'),
  add column price_changes jsonb not null default '[]'::jsonb
    check (jsonb_typeof(price_changes) = 'array' and jsonb_array_length(price_changes) <= 30),
  add column closing_date date check (closing_date >= date '1950-01-01'),
  add constraint transactions_year_only_check check (tx_date_precision = 'jour' or (extract(month from tx_date) = 1 and extract(day from tx_date) = 1));

-- ---------------------------------------------------------------- Reprise des données existantes
-- 1) Toutes les transactions reçoivent le type du lot (à vérifier).
update public.transactions t set property_type = u.property_type, features_review = 'inconnue'
  from public.units u where u.id = t.unit_id;
-- 2) La transaction la plus récente de chaque lot reçoit toutes les caractéristiques du lot (à vérifier) ;
--    les plus anciennes restent « Inconnu » : on ne sait pas si le bien était identique à l'époque.
with latest as (
  select distinct on (unit_id) id, unit_id from public.transactions
  order by unit_id, (archived_at is null) desc, tx_date desc, created_at desc)
update public.transactions t set bedrooms = u.bedrooms, living_area = u.living_area, land_area = u.land_area,
  garden = u.garden, terrace = u.terrace, parking = u.parking, features_review = 'reprise'
  from latest l join public.units u on u.id = l.unit_id where t.id = l.id;

alter table public.transactions alter column property_type set not null;
create index transactions_review_idx on public.transactions (features_review) where features_review is not null;

-- ---------------------------------------------------------------- Situation actuelle du lot
-- Le lot reflète sa transaction active la plus récente (type et caractéristiques).
create or replace function private.after_tx_change()
returns trigger language plpgsql set search_path = '' as $$
declare uid uuid; t public.transactions;
begin
  uid := case when tg_op = 'DELETE' then old.unit_id else new.unit_id end;
  select * into t from public.transactions where unit_id = uid and archived_at is null
    order by tx_date desc, created_at desc limit 1;
  if found then
    update public.units set property_type = t.property_type, bedrooms = t.bedrooms, living_area = t.living_area,
      land_area = t.land_area, garden = t.garden, terrace = t.terrace, parking = t.parking
    where id = uid and (property_type, bedrooms, living_area, land_area, garden, terrace, parking)
      is distinct from (t.property_type, t.bedrooms, t.living_area, t.land_area, t.garden, t.terrace, t.parking);
  end if;
  return null;
end $$;
revoke all on function private.after_tx_change() from public, anon, authenticated;
create trigger refresh_unit after insert or update or delete on public.transactions
  for each row execute function private.after_tx_change();

-- ---------------------------------------------------------------- Enregistrement (v3)
create or replace function public.save_reference(p_address jsonb, p_unit jsonb, p_tx jsonb default null, p_photos jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  a public.addresses; u public.units; t public.transactions;
  v uuid; ids uuid[]; n int; removed jsonb := '[]'::jsonb; cover uuid; e jsonb; changes jsonb := '[]'::jsonb; d date;
begin
  if uid is null then raise exception 'Non connecté.' using errcode = '42501'; end if;
  if p_tx is not null and nullif(p_tx->>'property_type', '') is null then
    raise exception 'Choisissez le type de bien.' using errcode = 'P0001';
  end if;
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

  -- Le lot : identité (libellé). Type et caractéristiques ne sont repris de p_unit qu'à sa création ;
  -- ensuite ils suivent automatiquement la transaction la plus récente.
  insert into public.units (id, owner_id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, is_demo)
  values (u.id, uid, a.id, u.label, coalesce(u.property_type, p_tx->>'property_type'), u.bedrooms, u.living_area, u.land_area,
          u.garden, u.terrace, u.parking, coalesce(u.is_demo, false))
  on conflict (id) do update set label = excluded.label;

  if p_tx is not null then
    t := jsonb_populate_record(null::public.transactions, p_tx);
    select unit_id into v from public.transactions where id = t.id;
    if found and v <> u.id then
      raise exception 'Cette transaction appartient à une autre unité.' using errcode = 'P0001';
    end if;
    t.tx_date_precision := coalesce(t.tx_date_precision, 'jour');
    if t.tx_date_precision = 'annee' then
      t.tx_date := make_date(extract(year from t.tx_date)::int, 1, 1);
      if extract(year from t.tx_date) > extract(year from current_date) then
        raise exception 'L’année de la transaction ne peut pas être dans le futur.' using errcode = 'P0001';
      end if;
    elsif t.tx_date > current_date + 1 then
      raise exception 'La date de transaction ne peut pas être dans le futur.' using errcode = 'P0001';
    end if;
    -- Commercialisation : contrôles de cohérence des dates
    if t.listed_on is not null and t.listed_on > current_date + 1 then
      raise exception 'La date de mise en vente ou en location ne peut pas être dans le futur.' using errcode = 'P0001';
    end if;
    if t.listed_on is not null and (case when t.tx_date_precision = 'jour' then t.listed_on > t.tx_date
        else extract(year from t.listed_on) > extract(year from t.tx_date) end) then
      raise exception 'La mise en vente ou en location doit précéder la date de la transaction.' using errcode = 'P0001';
    end if;
    if t.closing_date is not null and t.tx_date_precision = 'jour' and t.closing_date < t.tx_date then
      raise exception 'La date de l’acte ou du début du bail ne peut pas précéder la transaction.' using errcode = 'P0001';
    end if;
    -- Changements de prix : [{date, amount}] triés par date, montants positifs, dates dans la période de commercialisation
    if t.price_changes is not null and jsonb_typeof(t.price_changes) = 'array' then
      if jsonb_array_length(t.price_changes) > 30 then
        raise exception 'Au maximum 30 changements de prix.' using errcode = 'P0001';
      end if;
      for e in select x from jsonb_array_elements(t.price_changes) x order by x->>'date' loop
        begin d := (e->>'date')::date; exception when others then d := null; end;
        if d is null or (e->>'amount') is null or (e->>'amount') !~ '^[0-9]+(\.[0-9]+)?$'
           or (e->>'amount')::numeric < 1 or (e->>'amount')::numeric > 100000000 then
          raise exception 'Changement de prix incomplet : indiquez une date et un montant.' using errcode = 'P0001';
        end if;
        if (t.listed_on is not null and d < t.listed_on) or (t.tx_date_precision = 'jour' and d > t.tx_date) then
          raise exception 'Les changements de prix doivent se situer entre la mise en vente ou en location et la transaction.' using errcode = 'P0001';
        end if;
        changes := changes || jsonb_build_array(jsonb_build_object('date', d, 'amount', (e->>'amount')::numeric));
      end loop;
    end if;

    if p_photos is not null then
      select coalesce(array_agg((x->>'id')::uuid order by o), '{}') into ids
        from jsonb_array_elements(p_photos) with ordinality as e(x, o);
      if array_length(ids, 1) > 40 then
        raise exception 'Au maximum 40 photos par transaction.' using errcode = 'P0001';
      end if;
      select count(*) into n from public.photos where id = any(ids) and (transaction_id is null or transaction_id = t.id);
      if n <> coalesce(array_length(ids, 1), 0) then
        raise exception 'Une photo n’a pas encore été envoyée. Réessayez.' using errcode = 'P0001';
      end if;
      cover := case when t.photo_id = any(ids) then t.photo_id else ids[1] end;
    else
      cover := t.photo_id;
    end if;

    insert into public.transactions (id, owner_id, unit_id, kind, tx_date, tx_date_precision, price, asking_price, rent, charges, asking_rent,
      condition, peb, notes, photo_id, is_demo, property_type, bedrooms, living_area, land_area, garden, terrace, parking,
      features_review, listed_on, price_changes, closing_date)
    values (t.id, uid, u.id, t.kind, t.tx_date, t.tx_date_precision, t.price, t.asking_price, t.rent, t.charges, t.asking_rent,
      t.condition, t.peb, t.notes, cover, coalesce(t.is_demo, false), t.property_type, t.bedrooms, t.living_area, t.land_area,
      t.garden, t.terrace, t.parking, t.features_review, t.listed_on, changes, t.closing_date)
    on conflict (id) do update set kind = excluded.kind, tx_date = excluded.tx_date, tx_date_precision = excluded.tx_date_precision,
      price = excluded.price, asking_price = excluded.asking_price, rent = excluded.rent, charges = excluded.charges,
      asking_rent = excluded.asking_rent, condition = excluded.condition, peb = excluded.peb, notes = excluded.notes,
      photo_id = excluded.photo_id, property_type = excluded.property_type, bedrooms = excluded.bedrooms,
      living_area = excluded.living_area, land_area = excluded.land_area, garden = excluded.garden, terrace = excluded.terrace,
      parking = excluded.parking, features_review = excluded.features_review, listed_on = excluded.listed_on,
      price_changes = excluded.price_changes, closing_date = excluded.closing_date;

    if p_photos is not null then
      update public.photos p set transaction_id = t.id, position = e.o - 1,
        room = nullif(btrim(left(e.x->>'room', 40)), '')
        from jsonb_array_elements(p_photos) with ordinality as e(x, o)
        where p.id = (e.x->>'id')::uuid;
      with gone as (
        delete from public.photos where transaction_id = t.id and not (id = any(ids)) returning id)
      select coalesce(jsonb_agg(id), '[]'::jsonb) into removed from gone;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'removed_photos', removed);
end $$;
revoke execute on function public.save_reference(jsonb, jsonb, jsonb, jsonb) from anon, public;
grant execute on function public.save_reference(jsonb, jsonb, jsonb, jsonb) to authenticated;
