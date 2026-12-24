import { DoorOpen, Phone, Pin, Signpost } from 'lucide-react'
import { Link } from 'react-router'
import { VignetteBien } from '@/components/Photos'
import { RelancePill } from '@/components/ui/RelancePill'
import { StatusDot } from '@/components/ui/StatusDot'
import { SOURCES_CONTACT } from '@/data/types'
import { ecartPrix, libelleDuree, opportunites } from '@/domain/annonces'
import { ecartJours } from '@/domain/dates'
import { distanceLisible, LIBELLE_STATUT, prixLisible } from '@/domain/prospection'
import { ouvrirMenuContact } from '@/features/actions/actions'
import { pistes } from '@/data/repositories/pistes'
import type { Piste } from '@/data/types'
import { nomAffiche } from '@/features/contacts/affichage'
import type { PisteVue } from './usePistes'

/** V2 : qui vend — particulier, agence ou notaire (d'après la source de l'annonce). */
export function vendeur(piste: Pick<Piste, 'categorie' | 'source'> & { annonceur?: Piste['annonceur'] }): string | null {
  if (piste.annonceur?.type) return { particulier: 'Particulier', agence: 'Agence', notaire: 'Notaire' }[piste.annonceur.type]
  if (piste.source === 'autre_agence') return 'Agence'
  if (piste.source === 'notaire' || piste.source === 'biddit') return 'Notaire'
  return piste.categorie === 'annonce' ? 'Particulier' : null
}

export function BoutonEpingle({ piste, className = '' }: { piste: Piste; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => void pistes.modifier(piste.id, { epingle: !piste.epingle })}
      aria-pressed={!!piste.epingle}
      aria-label={piste.epingle ? 'Désépingler' : 'Épingler'}
      title={piste.epingle ? 'Désépingler' : 'Épingler'}
      className={`presse grid size-9 shrink-0 place-items-center rounded-full ${piste.epingle ? 'bg-nuit text-white' : 'bg-surface text-doux hover:bg-surface-2'} ${className}`}
    >
      <Pin className="size-4" aria-hidden fill={piste.epingle ? 'currentColor' : 'none'} />
    </button>
  )
}

