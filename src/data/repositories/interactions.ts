import { statutApres } from '@/domain/prospection'
import { ACTION_SUGGEREE, appliquerResultat, RESULTATS, type CodeResultat, type TypeAction } from '@/domain/resultats'
import { db as dbDefaut, type LinkimmoDB } from '../db'
import type { Interaction, MotifCloture, TypeInteraction } from '../types'
import { RepositoryBase } from './base'
import { ContactRepository } from './contacts'
import { PisteRepository } from './pistes'

export interface SaisieResultat {
  /** Contact concerné (null pour une piste dont le propriétaire est inconnu). */
  contactId: string | null
  /** Piste de prospection concernée : c'est elle qui porte le suivi (relance, étape). */
  pisteId?: string | null
  type: TypeInteraction
  resultat: CodeResultat
  commentaire?: string
  /** undefined = relance proposée par défaut pour ce résultat ; null = aucune relance. */
  relance?: Date | null
  numero?: string | null
  quand?: Date
  /** V2 : type de la prochaine action choisie (sinon celle suggérée par le résultat). */
  action?: TypeAction | null
  /** Étape 7 : la relance a une heure précise (notification individuelle). */
  relanceHeure?: boolean
}

const CLOTURANTS: Partial<Record<CodeResultat, MotifCloture>> = {
  mandat: 'mandat_signe',
  accord: 'achete',
  acte: 'achete',
  ne_pas_rappeler: 'ne_plus_contacter',
}

function relanceDefaut(quand: Date): Date {
  const d = new Date(quand.getTime() + 3 * 86_400_000)
  d.setHours(9, 0, 0, 0)
  return d
}

export class InteractionRepository extends RepositoryBase<Interaction> {
  private readonly contacts: ContactRepository
  private readonly pistes: PisteRepository

  constructor(db: LinkimmoDB = dbDefaut) {
    super(db, db.interactions, 'interactions')
    this.contacts = new ContactRepository(db)
    this.pistes = new PisteRepository(db)
  }

  protected deriver(i: Interaction): Interaction {
    return i
  }

  /** Historique d'un contact (toutes ses pistes comprises), du plus récent au plus ancien. */
  async pour(contactId: string): Promise<Interaction[]> {
    const liste = await this.db.interactions.where('contactId').equals(contactId).toArray()
    return liste.filter((i) => !i.archivedAt).sort((a, b) => b.date.localeCompare(a.date))
  }

  /** Historique d'une piste. */
  /** Signatures (mandat, compromis) : pour les anniversaires de signature. */
  async signatures(): Promise<Interaction[]> {
    return this.db.interactions.filter((i) => !i.archivedAt && !!i.contactId && (i.resultat === 'mandat' || i.resultat === 'accord')).toArray()
  }

  async pourPiste(pisteId: string): Promise<Interaction[]> {
    const liste = await this.db.interactions.where('pisteId').equals(pisteId).toArray()
    return liste.filter((i) => !i.archivedAt).sort((a, b) => b.date.localeCompare(a.date))
  }

