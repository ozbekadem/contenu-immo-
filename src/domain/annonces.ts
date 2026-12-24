import { ajouterJours, ecartJours } from './dates'
import type { PointPrix } from './prospection'
import type { TypeAction } from './resultats'

/**
 * Étape 6 : suivi des annonces (particulier, agence, notaire).
 * Vérification rapide en un appui, datée et gardée dans l'historique du dossier.
 * Règle : une annonce retirée ou un lien qui ne s'ouvre plus n'est JAMAIS considéré comme vendu.
 */
export type TypeAnnonceur = 'particulier' | 'agence' | 'notaire'

export const TYPES_ANNONCEUR: { code: TypeAnnonceur; libelle: string }[] = [
  { code: 'particulier', libelle: 'Particulier' },
  { code: 'agence', libelle: 'Agence' },
  { code: 'notaire', libelle: 'Notaire' },
]

/** Celui qui publie l'annonce (peut être différent du propriétaire). */
export interface Annonceur {
  type: TypeAnnonceur
  nom: string
  telephone: string
  email: string
}

export type ResultatVerification =
  | 'en_vente'
  | 'prix'
  | 'option'
  | 'retiree'
  | 'vendu'
  | 'remise'
  | 'agence'
  | 'injoignable'

export interface Verification {
  date: string
  resultat: ResultatVerification
  /** Prix relevé lors d'un « Prix modifié ». */
  prix?: number
  /** Nouvelle agence lors d'un « Changement d'agence ». */
  agence?: string
}

export interface DefinitionVerification {
  code: ResultatVerification
  libelle: string
  /** Délai suggéré (jours) ; 0 = à réexaminer aujourd'hui ; null = proposer la clôture. */
  delai: number | null
  action: TypeAction
  /** Texte de l'alerte affichée sur le dossier (null = aucune). */
  alerte: string | null
  ton: 'neutre' | 'alerte' | 'positif'
}

export const VERIFICATIONS: DefinitionVerification[] = [
  { code: 'en_vente', libelle: 'Toujours en vente', delai: 30, action: 'verifier_annonce', alerte: null, ton: 'neutre' },
  { code: 'prix', libelle: 'Prix modifié', delai: 15, action: 'verifier_annonce', alerte: null, ton: 'neutre' },
  { code: 'option', libelle: 'Sous option', delai: 15, action: 'verifier_annonce', alerte: 'Sous option', ton: 'alerte' },
  { code: 'retiree', libelle: 'Annonce retirée', delai: 7, action: 'verifier_annonce', alerte: 'Annonce retirée : vendue ou simplement retirée ?', ton: 'alerte' },
  { code: 'vendu', libelle: 'Vendu confirmé', delai: null, action: 'autre', alerte: 'Vendu (confirmé)', ton: 'alerte' },
  { code: 'remise', libelle: 'Remis en vente', delai: 0, action: 'reexaminer', alerte: 'Remis en vente', ton: 'positif' },
  { code: 'agence', libelle: 'Changement d’agence', delai: 0, action: 'reexaminer', alerte: 'Changement d’agence', ton: 'positif' },
  { code: 'injoignable', libelle: 'Le lien ne s’ouvre plus', delai: 7, action: 'verifier_annonce', alerte: 'Lien inaccessible : à vérifier', ton: 'alerte' },
]

export const VERIF = Object.fromEntries(VERIFICATIONS.map((v) => [v.code, v])) as Record<ResultatVerification, DefinitionVerification>

/** Les 7 résultats proposés en premier (« lien inaccessible » est proposé à part). */
export const VERIFICATIONS_PRINCIPALES = VERIFICATIONS.filter((v) => v.code !== 'injoignable')

/** Délai suggéré pour un résultat ; une hausse de prix se revérifie dans 30 jours, une baisse dans 15. */
export function delaiSuggere(resultat: ResultatVerification, ancienPrix: number | null, nouveauPrix?: number | null): number | null {
  if (resultat === 'prix' && ancienPrix != null && nouveauPrix != null && nouveauPrix >= ancienPrix) return 30
  return VERIF[resultat].delai
}

/** Date suggérée (9 h) pour la suite, ou null si on propose de clôturer. */
export function dateSuggeree(resultat: ResultatVerification, maintenant: Date, ancienPrix: number | null = null, nouveauPrix?: number | null): Date | null {
  const delai = delaiSuggere(resultat, ancienPrix, nouveauPrix)
  if (delai === null) return null
  if (delai === 0) return maintenant
  const d = ajouterJours(maintenant, delai)
  d.setHours(9, 0, 0, 0)
  return d
}

