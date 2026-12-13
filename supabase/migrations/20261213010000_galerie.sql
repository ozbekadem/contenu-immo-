-- MyPinMap : galerie de photos par transaction.
-- Chaque photo appartient à UNE transaction (la vente ou la location de l'époque) : un logement rénové
-- puis reloué reçoit une nouvelle transaction avec ses propres photos ; les anciennes restent attachées
-- à l'ancienne location. transactions.photo_id désigne la photo principale.

alter table public.transactions add constraint transactions_id_owner_key unique (id, owner_id);

alter table public.photos
  add column transaction_id uuid,
  add column position int not null default 0 check (position between 0 and 999),
  add column room text check (char_length(room) <= 40),
  add constraint photos_transaction_fk foreign key (transaction_id, owner_id)
    references public.transactions (id, owner_id) on delete cascade;
create index photos_transaction_idx on public.photos (transaction_id, position);

-- Photos existantes : rattachées à la transaction dont elles sont la photo principale
update public.photos p set transaction_id = t.id
  from public.transactions t where t.photo_id = p.id and p.transaction_id is null;

-- Enregistrement : p_photos = liste ordonnée [{id, room}] de la galerie de la transaction
-- (null = galerie inchangée). Renvoie les photos retirées, à effacer de l'espace photos.
drop function public.save_reference(jsonb, jsonb, jsonb);
create function public.save_reference(p_address jsonb, p_unit jsonb, p_tx jsonb default null, p_photos jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  a public.addresses; u public.units; t public.transactions;
  v uuid; ids uuid[]; n int; removed jsonb := '[]'::jsonb; cover uuid;
begin
  if uid is null then raise exception 'Non connecté.' using errcode = '42501'; end if;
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

  insert into public.units (id, owner_id, address_id, label, property_type, bedrooms, living_area, land_area, garden, terrace, parking, is_demo)
  values (u.id, uid, a.id, u.label, u.property_type, u.bedrooms, u.living_area, u.land_area, u.garden, u.terrace, u.parking, coalesce(u.is_demo, false))
  on conflict (id) do update set label = excluded.label, property_type = excluded.property_type, bedrooms = excluded.bedrooms,
    living_area = excluded.living_area, land_area = excluded.land_area, garden = excluded.garden,
    terrace = excluded.terrace, parking = excluded.parking;

  if p_tx is not null then
    t := jsonb_populate_record(null::public.transactions, p_tx);
    select unit_id into v from public.transactions where id = t.id;
    if found and v <> u.id then
      raise exception 'Cette transaction appartient à une autre unité.' using errcode = 'P0001';
    end if;
    if t.tx_date > current_date + 1 then
      raise exception 'La date de transaction ne peut pas être dans le futur.' using errcode = 'P0001';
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

    insert into public.transactions (id, owner_id, unit_id, kind, tx_date, price, asking_price, rent, charges, asking_rent,
      condition, peb, notes, photo_id, is_demo)
    values (t.id, uid, u.id, t.kind, t.tx_date, t.price, t.asking_price, t.rent, t.charges, t.asking_rent,
      t.condition, t.peb, t.notes, cover, coalesce(t.is_demo, false))
    on conflict (id) do update set kind = excluded.kind, tx_date = excluded.tx_date, price = excluded.price,
      asking_price = excluded.asking_price, rent = excluded.rent, charges = excluded.charges, asking_rent = excluded.asking_rent,
      condition = excluded.condition, peb = excluded.peb, notes = excluded.notes, photo_id = excluded.photo_id;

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

-- Suppression définitive : toutes les photos de la galerie sont renvoyées pour effacement des fichiers
create or replace function public.delete_transactions(p_ids uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare n int; photo_ids uuid[]; unit_ids uuid[];
begin
  if auth.uid() is null then raise exception 'Non connecté.' using errcode = '42501'; end if;
  select array_agg(distinct unit_id) into unit_ids from public.transactions where id = any(p_ids);
  select array_agg(id) into photo_ids from public.photos where transaction_id = any(p_ids)
    or id in (select photo_id from public.transactions where id = any(p_ids) and photo_id is not null);
  delete from public.transactions where id = any(p_ids);
  get diagnostics n = row_count;
  with gone as (
    delete from public.units u where u.id = any(coalesce(unit_ids, '{}'))
      and not exists (select 1 from public.transactions t where t.unit_id = u.id)
    returning address_id)
  delete from public.addresses a where a.id in (select address_id from gone)
    and not exists (select 1 from public.units u where u.address_id = a.id);
  delete from public.photos p where p.id = any(coalesce(photo_ids, '{}'))
    and not exists (select 1 from public.transactions t where t.photo_id = p.id);
  return jsonb_build_object('deleted', n, 'photos',
    coalesce((select jsonb_agg(x) from unnest(photo_ids) x where not exists (select 1 from public.photos p where p.id = x)), '[]'::jsonb));
end $$;
