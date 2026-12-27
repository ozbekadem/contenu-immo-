import { dateSuggeree, VERIF, type ResultatVerification, type Verification } from '@/domain/annonces'
import { frequenceVeille, prochaineVeille, type CategoriePiste } from '@/domain/prospection'
import { normaliserTelephone } from '@/domain/telephone'
import { db as dbDefaut, type LinkimmoDB } from '../db'
import { deriverPiste } from '../derives'
import type { Objectif } from '@/domain/achat'
import type { Adresse, MotifCloture, Piste, SourceContact, TypeBien } from '../types'
import { RepositoryBase, type Donnees } from './base'
import { BienRepository, bienVide } from './biens'
import { ContactRepository, contactVide } from './contacts'
import { PhotoRepository, type PhotoCompressee } from './photos'

export type DonneesPiste = Donnees<Piste>

/** Le dossier a une relance d'une autre nature qu'une vérification d'annonce (appel, rendez-vous…). */
export function relanceProtegee(p: Pick<Piste, 'prochaineRelanceAt' | 'prochaineAction' | 'statut' | 'archivedAt'> & { cloture?: Piste['cloture'] }): boolean {
  return estActive(p) && !!p.prochaineRelanceAt && !!p.prochaineAction && p.prochaineAction !== 'verifier_annonce'
}

/** Dossier actif : ni clôturé, ni archivé, ni gagné ou perdu. */
export function estActive(p: { statut: Piste['statut']; archivedAt?: string | null; cloture?: Piste['cloture'] }): boolean {
  return !p.archivedAt && !p.cloture && p.statut !== 'gagne' && p.statut !== 'perdu'
}

function relanceParDefaut(maintenant: Date): Date {
  const d = new Date(maintenant.getTime() + 3 * 86_400_000)
  d.setHours(9, 0, 0, 0)
  return d
}

/** Tout ce qu'on saisit sur le terrain, en quelques secondes. Seule la catégorie est choisie d'office. */
export interface SaisieTerrain {
  categorie: CategoriePiste
  source: SourceContact | null
  telephone: string
  nomProprietaire: string
  adresse: Adresse | null
  position: { lat: number; lng: number; precision: number } | null
  /** Adresse à retrouver plus tard (repérage hors ligne). */
  adresseAChercher: boolean
  typeBien: TypeBien | null
  prix: number | null
  sourceUrl: string | null
  indices: string[]
  notes: string
  photos: PhotoCompressee[]
  /** Mandat ou achat (absent : selon la catégorie et l'activité). */
  objectif?: Objectif
  /** Bien déjà connu (doublon confirmé par l'utilisateur) : on ajoute une piste sur ce bien. */
  bienExistantId?: string | null
  /** Contact déjà connu (même téléphone) : on le relie au lieu d'en créer un autre. */
  contactExistantId?: string | null
}

export function pisteVide(categorie: CategoriePiste, bienId: string): DonneesPiste {
  return {
    categorie,
    bienId,
    contactId: null,
    statut: 'a_contacter',
    source: null,
    sourceUrl: null,
    prix: null,
    historiquePrix: [],
    enVenteDepuis: null,
    indices: [],
    datesCles: [],
    veilleProchaine: null,
    veilleEtat: 'actif',
    alerte: null,
    temperature: null,
    dernierContactAt: null,
    prochaineRelanceAt: null,
    dernierResultatPositif: false,
    dernierResultat: null,
    tentatives: 0,
    notes: '',
    collaborateurId: null,
  }
}

export class PisteRepository extends RepositoryBase<Piste> {
  private readonly biens: BienRepository
  private readonly contacts: ContactRepository
  private readonly photos: PhotoRepository

  constructor(db: LinkimmoDB = dbDefaut) {
    super(db, db.pistes, 'pistes')
    this.biens = new BienRepository(db)
    this.contacts = new ContactRepository(db)
    this.photos = new PhotoRepository(db)
  }

  protected deriver(p: Piste): Piste {
    return deriverPiste(p)
  }

  /**
   * V2 : garde-fou au niveau des données. Un dossier actif (ni clôturé, ni archivé, ni gagné/perdu)
   * ne reste jamais sans prochaine action datée : si une modification efface la relance, on remet
   * « Appeler » dans 3 jours à 9 h.
   */
  async modifier(id: string, patch: Partial<DonneesPiste>): Promise<Piste> {
    // Nouvelle date sans heure précise indiquée : plus de notification à heure fixe.
    if ('prochaineRelanceAt' in patch && !('relanceHeure' in patch)) patch = { ...patch, relanceHeure: false }
    if ('prochaineRelanceAt' in patch && !patch.prochaineRelanceAt) {
      const actuelle = await this.db.pistes.get(id)
      const suivante = { ...actuelle, ...patch } as Piste
      if (actuelle && estActive(suivante)) {
        patch = { ...patch, prochaineRelanceAt: relanceParDefaut(new Date()).toISOString(), prochaineAction: suivante.prochaineAction ?? 'appeler' }
      }
    }
    return super.modifier(id, patch)
  }