export interface EcartPrix {
  initial: number
  actuel: number
  /** actuel - initial (négatif = baisse). */
  euros: number
  /** En % du prix initial, arrondi à 0,1. */
  pourcent: number
}

/** Écart entre le premier prix connu et le prix actuel (null si moins de deux prix ou pas de changement). */
export function ecartPrix(historique: PointPrix[] | undefined, actuel: number | null): EcartPrix | null {
  const h = [...(historique ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const initial = h[0]?.prix
  const courant = actuel ?? h[h.length - 1]?.prix
  if (!initial || !courant || initial === courant) return null
  const euros = courant - initial
  return { initial, actuel: courant, euros, pourcent: Math.round((euros / initial) * 1000) / 10 }
}

/** « −15 000 € (−6,1 %) » */
export function ecartLisible(e: { euros: number; pourcent: number }): string {
  const signe = e.euros < 0 ? '−' : '+'
  const euros = new Intl.NumberFormat('fr-BE').format(Math.abs(e.euros))
  const pct = Math.abs(e.pourcent).toLocaleString('fr-BE', { maximumFractionDigits: 1 })
  return `${signe}${euros} € (${signe}${pct} %)`
}

/** Durées : « 12 j », « 3 mois », « 1 an et 2 mois ». */
export function dureeLisible(jours: number): string {
  if (jours < 60) return `${jours} j`
  const mois = Math.floor(jours / 30.44)
  if (mois < 12) return `${mois} mois`
  const ans = Math.floor(mois / 12)
  const reste = mois % 12
  return `${ans} an${ans > 1 ? 's' : ''}${reste ? ` et ${reste} mois` : ''}`
}

export interface InfosDuree {
  /** Suivi dans l'application depuis la première observation. */
  suiviJours: number
  /** Réellement en vente depuis (seulement si la date réelle de mise en vente est connue). */
  enVenteJours: number | null
}

export interface PisteAnnonce {
  createdAt: string
  enVenteDepuis: string | null
  miseEnVenteReelle?: string | null
  prix: number | null
  historiquePrix: PointPrix[]
  veilleEtat: string
  verifications?: Verification[]
  statut: string
  archivedAt: string | null
}

export function durees(p: PisteAnnonce, maintenant: Date): InfosDuree {
  const premiere = p.enVenteDepuis ?? p.createdAt
  return {
    suiviJours: Math.max(0, ecartJours(new Date(premiere), maintenant)),
    enVenteJours: p.miseEnVenteReelle ? Math.max(0, ecartJours(new Date(p.miseEnVenteReelle), maintenant)) : null,
  }
}

export type CodeOpportunite = 'plus_90' | 'plus_180' | 'plus_365' | 'baisse' | 'retiree' | 'agence'

export const OPPORTUNITES: { code: CodeOpportunite; libelle: string }[] = [
  { code: 'plus_90', libelle: 'Plus de 90 j' },
  { code: 'plus_180', libelle: 'Plus de 180 j' },
  { code: 'plus_365', libelle: 'Plus d’un an' },
  { code: 'baisse', libelle: 'Prix baissé' },
  { code: 'retiree', libelle: 'Annonce retirée' },
  { code: 'agence', libelle: 'Changement d’agence' },
]

/**
 * Situations intéressantes pour un mandat. La durée retenue est la durée réelle
 * sur le marché si on la connaît, sinon la durée de suivi dans l'application.
 */
export function opportunites(p: PisteAnnonce, maintenant: Date): Set<CodeOpportunite> {
  const r = new Set<CodeOpportunite>()
  const { suiviJours, enVenteJours } = durees(p, maintenant)
  const jours = enVenteJours ?? suiviJours
  if (jours > 90) r.add('plus_90')
  if (jours > 180) r.add('plus_180')
  if (jours > 365) r.add('plus_365')
  const e = ecartPrix(p.historiquePrix, p.prix)
  if (e && e.euros < 0) r.add('baisse')
  if (p.veilleEtat === 'retiree' || p.veilleEtat === 'disparue') r.add('retiree')
  if (p.veilleEtat === 'agence' || (p.verifications ?? []).some((v) => v.resultat === 'agence')) r.add('agence')
  return r
}

/** Libellé court et discret pour les listes : « En vente depuis 7 mois » ou « Suivie depuis 7 mois ». */
export function libelleDuree(p: PisteAnnonce, maintenant: Date): string {
  const { suiviJours, enVenteJours } = durees(p, maintenant)
  return enVenteJours !== null ? `En vente depuis ${dureeLisible(enVenteJours)}` : `Suivie depuis ${dureeLisible(suiviJours)}`
}
