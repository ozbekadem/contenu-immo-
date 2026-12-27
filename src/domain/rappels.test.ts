import { describe, expect, it } from 'vitest'
import type { Bien, Contact, Evenement, Piste } from '@/data/types'
import { PREFERENCES_DEFAUT, planifierRappels, rappelsDus } from './rappels'

const maintenant = new Date('2026-10-05T08:00:00Z') // lundi 10 h à Bruxelles
const base = { archivedAt: null, createdBy: 'moi', collaborateurId: null }
const contact = (id: string, x: Partial<Contact>) => ({ ...base, id, prenom: '', nom: id, societe: '', telephones: [], nePasContacter: false, prochaineRelanceAt: null, ...x }) as unknown as Contact
const options = { maintenant, fenetreMs: 10 * 60_000, utilisateur: 'moi' }

describe('Rappels affichés par l’application', () => {
  it('relance à heure précise uniquement, à moi, rendez-vous 30 min avant', () => {
    const contacts = [
      contact('Dupont', { prenom: 'Marc', telephones: [{ numero: '0472 18 90 33' }], prochaineRelanceAt: '2026-10-05T07:55:00.000Z', relanceHeure: true }),
      contact('SansHeure', { prochaineRelanceAt: '2026-10-05T07:57:00.000Z' }),
      contact('Futur', { prochaineRelanceAt: '2026-10-05T08:30:00.000Z' }),
      contact('Collègue', { collaborateurId: 'autre', prochaineRelanceAt: '2026-10-05T07:58:00.000Z', relanceHeure: true }),
      contact('Rossi', { prochaineRelanceAt: null }),
    ]
    const pistes = [{ ...base, id: 'p1', categorie: 'maison_vide', statut: 'en_cours', bienId: 'b1', contactId: 'Rossi', prochaineRelanceAt: '2026-10-05T07:56:00.000Z', relanceHeure: true, alerte: null }] as unknown as Piste[]
    const biens = [{ id: 'b1', adresse: { rue: 'Rue Puissant', numero: '7', boite: '', cp: '6060', ville: 'Gilly' } }] as unknown as Bien[]
    const evenements = [{ ...base, id: 'e1', titre: 'Estimation Dupont', lieu: 'Chez M. Dupont', debut: '2026-10-05T08:25:00.000Z', journee: false }] as unknown as Evenement[]
    const r = rappelsDus({ contacts, pistes, biens, evenements }, PREFERENCES_DEFAUT, options)
    expect(r.map((x) => x.titre)).toEqual(['📞 Relancer Marc Dupont', '📞 Maison vide – Rue Puissant 7, Gilly', '📅 Estimation Dupont à 10h25'])
    expect(r[0]).toMatchObject({ cle: 'relance:contacts:Dupont:2026-10-05T07:55:00.000Z', corps: 'Téléphone : 0472 18 90 33', url: '/contacts/Dupont' })
    expect(r[1]!.corps).toBe('Appeler Rossi')
    expect(rappelsDus({ contacts, pistes, biens, evenements }, { ...PREFERENCES_DEFAUT, relances: false }, options)).toHaveLength(1)
  })
})