  async creer(donnees: DonneesPiste, options: { demo?: boolean; journaliser?: boolean; id?: string } = {}): Promise<Piste> {
    const d = estActive(donnees) && !donnees.prochaineRelanceAt
      ? { ...donnees, prochaineRelanceAt: relanceParDefaut(new Date()).toISOString(), prochaineAction: donnees.prochaineAction ?? 'appeler' }
      : donnees
    return super.creer(d, options)
  }

  /**
   * Étape 6 : vérification rapide d'une annonce (un appui), datée et gardée dans l'historique.
   * - « Annonce retirée » ou « lien inaccessible » ne sont jamais traités comme « vendu » :
   *   ils créent une action « Vérifier l'annonce ».
   * - Une relance d'une autre nature (appel, rendez-vous…) n'est jamais écrasée sans `remplacer: true` :
   *   on note seulement la date de vérification suivante (elle a sa propre ligne à l'accueil).
   * - « Vendu confirmé » ne clôture pas d'office : l'écran propose ensuite la clôture.
   */
  async verifierAnnonce(
    p: Piste,
    v: { resultat: ResultatVerification; prix?: number | null; agence?: string; prochaine: Date | null; remplacer?: boolean },
    maintenant: Date = new Date(),
  ): Promise<{ piste: Piste; relanceConservee: boolean }> {
    const def = VERIF[v.resultat]
    const entree: Verification = { date: maintenant.toISOString(), resultat: v.resultat }
    const patch: Partial<DonneesPiste> = { derniereVerification: maintenant.toISOString(), alerte: def.alerte }
    const nouveauPrix = v.resultat === 'prix' && v.prix && v.prix !== p.prix ? v.prix : null
    if (nouveauPrix) {
      entree.prix = nouveauPrix
      patch.prix = nouveauPrix
      // Le prix d'origine est gardé : il devient le premier point de l'historique s'il n'y figurait pas.
      const base = p.historiquePrix.length || p.prix == null ? p.historiquePrix : [{ date: p.enVenteDepuis ?? p.createdAt, prix: p.prix }]
      patch.historiquePrix = [...base, { date: maintenant.toISOString(), prix: nouveauPrix }]
      const ecart = p.prix != null ? nouveauPrix - p.prix : 0
      patch.alerte = ecart < 0 ? `Prix baissé de ${new Intl.NumberFormat('fr-BE').format(-ecart)} €` : null
    }
    if (v.resultat === 'agence') {
      const nom = v.agence?.trim()
      if (nom) entree.agence = nom
      patch.annonceur = { type: 'agence', nom: nom ?? '', telephone: '', email: '' }
      patch.source = 'autre_agence'
    }
    patch.veilleEtat = (
      { en_vente: 'actif', prix: 'actif', remise: 'actif', option: 'option', retiree: 'retiree', vendu: 'vendu', agence: 'agence', injoignable: 'injoignable' } as const
    )[v.resultat]
    patch.verifications = [...(p.verifications ?? []), entree]
    patch.veilleProchaine = v.prochaine ? v.prochaine.toISOString() : null

    // Relance du dossier et vérification de l'annonce sont indépendantes : une relance d'une autre
    // nature (appel, rendez-vous, courrier…) n'est jamais remplacée, sauf accord explicite. Ainsi,
    // même faites hors ligne sur deux appareils, une vérification n'écrase pas un appel programmé.
    const protegee = relanceProtegee(p)
    const relanceConservee = protegee && !v.remplacer
    if (!relanceConservee && v.prochaine) {
      patch.prochaineRelanceAt = v.prochaine.toISOString()
      patch.prochaineAction = def.action
      patch.relanceManuelle = false
    }
    return { piste: await this.modifier(p.id, patch), relanceConservee }
  }

