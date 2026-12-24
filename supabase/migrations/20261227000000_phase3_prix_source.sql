-- MyPinMap phase 3, ajustements : prix demandé / prix réellement obtenu et source des références du marché.
-- * source : d'où vient l'information d'une référence du marché (texte libre, facultatif : « annonce Immoweb »,
--   « notaire », « confrère »…). Facultative aussi pour mes transactions.
-- * Une référence du marché peut n'avoir que le prix demandé (annonce) : le prix réellement obtenu reste alors
--   inconnu (vide). Pour mes transactions, le prix (ou loyer) obtenu reste obligatoire, comme avant.
-- * Les statistiques ne comptent que les prix (loyers) réellement obtenus, jamais les prix d'annonce (côté application).
-- Aucune donnée n'est modifiée ni supprimée ; les règles d'accès sont inchangées. Les sauvegardes lisent toutes les
-- colonnes : la nouvelle y est incluse. Un ancien .zip (sans source) se restaure avec une source vide.

alter table public.transactions
  add column source text check (char_length(source) <= 120);

alter table public.transactions drop constraint transactions_check;
alter table public.transactions add constraint transactions_montants_check check (
  (kind = 'vente' and rent is null and charges is null and asking_rent is null
    and (price is not null or (origin = 'marche' and asking_price is not null)))
  or (kind = 'location' and price is null and asking_price is null
    and (rent is not null or (origin = 'marche' and asking_rent is not null))));

-- ---------------------------------------------------------------- Enregistrement (v6 : source, prix obtenu facultatif pour le marché)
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
  -- Montants : le prix (ou loyer) réellement obtenu est obligatoire pour mes transactions. Pour une référence
  -- du marché, il peut rester inconnu si le prix (ou loyer) demandé est connu.
  if p_tx is not null and p_tx->>'kind' = 'vente' and nullif(p_tx->>'price', '') is null
     and (coalesce(p_tx->>'origin', 'moi') <> 'marche' or nullif(p_tx->>'asking_price', '') is null) then
    raise exception 'Indiquez le prix réellement obtenu%.', case when p_tx->>'origin' = 'marche' then ' ou, à défaut, le prix demandé' else '' end using errcode = 'P0001';
  end if;
  if p_tx is not null and p_tx->>'kind' = 'location' and nullif(p_tx->>'rent', '') is null
     and (coalesce(p_tx->>'origin', 'moi') <> 'marche' or nullif(p_tx->>'asking_rent', '') is null) then
    raise exception 'Indiquez le loyer réellement obtenu%.', case when p_tx->>'origin' = 'marche' then ' ou, à défaut, le loyer demandé' else '' end using errcode = 'P0001';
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
    -- Vente : la date de la transaction est celle du compromis, ou celle de l'acte si le compromis est inconnu.
    if t.kind = 'location' then
      t.tx_date_event := null;
    elsif t.tx_date_event = 'acte' and t.closing_date is not null then
      raise exception 'La date de la vente est déjà celle de l’acte : laissez « Date de l’acte authentique » vide.' using errcode = 'P0001';
    elsif t.closing_date is not null then
      t.tx_date_event := 'compromis'; -- une date d'acte distincte est donnée : la date de la vente est celle du compromis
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
      features_review, listed_on, price_changes, closing_date, tx_date_event, origin, source)
    values (t.id, uid, u.id, t.kind, t.tx_date, t.tx_date_precision, t.price, t.asking_price, t.rent, t.charges, t.asking_rent,
      t.condition, t.peb, t.notes, cover, coalesce(t.is_demo, false), t.property_type, t.bedrooms, t.living_area, t.land_area,
      t.garden, t.terrace, t.parking, t.features_review, t.listed_on, changes, t.closing_date, t.tx_date_event, coalesce(t.origin, 'moi'), nullif(btrim(t.source), ''))
    on conflict (id) do update set kind = excluded.kind, tx_date = excluded.tx_date, tx_date_precision = excluded.tx_date_precision,
      price = excluded.price, asking_price = excluded.asking_price, rent = excluded.rent, charges = excluded.charges,
      asking_rent = excluded.asking_rent, condition = excluded.condition, peb = excluded.peb, notes = excluded.notes,
      photo_id = excluded.photo_id, property_type = excluded.property_type, bedrooms = excluded.bedrooms,
      living_area = excluded.living_area, land_area = excluded.land_area, garden = excluded.garden, terrace = excluded.terrace,
      parking = excluded.parking, features_review = excluded.features_review, listed_on = excluded.listed_on,
      price_changes = excluded.price_changes, closing_date = excluded.closing_date, tx_date_event = excluded.tx_date_event,
      -- une modification qui ne précise pas l'origine (ancien écran resté ouvert) ne la change pas
      origin = case when p_tx ? 'origin' then excluded.origin else public.transactions.origin end,
      source = case when p_tx ? 'source' then excluded.source else public.transactions.source end;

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

-- ---------------------------------------------------------------- Lecture compacte : avec la source
create or replace function public.list_references()
returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'v', 1,
    'a', coalesce((select json_agg(json_build_array(a.id, a.street, a.number, a.postal_code, a.localite, a.commune, a.commune_ins,
                    a.lat, a.lng, a.position_source, a.is_demo))
                   from public.addresses a where a.owner_id = (select auth.uid())), '[]'::json),
    'u', coalesce((select json_agg(json_build_array(u.id, u.address_id, u.label, u.property_type, u.bedrooms, u.living_area, u.land_area,
                    u.garden, u.terrace, u.parking, u.is_demo, u.updated_at))
                   from public.units u where u.owner_id = (select auth.uid())), '[]'::json),
    't', coalesce((select json_agg(json_build_array(t.id, t.unit_id, t.kind, t.tx_date, t.tx_date_precision, t.price, t.asking_price, t.rent,
                    t.charges, t.asking_rent, t.condition, t.peb, t.photo_id, t.is_demo, t.notes is not null, t.property_type, t.bedrooms,
                    t.living_area, t.land_area, t.garden, t.terrace, t.parking, t.features_review, t.listed_on, t.price_changes,
                    t.closing_date, t.tx_date_event, t.origin, t.source) order by t.tx_date desc, t.created_at desc)
                   from public.transactions t where t.owner_id = (select auth.uid()) and t.archived_at is null), '[]'::json));
$$;
revoke execute on function public.list_references() from anon, public;
grant execute on function public.list_references() to authenticated;