/** Ligne de liste d'une piste (vignette, état, relance, bouton d'appel). `grande` : vue avec grande photo. */
export function PisteLigne({ vue, maintenant, distance, grande = false }: { vue: PisteVue; maintenant: Date; distance?: number | null; grande?: boolean }) {
  const { piste, bien, contact, couleur, titre } = vue
  const source = SOURCES_CONTACT.find((s) => s.code === piste.source)?.libelle.replace(/ \(.*\)/, '')
  const depuis = piste.enVenteDepuis ? ecartJours(new Date(piste.enVenteDepuis), maintenant) : null
  // Étape 6 : indicateurs discrets (durée réelle ou durée de suivi, baisse de prix, retrait, agence)
  const annonce = piste.categorie === 'annonce'
  const opp = annonce ? opportunites(piste, maintenant) : null
  const ecart = annonce ? ecartPrix(piste.historiquePrix, piste.prix) : null
  const indicateurs = opp
    ? [
        opp.has('plus_90') ? libelleDuree(piste, maintenant) : null,
        ecart && ecart.euros < 0 ? `Prix −${Math.abs(ecart.pourcent).toLocaleString('fr-BE')} %` : null,
        opp.has('agence') && piste.veilleEtat === 'agence' ? 'Changement d’agence' : null,
      ].filter(Boolean)
    : []
  const qui = vendeur(piste)
  const details = [
    qui,
    contact ? nomAffiche(contact) : piste.categorie === 'maison_vide' ? 'propriétaire inconnu' : null,
    piste.prix ? prixLisible(piste.prix) : null,
    annonce && opp && !opp.has('plus_90') && depuis !== null && depuis > 0 ? `suivie depuis ${depuis} j` : annonce || qui ? null : source,
    piste.indices.length ? `${piste.indices.length} indice${piste.indices.length > 1 ? 's' : ''}` : null,
    distance != null ? distanceLisible(distance) : null,
  ].filter(Boolean)
  const joignable = contact && !contact.nePasContacter && (contact._telNorm.length > 0 || contact.emails.length > 0)
  if (grande)
    return (
      <div className="overflow-hidden rounded-3xl bg-surface shadow-carte ring-1 ring-bord/60 dark:shadow-none">
        <Link to={`/pistes/${piste.id}`} className="relative block h-44 bg-surface-2 active:opacity-80">
          <span className="absolute inset-0 grid place-items-center text-doux">
            {piste.categorie === 'annonce' ? <Signpost className="size-8" /> : <DoorOpen className="size-8" />}
          </span>
          {bien && <VignetteBien bienId={bien.id} className="relative h-44 w-full" />}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/65 to-transparent" />
          <span className="absolute inset-x-3 bottom-2 line-clamp-2 text-lg font-extrabold leading-tight text-white">{titre}</span>
          {piste.prix ? <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-extrabold text-texte">{prixLisible(piste.prix)}</span> : null}
        </Link>
        <div className="flex items-center gap-2 p-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] text-doux">{details.join(' · ') || LIBELLE_STATUT[piste.statut]}</div>
            {indicateurs.length > 0 && <div className="truncate text-[12px] font-semibold text-primaire-texte">{indicateurs.join(' · ')}</div>}
            <div className="mt-1">
              <RelancePill couleur={couleur} relance={piste.prochaineRelanceAt ? new Date(piste.prochaineRelanceAt) : null} maintenant={maintenant} />
            </div>
          </div>
          <BoutonEpingle piste={piste} />
          {joignable && (
            <button
              type="button"
              onClick={() => ouvrirMenuContact(contact.id, null, piste.id)}
              className="presse grid size-11 shrink-0 place-items-center rounded-full bg-primaire text-white"
              aria-label={`Contacter le propriétaire de ${titre}`}
            >
              <Phone className="size-5" aria-hidden />
            </button>
          )}
        </div>
      </div>
    )
  return (
    <div className="flex items-center gap-2 py-2.5 pl-3 pr-2">
      <Link to={`/pistes/${piste.id}`} className="flex min-w-0 flex-1 items-center gap-3 active:opacity-70">
        <span className="relative isolate size-14 shrink-0">
          {bien ? <VignetteBien bienId={bien.id} className="size-14 rounded-2xl" /> : null}
          <span className={`absolute inset-0 -z-10 grid size-14 place-items-center rounded-2xl ${piste.categorie === 'annonce' ? 'bg-annonce/15 text-annonce' : 'bg-maison-vide/15 text-maison-vide'}`}>
            {piste.categorie === 'annonce' ? <Signpost className="size-6" /> : <DoorOpen className="size-6" />}
          </span>
          <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-surface p-[3px]">
            <StatusDot couleur={couleur} taille="sm" />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          {/* Adresse sur deux lignes au besoin : toujours lisible sur smartphone */}
          <span className="line-clamp-2 break-words text-[15px] font-bold leading-snug">{titre}</span>
          <span className="block truncate text-[13px] text-doux">{details.join(' · ')}</span>
          {indicateurs.length > 0 && <span className="block truncate text-[12px] font-semibold text-primaire-texte">{indicateurs.join(' · ')}</span>}
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            <RelancePill couleur={couleur} relance={piste.prochaineRelanceAt ? new Date(piste.prochaineRelanceAt) : null} maintenant={maintenant} />
            {piste.alerte ? (
              <span className="rounded-full bg-suivi-orange/12 px-2 py-0.5 text-[11px] font-bold text-texte">{piste.alerte}</span>
            ) : (
              <span className="text-[11px] font-semibold text-doux">{LIBELLE_STATUT[piste.statut]}</span>
            )}
          </span>
        </span>
      </Link>
      <BoutonEpingle piste={piste} />
      {joignable ? (
        <button
          type="button"
          onClick={() => ouvrirMenuContact(contact.id, null, piste.id)}
          className="presse grid size-11 shrink-0 place-items-center rounded-full bg-primaire text-white"
          aria-label={`Contacter le propriétaire de ${titre}`}
        >
          <Phone className="size-5" aria-hidden />
        </button>
      ) : (
        <span className="size-11 shrink-0" />
      )}
    </div>
  )
}