  /**
   * Repérage terrain : crée (ou réutilise) le bien, le propriétaire s'il a un numéro,
   * la piste et les photos, en une seule opération — y compris sans réseau.
   * Relance : à appeler aujourd'hui s'il y a un numéro ; sinon (propriétaire inconnu),
   * rechercher le propriétaire dans 14 jours.
   */
  async creerDepuisTerrain(s: SaisieTerrain, options: { demo?: boolean; maintenant?: Date } = {}): Promise<Piste> {
    const maintenant = options.maintenant ?? new Date()
    const demo = !!options.demo
    const tables = [this.db.biens, this.db.pistes, this.db.contacts, this.db.photos, this.db.photosLocales, this.db.journal, this.db.outbox]
    return this.db.transaction('rw', tables, async () => {
      const bienId =
        s.bienExistantId ??
        (
          await this.biens.creer(
            {
              ...bienVide(),
              adresse: s.adresse,
              lat: s.position?.lat ?? null,
              lng: s.position?.lng ?? null,
              precisionGps: s.position ? Math.round(s.position.precision) : null,
              adresseAChercher: s.adresseAChercher,
              type: s.typeBien,
            },
            { demo },
          )
        ).id

      let contactId = s.contactExistantId ?? null
      const tel = s.telephone.trim()
      if (!contactId && (tel || s.nomProprietaire.trim())) {
        const nom = s.nomProprietaire.trim()
        const contact = await this.contacts.creer(
          {
            ...contactVide(),
            nom,
            telephones: tel ? [{ numero: tel, libelle: s.source === 'affiche' ? 'Lu sur l’affiche' : undefined }] : [],
            adresse: s.categorie === 'maison_vide' ? null : s.adresse,
            statuts: ['prospect_vendeur'],
            source: s.source,
          },
          { demo },
        )
        contactId = contact.id
      }

      // Bien déjà suivi par une piste en cours du même type : on complète cette piste
      // au lieu d'en créer une deuxième (un seul suivi par bien).
      if (s.bienExistantId) {
        const enCours = (await this.duBien(s.bienExistantId)).find(
          (p) => p.categorie === s.categorie && !p.archivedAt && p.statut !== 'gagne' && p.statut !== 'perdu',
        )
        if (enCours) {
          const note = s.notes.trim()
          const complement: Partial<DonneesPiste> = {}
          if (!enCours.contactId && contactId) complement.contactId = contactId
          if (!enCours.sourceUrl && s.sourceUrl) complement.sourceUrl = s.sourceUrl
          if (!enCours.prix && s.prix) {
            complement.prix = s.prix
            complement.historiquePrix = [...enCours.historiquePrix, { date: maintenant.toISOString(), prix: s.prix }]
          }
          const indices = [...new Set([...enCours.indices, ...s.indices])]
          if (indices.length !== enCours.indices.length) complement.indices = indices
          if (note) complement.notes = enCours.notes ? `${enCours.notes}\n${note}` : note
          const piste = Object.keys(complement).length ? await this.modifier(enCours.id, complement) : enCours
          if (s.photos.length) await this.photos.ajouter(s.bienExistantId, piste.id, s.photos, { demo })
          return piste
        }
      }

      const avecLien = !!s.sourceUrl
      const joignable = !!contactId && (!!tel || !!s.contactExistantId)
      const relance = relanceInitiale(s.objectif, joignable, maintenant)
      const veille = s.categorie === 'annonce' && (avecLien || s.source === 'affiche' || s.source === 'reperage')

      const piste = await this.creer(
        {
          ...pisteVide(s.categorie, bienId),
          ...(s.objectif ? { objectif: s.objectif } : {}),
          contactId,
          source: s.source,
          sourceUrl: s.sourceUrl,
          prix: s.prix,
          historiquePrix: s.prix ? [{ date: maintenant.toISOString(), prix: s.prix }] : [],
          enVenteDepuis: s.categorie === 'annonce' ? maintenant.toISOString() : null,
          indices: s.indices,
          veilleProchaine: veille ? prochaineVeille(avecLien, maintenant) : null,
          prochaineRelanceAt: relance.toISOString(),
          prochaineAction: !joignable && s.objectif === 'achat' ? 'rechercher_proprio' : 'appeler',
          notes: s.notes.trim(),
        },
        { demo },
      )
      if (s.photos.length) await this.photos.ajouter(bienId, piste.id, s.photos, { demo })
      return piste
    })
  }

  /** Pistes reliées à ce téléphone (via le contact) ou à cette annonce. */
  async parAnnonce(cle: string): Promise<Piste[]> {
    return this.db.pistes.where('_cleAnnonce').equals(cle).toArray()
  }

