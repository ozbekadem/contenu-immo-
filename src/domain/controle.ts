import type { Contact, Piste } from '@/data/types'
import { debutJour, ecartJours } from './dates'

/**
 * Étape 7 : contrôle quotidien « aucun prospect oublié ».
 * Repère les prospects actifs qui demandent une intervention : sans prochaine action,
 * échéance dépassée (dont oubliés depuis plus de 60 jours), ou contact « Ne plus contacter »
 * qui a encore un dossier ouvert. Ouvrir une fiche ou une notification ne change rien :
 * seul un résultat enregistré, un report ou une clôture fait sortir un prospect de la liste.
 */
export type MotifControle = 'sans_action' | 'retard' | 'oublie' | 'verification' | 'bloque'

export const LIBELLE_MOTIF: Record<MotifControle, string> = {
  sans_action: 'Sans prochaine action',
  retard: 'Échéance dépassée',
  oublie: 'Oublié depuis plus de 60 jours',
  verification: 'Vérification d’annonce en retard',
  bloque: '« Ne plus contacter » avec un dossier encore ouvert',
}

export const JOURS_OUBLI = 60

export interface Anomalie {
  cle: string
  type: 'piste' | 'contact'
  id: string
  motifs: MotifControle[]
  /** Jours de retard de l'échéance la plus ancienne (null : pas de date). */
  joursRetard: number | null
}

export interface BilanControle {
  anomalies: Anomalie[]
  compte: Record<MotifControle, number>
}

type PisteControle = Pick<Piste, 'id' | 'contactId' | 'statut' | 'archivedAt' | 'prochaineRelanceAt' | 'categorie'> &
  Partial<Pick<Piste, 'prochaineAction' | 'cloture' | 'veilleProchaine'>>
type ContactControle = Pick<Contact, 'id' | 'archivedAt' | 'nePasContacter' | 'prochaineRelanceAt'>

const active = (p: PisteControle) => !p.archivedAt && !p.cloture && p.statut !== 'gagne' && p.statut !== 'perdu'

export function controlerProspects(d: { pistes: PisteControle[]; contacts: ContactControle[] }, maintenant: Date): BilanControle {
  const jour = debutJour(maintenant).getTime()
  const contacts = new Map(d.contacts.map((c) => [c.id, c]))
  const anomalies: Anomalie[] = []
  const retardDe = (iso: string | null | undefined) => (iso && new Date(iso).getTime() < jour ? ecartJours(new Date(iso), maintenant) : null)
  const echeance = (iso: string | null | undefined, motifs: MotifControle[]) => {
    const r = retardDe(iso)
    if (r !== null) {
      motifs.push('retard')
      if (r > JOURS_OUBLI) motifs.push('oublie')
    }
    return r
  }

  const actives = d.pistes.filter(active)
  for (const p of actives) {
    const motifs: MotifControle[] = []
    const c = p.contactId ? contacts.get(p.contactId) : undefined
    if (c?.nePasContacter) motifs.push('bloque')
    let joursRetard: number | null = null
    if (!p.prochaineRelanceAt || !p.prochaineAction) motifs.push('sans_action')
    else joursRetard = echeance(p.prochaineRelanceAt, motifs)
    const verif = p.categorie === 'annonce' && p.prochaineAction !== 'verifier_annonce' ? retardDe(p.veilleProchaine) : null
    if (verif !== null) {
      motifs.push('verification')
      joursRetard = Math.max(joursRetard ?? 0, verif)
    }
    if (motifs.length) anomalies.push({ cle: `p-${p.id}`, type: 'piste', id: p.id, motifs, joursRetard })
  }

  const avecDossier = new Set(actives.map((p) => p.contactId).filter(Boolean))
  const avecDossierClos = new Set(d.pistes.filter((p) => !active(p)).map((p) => p.contactId).filter(Boolean))
  for (const c of d.contacts) {
    if (c.archivedAt || c.nePasContacter) continue
    const motifs: MotifControle[] = []
    let joursRetard: number | null = null
    if (!avecDossier.has(c.id)) {
      // Contact commercial sans dossier : il doit avoir sa propre prochaine action (sauf suivi conclu).
      if (!c.prochaineRelanceAt) {
        if (!avecDossierClos.has(c.id)) motifs.push('sans_action')
      } else joursRetard = echeance(c.prochaineRelanceAt, motifs)
    } else if (c.prochaineRelanceAt) {
      // Client à rappeler (rappel personnel) alors que ses dossiers ont d'autres échéances.
      joursRetard = echeance(c.prochaineRelanceAt, motifs)
    }
    if (motifs.length) anomalies.push({ cle: `c-${c.id}`, type: 'contact', id: c.id, motifs, joursRetard })
  }

  anomalies.sort((a, b) => (b.joursRetard ?? Infinity) - (a.joursRetard ?? Infinity))
  const compte = { sans_action: 0, retard: 0, oublie: 0, verification: 0, bloque: 0 } as Record<MotifControle, number>
  for (const a of anomalies) for (const m of a.motifs) compte[m]++
  return { anomalies, compte }
}