  /**
   * Enregistre le résultat d'un échange en une seule fois : l'interaction dans l'historique
   * et la mise à jour du suivi du contact (dernier contact, prochaine relance, tentatives…).
   */
  async enregistrerResultat(s: SaisieResultat): Promise<Interaction> {
    const tables = [this.db.contacts, this.db.pistes, this.db.interactions, this.db.journal, this.db.outbox]
    return this.db.transaction('rw', tables, async () => {
      const quand = s.quand ?? new Date()
      const contact = s.contactId ? await this.db.contacts.get(s.contactId) : undefined
      if (s.contactId && !contact) throw new Error('Contact introuvable')
      const piste = s.pisteId ? await this.db.pistes.get(s.pisteId) : undefined
      if (s.pisteId && !piste) throw new Error('Piste introuvable')
      const demo = !!(contact?._demo || piste?._demo)

      let relanceFinale: string | null = null

      if (piste) {
        // La piste porte le suivi de la prospection : relance, étape, tentatives.
        const suivi = appliquerResultat(
          {
            dernierContactAt: piste.dernierContactAt,
            prochaineRelanceAt: piste.prochaineRelanceAt,
            dernierResultatPositif: piste.dernierResultatPositif,
            nePasContacter: false,
            tentatives: piste.tentatives,
            temperature: piste.temperature,
            statuts: [],
          },
          s.resultat,
          quand,
          s.relance,
        )
        // V2 : un dossier actif a toujours une prochaine relance (3 jours par défaut si aucune n'est donnée).
        const actif = !piste.archivedAt && !piste.cloture && !CLOTURANTS[s.resultat]
        if (actif && !suivi.prochaineRelanceAt) suivi.prochaineRelanceAt = relanceDefaut(quand).toISOString()
        relanceFinale = suivi.prochaineRelanceAt
        if (s.resultat !== 'note')
          await this.pistes.modifier(piste.id, {
            dernierContactAt: suivi.dernierContactAt,
            prochaineRelanceAt: suivi.prochaineRelanceAt,
            dernierResultatPositif: suivi.dernierResultatPositif,
            tentatives: suivi.tentatives,
            temperature: suivi.temperature,
            dernierResultat: s.resultat,
            statut: statutApres(piste.statut, s.resultat),
            alerte: null,
            prochaineAction: suivi.prochaineRelanceAt ? (s.action ?? ACTION_SUGGEREE[s.resultat] ?? piste.prochaineAction ?? null) : null,
            // Relance choisie par l'utilisateur : protégée (une vérification d'annonce ne l'écrase pas en silence).
            relanceManuelle: !!s.relance,
            relanceHeure: !!s.relance && !!s.relanceHeure,
          })
        else if (s.relance !== undefined || s.action !== undefined || (actif && !piste.prochaineRelanceAt))
          await this.pistes.modifier(piste.id, {
            prochaineRelanceAt: suivi.prochaineRelanceAt,
            ...(s.action !== undefined ? { prochaineAction: s.action } : {}),
            ...(s.relance ? { relanceManuelle: true, relanceHeure: !!s.relanceHeure } : {}),
          })
      }

      if (contact) {
        // Sans piste : le contact porte son propre suivi (portefeuille).
        // Avec une piste : on met seulement à jour le dernier contact et le statut (client).
        const suivi = appliquerResultat(
          {
            dernierContactAt: contact.dernierContactAt,
            prochaineRelanceAt: contact.prochaineRelanceAt,
            dernierResultatPositif: contact.dernierResultatPositif,
            nePasContacter: contact.nePasContacter,
            tentatives: contact.tentatives ?? 0,
            temperature: contact.temperature,
            statuts: contact.statuts,
          },
          s.resultat,
          quand,
          piste ? (contact.prochaineRelanceAt ? new Date(contact.prochaineRelanceAt) : null) : s.relance,
        )
        if (!piste) relanceFinale = suivi.prochaineRelanceAt
        const patch = piste
          ? {
              dernierContactAt: suivi.dernierContactAt,
              tentatives: suivi.tentatives,
              statuts: suivi.statuts,
              nePasContacter: suivi.nePasContacter,
              ...(RESULTATS[s.resultat].joint ? { temperature: suivi.temperature } : {}),
            }
          : suivi
        await this.contacts.modifier(contact.id, (piste ? patch : { ...patch, relanceHeure: !!s.relance && !!s.relanceHeure }) as never)
      }

      // V2 : mandat signé, maison achetée ou « ne plus rappeler » clôturent le dossier (archives, restaurable).
      const motif = piste ? CLOTURANTS[s.resultat] : undefined
      if (piste && motif && !piste.cloture) {
        await this.pistes.cloturer(piste.id, motif, quand)
        relanceFinale = null
      }

      return this.creer(
        {
          contactId: s.contactId,
          pisteId: s.pisteId ?? null,
          type: s.type,
          resultat: s.resultat,
          commentaire: (s.commentaire ?? '').trim(),
          date: quand.toISOString(),
          relanceAt: relanceFinale,
          numero: s.numero ?? null,
        },
        { demo },
      )
    })
  }

  /** V2 : reporte la relance d'un dossier et le garde dans l'historique (« Relance reportée au JJ/MM/AAAA »). */
  async reporter(pisteId: string, date: Date, action?: TypeAction | null, quand: Date = new Date(), relanceHeure = false): Promise<Interaction> {
    const piste = await this.pistes.get(pisteId)
    if (!piste) throw new Error('Dossier introuvable')
    const j = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
    return this.enregistrerResultat({ contactId: null, pisteId, type: 'note', resultat: 'note', commentaire: `Relance reportée au ${j}`, relance: date, quand, action, relanceHeure })
  }
}

export const interactions = new InteractionRepository()