  /**
   * V2 : clôture motivée. Le dossier part aux archives (jamais effacé, restaurable).
   * « Ne plus contacter » bloque aussi le contact (appels et messages désactivés).
   */
  async cloturer(id: string, motif: MotifCloture, maintenant: Date = new Date()): Promise<Piste> {
    return this.db.transaction('rw', [this.db.pistes, this.db.contacts, this.db.journal, this.db.outbox], async () => {
      const piste = await this.get(id)
      if (!piste) throw new Error('Dossier introuvable')
      const gagne = motif === 'achete' || motif === 'mandat_signe'
      const p = await this.modifier(id, {
        statut: gagne ? 'gagne' : 'perdu',
        cloture: { motif, le: maintenant.toISOString() },
        prochaineRelanceAt: null,
        prochaineAction: null,
        archivedAt: maintenant.toISOString(),
      })
      if (motif === 'ne_plus_contacter' && piste.contactId) await this.contacts.modifier(piste.contactId, { nePasContacter: true, prochaineRelanceAt: null })
      return p
    })
  }

  /** V2 : rouvre un dossier clôturé avec une nouvelle action et une relance demain, modifiables (le blocage d'un contact reste à lever sur sa fiche). */
  async rouvrir(id: string, maintenant: Date = new Date()): Promise<Piste> {
    const relance = new Date(maintenant.getTime() + 86_400_000)
    relance.setHours(9, 0, 0, 0)
    const p = await this.get(id)
    return this.modifier(id, {
      statut: 'en_cours',
      cloture: null,
      archivedAt: null,
      prochaineRelanceAt: relance.toISOString(),
      prochaineAction: p?.contactId ? 'appeler' : 'rechercher_proprio',
    })
  }

  /** V2 : le bien a-t-il un dossier clôturé en « Ne plus contacter » ? */
  async bienBloque(bienId: string): Promise<boolean> {
    return (await this.duBien(bienId)).some((p) => p.cloture?.motif === 'ne_plus_contacter')
  }

  async duBien(bienId: string): Promise<Piste[]> {
    return this.db.pistes.where('bienId').equals(bienId).toArray()
  }

  async duContact(contactId: string): Promise<Piste[]> {
    return this.db.pistes.where('contactId').equals(contactId).toArray()
  }

  // ─── Veille des annonces et des affiches ──────────────────────────────────
  async veilleToujoursLa(p: Piste, maintenant = new Date()): Promise<Piste> {
    const prochaine = new Date(prochaineVeille(!!p.sourceUrl, maintenant))
    return (await this.verifierAnnonce(p, { resultat: 'en_vente', prochaine }, maintenant)).piste
  }

  /** Nouveau prix : historique complété (ancien prix, nouveau prix, date). */
  async veillePrix(p: Piste, prix: number, maintenant = new Date()): Promise<Piste> {
    const prochaine = dateSuggeree('prix', maintenant, p.prix, prix)
    return (await this.verifierAnnonce(p, { resultat: 'prix', prix, prochaine }, maintenant)).piste
  }

  /** Annonce retirée, affiche disparue ou panneau d'agence : à vérifier (jamais « vendu » d'office). */
  async veilleChangement(p: Piste, etat: 'retiree' | 'disparue' | 'agence', maintenant = new Date()): Promise<Piste> {
    const resultat = etat === 'agence' ? 'agence' : 'retiree'
    const r = await this.verifierAnnonce(p, { resultat, prochaine: dateSuggeree(resultat, maintenant) }, maintenant)
    return etat === 'disparue' ? this.modifier(p.id, { veilleEtat: 'disparue', alerte: 'Affiche disparue' }) : r.piste
  }
}

export { frequenceVeille }
export const pistes = new PisteRepository()

/** Téléphone saisi → contacts existants avec ce numéro (doublon). */
export async function contactsAvecTelephone(tel: string, db: LinkimmoDB = dbDefaut) {
  const n = normaliserTelephone(tel)
  return n ? db.contacts.where('_telNorm').equals(n).toArray() : []
}

/**
 * Première relance d'un repérage (V2) : jamais de dossier sans prochaine action.
 * Numéro connu : appeler aujourd'hui. Sinon, maison à acheter : rechercher le propriétaire dans 3 jours ;
 * mandat : s'en occuper dès demain. Sans objectif choisi (anciens écrans) : 14 jours, comme avant.
 */
export function relanceInitiale(objectif: SaisieTerrain['objectif'], joignable: boolean, maintenant: Date): Date {
  const jours = joignable ? 0 : objectif === 'achat' ? 3 : objectif === 'mandat' ? 1 : 14
  const relance = new Date(maintenant.getTime() + jours * 86_400_000)
  if (relance.getHours() < 9) relance.setHours(9, 0, 0, 0) // pas d'appel avant 9 h
  return relance
}
