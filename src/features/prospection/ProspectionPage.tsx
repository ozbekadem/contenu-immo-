import { useLiveQuery } from 'dexie-react-hooks'
import { objectifPiste, useActivite } from '@/app/activite'
import type { Objectif } from '@/domain/achat'
import { Briefcase, DoorOpen, Image as IconeImage, List, LocateFixed, Route, Search, Signpost, X, type LucideIcon } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { classesBouton } from '@/components/ui/Bouton'
import { Puce } from '@/components/ui/Champ'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { db } from '@/data/db'
import { ecartJours } from '@/domain/dates'
import { distanceMetres, LIBELLE_STATUT, type CategoriePiste, type StatutPiste } from '@/domain/prospection'
import { correspond, construireIndex, preparerRequete } from '@/domain/recherche'
import { nomAffiche } from '@/features/contacts/affichage'
import { ContactLigne } from '@/features/contacts/ContactLigne'
import { useContactsColores } from '@/features/contacts/useContacts'
import { positionActuelle, type Position } from '@/services/geocodage'
import { PisteLigne } from './PisteLigne'
import { OPPORTUNITES, opportunites, type CodeOpportunite } from '@/domain/annonces'
import { Tournee } from './Tournee'
import { usePistes, type PisteVue } from './usePistes'

type Onglet = CategoriePiste | 'portefeuille'
type Filtre = 'actives' | 'appeler' | 'semaine' | 'gagne' | 'perdu'
type Tri = 'relance' | 'recent' | 'distance'

const ONGLETS: { code: Onglet; libelle: string; icone: LucideIcon; couleur: string }[] = [
  { code: 'annonce', libelle: 'Annonces', icone: Signpost, couleur: 'bg-annonce' },
  { code: 'maison_vide', libelle: 'Maisons vides', icone: DoorOpen, couleur: 'bg-maison-vide' },
  { code: 'portefeuille', libelle: 'Portefeuille', icone: Briefcase, couleur: 'bg-portefeuille' },
]

const FILTRES: { code: Filtre; libelle: string }[] = [
  { code: 'actives', libelle: 'En cours' },
  { code: 'appeler', libelle: 'À appeler' },
  { code: 'semaine', libelle: 'Cette semaine' },
  { code: 'gagne', libelle: 'Signés' },
  { code: 'perdu', libelle: 'Archives' },
]

const ETAPES: StatutPiste[] = ['a_contacter', 'en_cours', 'rdv', 'gagne']
/** Avec les achats : l'étape « Offre » regroupe offres et compromis. */
const ETAPES_ACHAT: StatutPiste[] = ['a_contacter', 'en_cours', 'rdv', 'offre', 'gagne']

function filtrer(liste: PisteVue[], f: Filtre, maintenant: Date): PisteVue[] {
  const actives = liste.filter(({ piste }) => !piste.archivedAt && piste.statut !== 'perdu' && piste.statut !== 'gagne')
  switch (f) {
    case 'actives':
      return actives
    case 'appeler':
      return actives.filter((v) => v.couleur === 'rouge' || v.couleur === 'orange')
    case 'semaine':
      return actives.filter(({ piste }) => {
        const j = piste.prochaineRelanceAt ? ecartJours(maintenant, new Date(piste.prochaineRelanceAt)) : null
        return j !== null && j <= 7
      })
    case 'gagne':
      return liste.filter(({ piste }) => piste.statut === 'gagne')
    case 'perdu':
      return liste.filter(({ piste }) => piste.statut === 'perdu' || piste.archivedAt)
  }
}

function Portefeuille() {
  const { liste, maintenant } = useContactsColores()
  const contactsAvecPiste = useLiveQuery(async () => new Set((await db.pistes.toArray()).filter((p) => !p.archivedAt).map((p) => p.contactId)), [])
  const lignes = (liste ?? []).filter(({ contact }) => !contact.archivedAt && !contactsAvecPiste?.has(contact.id))
  if (lignes.length === 0)
    return (
      <EmptyState icone={Briefcase} titre="Portefeuille vide">
        Vos anciens clients et contacts à recontacter régulièrement apparaîtront ici.
      </EmptyState>
    )
  return (
    <>
      <p className="mb-2 text-sm text-doux">Contacts existants à recontacter régulièrement (hors annonces et maisons vides en cours).</p>
      <div className="overflow-hidden rounded-3xl bg-surface py-1 shadow-carte dark:shadow-none dark:ring-1 dark:ring-bord [&>div:not(:last-child)]:border-b [&>div:not(:last-child)]:border-bord/60">
        {lignes.slice(0, 60).map(({ contact, couleur }) => (
          <ContactLigne key={contact.id} contact={contact} couleur={couleur} maintenant={maintenant} />
        ))}
      </div>
      {lignes.length > 60 && (
        <Link to="/contacts" className="mt-3 block text-center text-sm font-bold text-primaire-texte">
          Voir les {lignes.length} contacts
        </Link>
      )}
    </>
  )
}

