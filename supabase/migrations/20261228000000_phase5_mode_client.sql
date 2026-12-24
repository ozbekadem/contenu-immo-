-- Phase 5 : mode présentation client.
-- Une photo peut être masquée en mode client (elle reste visible en mode professionnel).
-- Ajout d'une colonne, valeur par défaut « visible » : aucune donnée existante n'est modifiée ni supprimée.
-- Les sauvegardes (.zip et automatique) lisent toute la table photos : la colonne y est incluse d'office.
alter table public.photos add column if not exists client_hidden boolean not null default false;
comment on column public.photos.client_hidden is 'Masquée en mode présentation client (phase 5)';