describe('Étape 7 : récapitulatif 8 h 30 et rappel 17 h 30', () => {
  const lundi = (h: string) => new Date(`2027-01-11T${h}:00+01:00`)
  const d = (relances: (string | null)[], extra: Partial<Piste> = {}) => ({
    contacts: [] as Contact[],
    biens: [] as Bien[],
    evenements: [] as Evenement[],
    pistes: relances.map((r, i) => ({ ...base, id: `p${i}`, categorie: 'maison_vide', statut: 'en_cours', bienId: 'b', contactId: null, prochaineRelanceAt: r, ...extra })) as unknown as Piste[],
  })
  const o = (m: Date) => ({ maintenant: m, fenetreMs: 5 * 60_000, utilisateur: 'moi' })
  const donnees = d(['2027-01-08T08:00:00.000Z', '2027-01-11T08:00:00.000Z', '2027-01-11T15:00:00.000Z', '2027-01-20T08:00:00.000Z', null])

  it('8 h 30 : un seul récapitulatif (retards, sans date compris, et relances du jour)', () => {
    const r = rappelsDus(donnees, PREFERENCES_DEFAUT, o(lundi('08:31')))
    expect(r.map((x) => x.cle)).toEqual(['matin:2027-01-11'])
    expect(r[0]!.titre).toBe('Bonjour ! 2 en retard, 2 aujourd’hui')
    expect(rappelsDus(donnees, PREFERENCES_DEFAUT, o(lundi('08:40')))).toHaveLength(0) // hors fenêtre : pas de doublon
    expect(rappelsDus(donnees, { ...PREFERENCES_DEFAUT, resumeMatin: false }, o(lundi('08:31')))).toHaveLength(0)
  })
  it('17 h 30 facultatif : seulement s’il reste des prospects à traiter', () => {
    const prefs = { ...PREFERENCES_DEFAUT, rappelSoir: true }
    expect(rappelsDus(donnees, PREFERENCES_DEFAUT, o(lundi('17:31')))).toHaveLength(0) // désactivé par défaut
    const r = rappelsDus(donnees, prefs, o(lundi('17:31')))
    expect(r[0]).toMatchObject({ cle: 'soir:2027-01-11', titre: 'Il reste 4 prospects à traiter' })
    // Tout a été traité (échéances reportées) : pas de rappel du soir
    expect(rappelsDus(d(['2027-01-12T08:00:00.000Z']), prefs, o(lundi('17:31')))).toHaveLength(0)
  })
  it('le week-end : rien, sauf si demandé', () => {
    const samedi = new Date('2027-01-16T08:31:00+01:00')
    expect(rappelsDus(donnees, PREFERENCES_DEFAUT, o(samedi))).toHaveLength(0)
    expect(rappelsDus(donnees, { ...PREFERENCES_DEFAUT, weekEnd: true }, o(samedi))).toHaveLength(1)
  })
  it('une notification ne traite rien : le prospect reste compté tant qu’aucune action n’est enregistrée', () => {
    const avant = rappelsDus(donnees, { ...PREFERENCES_DEFAUT, rappelSoir: true }, o(lundi('17:31')))
    const apres = rappelsDus(donnees, { ...PREFERENCES_DEFAUT, rappelSoir: true }, o(lundi('17:33')))
    expect(avant[0]!.titre).toBe(apres[0]!.titre)
  })
  it('les annonces à vérifier sont comptées dans le récapitulatif', () => {
    const v = d(['2027-01-20T08:00:00.000Z'], { categorie: 'annonce', prochaineAction: 'appeler', veilleProchaine: '2027-01-11T08:00:00.000Z' } as Partial<Piste>)
    expect(rappelsDus(v, PREFERENCES_DEFAUT, o(lundi('08:31')))[0]!.titre).toBe('Bonjour ! 1 annonce à vérifier')
  })
})

describe('Serveur de test : planning calculé à l’avance', () => {
  const lundi = (h: string) => new Date(`2027-01-11T${h}:00+01:00`)
  const piste = (x: Partial<Piste>) => ({ ...base, id: 'p1', categorie: 'maison_vide', statut: 'en_cours', bienId: 'b1', contactId: null, prochaineRelanceAt: null, ...x }) as unknown as Piste
  const biens = [{ id: 'b1', adresse: { rue: 'Rue des Glycines', numero: '12', ville: 'Gilly' } }] as unknown as Bien[]
  const prefs = { ...PREFERENCES_DEFAUT, rappelSoir: true }
  const avec = (p: Piste) => ({ contacts: [] as Contact[], biens, evenements: [{ ...base, id: 'e1', titre: 'Visite fictive', lieu: '', debut: '2027-01-11T15:00:00+01:00', journee: false }] as unknown as Evenement[], pistes: [p] })

  it('prévoit 8 h 30, la relance à 14 h 30, le rendez-vous 30 min avant et 17 h 30, une seule fois chacun', () => {
    const p = piste({ prochaineRelanceAt: new Date('2027-01-11T14:30:00+01:00').toISOString(), relanceHeure: true })
    const plan = planifierRappels(avec(p), prefs, { depuis: lundi('07:00'), heures: 12, utilisateur: 'moi' })
    const heures = plan.map((r) => [r.cle.split(':')[0], new Date(r.quand).toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })])
    expect(heures).toEqual([['matin', '08:30'], ['relance', '14:30'], ['rdv', '14:30'], ['soir', '17:30']])
  })
  it('dossier clôturé : plus rien pour lui dans le planning recalculé', () => {
    const p = piste({ prochaineRelanceAt: new Date('2027-01-11T14:30:00+01:00').toISOString(), relanceHeure: true, statut: 'perdu', cloture: { motif: 'abandonne', le: '2027-01-11T09:00:00Z' } } as Partial<Piste>)
    const plan = planifierRappels(avec(p), prefs, { depuis: lundi('09:00'), heures: 12, utilisateur: 'moi' })
    expect(plan.filter((r) => r.cle.startsWith('relance') || r.cle.startsWith('soir'))).toEqual([])
  })
})