/** V2 : en-tête des deux activités (« À acheter » et « Mandats »). */
const ACTIVITES: Record<Objectif, { titre: string; pistes: (n: number) => string }> = {
  achat: { titre: 'À acheter', pistes: (n) => `${n} maison${n > 1 ? 's' : ''} à acheter en cours` },
  mandat: { titre: 'Mandats', pistes: (n) => `${n} mandat${n > 1 ? 's' : ''} à obtenir en cours` },
}

/**
 * Pistes de prospection. Sans `objectif` : toutes les pistes (menu Outils).
 * Avec `objectif` : uniquement les maisons à acheter, ou uniquement les mandats à obtenir.
 */
export default function ProspectionPage({ objectif }: { objectif?: Objectif } = {}) {
  const [params, setParams] = useSearchParams()
  const ongletDemande = (params.get('categorie') as Onglet | null) ?? 'annonce'
  // Le portefeuille (anciens clients à recontacter) relève des mandats.
  const onglet: Onglet = objectif === 'achat' && ongletDemande === 'portefeuille' ? 'annonce' : ongletDemande
  const vueTournee = params.get('vue') === 'tournee'
  // V2 : liste compacte ou grandes photos, choix mémorisé
  const [grandes, setGrandes] = useState(() => {
    try {
      return localStorage.getItem('v2.vueListe') === 'photos'
    } catch {
      return false
    }
  })
  const choisirVue = (photos: boolean) => {
    setGrandes(photos)
    try {
      localStorage.setItem('v2.vueListe', photos ? 'photos' : 'compacte')
    } catch {
      /* préférence non mémorisée */
    }
  }
  const changerParams = (categorie: Onglet, tournee: boolean) =>
    setParams({ ...(categorie === 'annonce' ? {} : { categorie }), ...(tournee ? { vue: 'tournee' } : {}) }, { replace: true })
  const [filtre, setFiltre] = useState<Filtre>('actives')
  // Étape 6 : situations d'opportunité (annonces), cumulables, sans nouveau tableau de bord.
  const [opps, setOpps] = useState<CodeOpportunite[]>([])
  const [tri, setTri] = useState<Tri>('relance')
  const [position, setPosition] = useState<Position | null>(null)
  const [erreurGps, setErreurGps] = useState<string | null>(null)
  const [requete, setRequete] = useState('')
  const requeteDiff = useDeferredValue(requete)
  const { liste: toutes, maintenant } = usePistes()
  const activite = useActivite()
  const liste = useMemo(
    () => (objectif && toutes ? toutes.filter((v) => objectifPiste(v.piste, activite) === objectif) : toutes),
    [toutes, objectif, activite],
  )

  const categorie = onglet === 'portefeuille' ? null : onglet
  const deCategorie = useMemo(() => (liste ?? []).filter((v) => v.piste.categorie === categorie), [liste, categorie])
  const etapes = objectif ? (objectif === 'mandat' ? ETAPES : ETAPES_ACHAT) : activite === 'agence' && onglet === 'annonce' ? ETAPES : ETAPES_ACHAT
  const onglets = objectif === 'achat' ? ONGLETS.filter((o) => o.code !== 'portefeuille') : ONGLETS
  const nbActives = liste ? liste.filter((v) => !v.piste.archivedAt && v.piste.statut !== 'perdu').length : 0
  const compteParEtape = (s: StatutPiste) =>
    deCategorie.filter((v) => (v.piste.statut === s || (s === 'offre' && v.piste.statut === 'compromis')) && !v.piste.archivedAt).length

  const resultats = useMemo(() => {
    let r = filtrer(deCategorie, filtre, maintenant)
    if (opps.length && categorie === 'annonce') r = r.filter((v) => {
      const o = opportunites(v.piste, maintenant)
      return opps.every((c) => o.has(c))
    })
    const jetons = preparerRequete(requeteDiff)
    if (jetons.length)
      r = r.filter((v) =>
        correspond(
          construireIndex([v.titre, v.bien?.adresse?.cp, v.bien?.adresse?.ville, v.contact && nomAffiche(v.contact), v.piste.notes, v.piste.sourceUrl], v.contact?._telNorm ?? []),
          jetons,
          v.contact?._rechPhon ?? '',
        ),
      )
    const distance = (v: PisteVue) =>
      position && v.bien?.lat != null ? distanceMetres(position, { lat: v.bien.lat, lng: v.bien.lng! }) : Number.POSITIVE_INFINITY
    return [...r].sort((a, b) => {
      // V2 : les dossiers épinglés restent en tête
      if (!!a.piste.epingle !== !!b.piste.epingle) return a.piste.epingle ? -1 : 1
      if (tri === 'distance') return distance(a) - distance(b)
      if (tri === 'recent') return b.piste.createdAt.localeCompare(a.piste.createdAt)
      return (a.piste.prochaineRelanceAt ?? '9999').localeCompare(b.piste.prochaineRelanceAt ?? '9999')
    })
  }, [deCategorie, filtre, maintenant, requeteDiff, tri, position, opps, categorie])

  const autourDeMoi = async () => {
    setErreurGps(null)
    try {
      setPosition(await positionActuelle())
      setTri('distance')
    } catch (e) {
      setErreurGps((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader
        titre={objectif ? ACTIVITES[objectif].titre : 'Toutes les pistes'}
        sousTitre={liste ? (objectif ? ACTIVITES[objectif].pistes(nbActives) : `${nbActives} pistes suivies`) : 'Chargement…'}
      />

      <div className={`grid gap-2 ${onglets.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="tablist">
        {onglets.map(({ code, libelle, icone: Icone, couleur }) => {
          const actif = onglet === code
          const n = code === 'portefeuille' ? null : (liste ?? []).filter((v) => v.piste.categorie === code && !v.piste.archivedAt && v.piste.statut !== 'perdu').length
          return (
            <button
              key={code}
              type="button"
              role="tab"
              aria-selected={actif}
              onClick={() => changerParams(code, vueTournee)}
              className={`presse flex flex-col items-center gap-1 rounded-2xl px-1 py-3 text-xs font-extrabold transition ${actif ? `${couleur} text-white shadow-carte` : 'bg-surface text-doux ring-1 ring-bord'}`}
            >
              <Icone className="size-5" aria-hidden />
              {libelle}
              {n !== null && <span className={`text-[11px] ${actif ? 'text-white/85' : ''}`}>{n}</span>}
            </button>
          )
        })}
      </div>

      {onglet === 'portefeuille' ? (
        <div className="mt-4">
          <Portefeuille />
        </div>
      ) : (
        <>
          {/* Entonnoir : Repéré → Appelé → RDV/Visite → Signé (masqué en tournée : la carte remonte) */}
          <div className={`mt-4 ${vueTournee || objectif ? 'hidden' : 'grid'} ${etapes.length > 4 ? 'grid-cols-5' : 'grid-cols-4'} gap-1.5 rounded-3xl bg-surface p-2 shadow-carte dark:shadow-none dark:ring-1 dark:ring-bord`}>
            {etapes.map((s, i) => (
              <div key={s} className={`rounded-2xl px-1 py-2 text-center ${s === 'gagne' ? 'bg-suivi-vert/12 text-suivi-vert' : 'bg-surface-2'}`}>
                <div className="text-xl font-extrabold tabular-nums">{compteParEtape(s)}</div>
                <div className="text-[10.5px] font-bold leading-tight">
                  {i > 0 && <span className="text-doux">→ </span>}
                  {s === 'rdv' ? (objectif === 'achat' || (!objectif && (onglet === 'maison_vide' || activite === 'marchand')) ? 'Visite' : 'RDV') : s === 'offre' ? 'Offre' : LIBELLE_STATUT[s]}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1" role="tablist" aria-label="Affichage">
            {[
              { tournee: false, photos: false, libelle: 'Compacte', icone: List },
              { tournee: false, photos: true, libelle: 'Photos', icone: IconeImage },
              { tournee: true, photos: false, libelle: 'Tournée', icone: Route },
            ].map(({ tournee, photos, libelle, icone: Icone }) => (
              <button
                key={libelle}
                type="button"
                role="tab"
                aria-selected={vueTournee === tournee && (tournee || grandes === photos)}
                onClick={() => {
                  if (!tournee) choisirVue(photos)
                  changerParams(onglet, tournee)
                }}
                className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${vueTournee === tournee && (tournee || grandes === photos) ? 'bg-surface text-primaire-texte shadow-carte' : 'text-doux'}`}
              >
                <Icone className="size-4" aria-hidden /> {libelle}
              </button>
            ))}
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-doux" aria-hidden />
            <input
              type="search"
              value={requete}
              onChange={(e) => setRequete(e.target.value)}
              placeholder="Adresse, commune, nom, téléphone…"
              aria-label="Rechercher une piste"
              className="h-12 w-full rounded-2xl bg-surface pl-11 pr-10 text-base shadow-carte outline-none ring-1 ring-bord/60 focus:ring-4 focus:ring-primaire/20 dark:shadow-none"
            />
            {requete && (
              <button type="button" onClick={() => setRequete('')} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center text-doux" aria-label="Effacer">
                <X className="size-5" />
              </button>
            )}
          </div>
          <div className="sans-barre -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
            {FILTRES.map((f) => (
              <Puce key={f.code} actif={filtre === f.code} onClick={() => setFiltre(f.code)}>
                {f.libelle}
              </Puce>
            ))}
          </div>
          {categorie === 'annonce' && objectif !== 'achat' && (
            <div className="sans-barre -mx-4 mt-2 flex items-center gap-2 overflow-x-auto px-4" aria-label="Opportunités">
              <span className="shrink-0 text-xs font-bold text-doux">Opportunités</span>
              {OPPORTUNITES.map((o) => {
                const actif = opps.includes(o.code)
                return (
                  <button
                    key={o.code}
                    type="button"
                    aria-pressed={actif}
                    onClick={() => setOpps((l) => (actif ? l.filter((c) => c !== o.code) : [...l, o.code]))}
                    className={`presse h-8 shrink-0 rounded-full px-3 text-xs font-bold ${actif ? 'bg-primaire-doux text-primaire-texte ring-1 ring-primaire-texte/40' : 'text-doux ring-1 ring-bord'}`}
                  >
                    {o.libelle}
                  </button>
                )
              })}
            </div>
          )}
          {!vueTournee && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <select
                value={tri}
                onChange={(e) => (e.target.value === 'distance' ? void autourDeMoi() : setTri(e.target.value as Tri))}
                aria-label="Trier par"
                className="h-9 rounded-full bg-surface px-3 text-[13px] font-bold ring-1 ring-bord"
              >
                <option value="relance">Prochaine relance</option>
                <option value="recent">Repérés récemment</option>
                <option value="distance">Autour de moi</option>
              </select>
              <button type="button" onClick={autourDeMoi} className={`${classesBouton('fantome')} h-9 px-3 text-xs`}>
                <LocateFixed className="size-4" aria-hidden /> Autour de moi
              </button>
            </div>
          )}
          {erreurGps && <p className="mt-2 text-xs font-semibold text-suivi-rouge">{erreurGps}</p>}

          {vueTournee ? (
            <Tournee toutes={liste ?? []} visibles={resultats} position={position} demanderPosition={autourDeMoi} />
          ) : (
            <div className="mt-3">
              {liste && resultats.length === 0 ? (
                <EmptyState icone={onglet === 'annonce' ? Signpost : DoorOpen} titre={deCategorie.length === 0 ? 'Rien de repéré pour l’instant' : 'Aucune piste'}>
                  {deCategorie.length === 0 ? 'Touchez « + Ajouter » pour ajouter une affiche, une annonce ou une maison vide.' : 'Essayez un autre filtre.'}
                </EmptyState>
              ) : (
                <div
                  className={
                    grandes
                      ? 'grid gap-3 sm:grid-cols-2'
                      : 'overflow-hidden rounded-3xl bg-surface py-1 shadow-carte dark:shadow-none dark:ring-1 dark:ring-bord [&>div:not(:last-child)]:border-b [&>div:not(:last-child)]:border-bord/60'
                  }
                >
                  {resultats.map((v) => (
                    <PisteLigne
                      grande={grandes}
                      key={v.piste.id}
                      vue={v}
                      maintenant={maintenant}
                      distance={tri === 'distance' && position && v.bien?.lat != null ? distanceMetres(position, { lat: v.bien.lat, lng: v.bien.lng! }) : null}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}
