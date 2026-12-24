import { describe, expect, it } from 'vitest'
import { classer, priorite } from './priorite'
import { ACTION_SUGGEREE, appliquerResultat, resultatsPrincipaux, type EtatSuiviContact } from './resultats'

const quand = new Date(2026, 8, 30, 14, 0)
const etat: EtatSuiviContact = {
  dernierContactAt: null,
  prochaineRelanceAt: null,
  dernierResultatPositif: false,
  nePasContacter: false,
  tentatives: 0,
  temperature: null,
  statuts: ['prospect_vendeur'],
}

describe('appliquerResultat', () => {
  it('pas de réponse : tentative comptée, pas de « dernier contact », relance dans 3 jours à 9 h', () => {
    const e = appliquerResultat(etat, 'pas_reponse', quand)
    expect(e.tentatives).toBe(1)
    expect(e.dernierContactAt).toBeNull()
    expect(new Date(e.prochaineRelanceAt!)).toEqual(new Date(2026, 9, 3, 9, 0))
  })

  it('V2 : délais suggérés du tableau d’Adem', () => {
    const jours = (code: Parameters<typeof appliquerResultat>[1]) =>
      Math.round((new Date(appliquerResultat(etat, code, quand).prochaineRelanceAt!).setHours(0) - new Date(quand).setHours(0)) / 86_400_000)
    expect(jours('hesitant')).toBe(15)
    expect(jours('toujours_agence')).toBe(30)
    expect(jours('toujours_vide')).toBe(30)
    expect(jours('annonce_retiree')).toBe(7)
    expect(jours('interesse')).toBe(3)
    expect(new Date(appliquerResultat(etat, 'plus_tard', quand).prochaineRelanceAt!)).toEqual(new Date(2026, 11, 30, 14, 0))
    expect(new Date(appliquerResultat(etat, 'offre_refusee', quand).prochaineRelanceAt!)).toEqual(new Date(2026, 9, 30, 14, 0))
    expect(ACTION_SUGGEREE.toujours_vide).toBe('repasser')
    expect(ACTION_SUGGEREE.annonce_retiree).toBe('verifier_annonce')
    expect(resultatsPrincipaux('annonce', 'mandat')).toHaveLength(7)
    expect(resultatsPrincipaux('maison_vide', 'achat')).toContain('offre_refusee')
  })

  it('personne jointe : dernier contact mis à jour, tentatives remises à zéro', () => {
    const e = appliquerResultat({ ...etat, tentatives: 3 }, 'rappeler', quand)
    expect(e.dernierContactAt).toBe(quand.toISOString())
    expect(e.tentatives).toBe(0)
    expect(new Date(e.prochaineRelanceAt!)).toEqual(new Date(2026, 9, 30, 14, 0))
  })

  it('la relance choisie par l’utilisateur remplace la proposition', () => {
    const choix = new Date(2027, 0, 5, 9)
    expect(appliquerResultat(etat, 'rappeler', quand, choix).prochaineRelanceAt).toBe(choix.toISOString())
    expect(appliquerResultat(etat, 'rappeler', quand, null).prochaineRelanceAt).toBeNull()
  })

  it('RDV obtenu : positif et chaud', () => {
    const e = appliquerResultat(etat, 'rdv', quand)
    expect(e).toMatchObject({ dernierResultatPositif: true, temperature: 'chaud' })
  })

  it('pas intéressé : froid, relance dans 6 mois (la porte reste ouverte)', () => {
    const e = appliquerResultat(etat, 'pas_interesse', quand)
    expect(e.temperature).toBe('froid')
    expect(new Date(e.prochaineRelanceAt!).getMonth()).toBe(2) // mars
  })

  it('mandat signé ou accord d’achat : le prospect devient client (vendeur)', () => {
    expect(appliquerResultat(etat, 'mandat', quand).statuts).toEqual(['vendeur'])
    expect(appliquerResultat({ ...etat, statuts: ['bailleur', 'prospect_vendeur'] }, 'accord', quand).statuts).toEqual(['bailleur', 'vendeur'])
  })

  it('propriétaire introuvable : relance automatique à 14 jours, pas de « dernier contact »', () => {
    const e = appliquerResultat(etat, 'introuvable', quand)
    expect(e.dernierContactAt).toBeNull()
    expect(new Date(e.prochaineRelanceAt!)).toEqual(new Date(2026, 9, 14, 14, 0))
  })

  it('ne plus rappeler : bloqué et plus de relance', () => {
    expect(appliquerResultat({ ...etat, prochaineRelanceAt: quand.toISOString() }, 'ne_pas_rappeler', quand)).toMatchObject({
      nePasContacter: true,
      prochaineRelanceAt: null,
    })
  })

  it('une simple note ne change pas le suivi', () => {
    expect(appliquerResultat(etat, 'note', quand)).toEqual(etat)
  })
})

describe('Qui appeler en premier', () => {
  const base = { createdAt: new Date(2026, 5, 1).toISOString(), temperature: null, dernierResultatPositif: false, dernierContactAt: new Date(2026, 7, 1).toISOString() }
  const jour = (n: number) => new Date(2026, 8, 30 + n, 9).toISOString()

  it('ne classe que les prospects dus ou en retard', () => {
    expect(priorite({ ...base, couleur: 'jaune', prochaineRelanceAt: jour(3) }, quand)).toBeNull()
  })

  it('un prospect chaud avec échange positif passe avant un retard ordinaire', () => {
    const liste = [
      { id: 'retard', ...base, couleur: 'rouge' as const, prochaineRelanceAt: jour(-5) },
      { id: 'chaud', ...base, couleur: 'orange' as const, prochaineRelanceAt: jour(0), temperature: 'chaud' as const, dernierResultatPositif: true },
      { id: 'affiche', ...base, couleur: 'orange' as const, prochaineRelanceAt: jour(0), dernierContactAt: null, createdAt: jour(-1) },
    ]
    const ordre = classer(liste, quand).map((x) => x.element.id)
    expect(ordre).toEqual(['chaud', 'affiche', 'retard'])
  })

  it('les signaux de veille et les dates clés passent en tête, avec leur raison', () => {
    const liste = [
      { id: 'retard', ...base, couleur: 'rouge' as const, prochaineRelanceAt: jour(-5) },
      { id: 'retiree', ...base, couleur: 'orange' as const, prochaineRelanceAt: jour(0), alerte: 'Annonce retirée' },
      {
        id: 'bail',
        ...base,
        couleur: 'orange' as const,
        prochaineRelanceAt: jour(0),
        datesCles: [{ id: 'd', type: 'fin_bail' as const, date: '2026-11-10', note: '' }],
      },
    ]
    const c = classer(liste, quand)
    expect(c.map((x) => x.element.id)).toEqual(['retiree', 'bail', 'retard'])
    expect(c[0]!.priorite.raisons[0]).toBe('annonce retirée')
    expect(c[1]!.priorite.raisons[0]).toBe('fin de bail dans 41 j')
  })

  it('donne les raisons en clair et pénalise les appels sans réponse', () => {
    const p = priorite({ ...base, couleur: 'rouge', prochaineRelanceAt: jour(-3), tentatives: 2 }, quand)!
    expect(p.raisons).toEqual(['relance en retard de 3 j', '2 appels sans réponse'])
    expect(p.score).toBe(3 - 10)
  })
})
