import { describe, expect, it } from 'vitest'
import { dateSuggeree, durees, ecartLisible, ecartPrix, libelleDuree, opportunites } from './annonces'

const base = { createdAt: '2026-01-10T10:00:00.000Z', enVenteDepuis: '2026-01-10T10:00:00.000Z', prix: 230000, historiquePrix: [], veilleEtat: 'actif', statut: 'a_contacter', archivedAt: null }

describe('Suivi des annonces', () => {
  it('délais suggérés', () => {
    const m = new Date(2026, 11, 24, 15)
    expect(dateSuggeree('en_vente', m)!.getDate()).toBe(23) // +30 j → 23/01
    expect(dateSuggeree('option', m)!.getMonth()).toBe(0)
    expect(dateSuggeree('retiree', m)!.getDate()).toBe(31)
    expect(dateSuggeree('prix', m, 250000, 230000)!.getDate()).toBe(8) // baisse : 15 j
    expect(dateSuggeree('prix', m, 230000, 250000)!.getDate()).toBe(23) // hausse : 30 j
    expect(dateSuggeree('remise', m)).toEqual(m)
    expect(dateSuggeree('vendu', m)).toBeNull()
  })

  it('écart de prix en € et en % depuis le prix initial', () => {
    const h = [
      { date: '2026-01-10', prix: 250000 },
      { date: '2026-03-01', prix: 240000 },
      { date: '2026-05-01', prix: 235000 },
    ]
    const e = ecartPrix(h, 235000)!
    expect(e).toMatchObject({ initial: 250000, euros: -15000, pourcent: -6 })
    expect(ecartLisible(e)).toMatch(/^−15\s000 € \(−6 %\)$/)
    expect(ecartPrix([{ date: '2026-01-10', prix: 250000 }], 250000)).toBeNull()
  })

  it('distingue la durée de suivi et la vraie durée de mise en vente', () => {
    const m = new Date('2026-12-24T10:00:00.000Z')
    expect(durees(base, m).enVenteJours).toBeNull()
    expect(libelleDuree(base, m)).toBe('Suivie depuis 11 mois')
    const reel = { ...base, miseEnVenteReelle: '2025-10-01T00:00:00.000Z' }
    expect(libelleDuree(reel, m)).toBe('En vente depuis 1 an et 2 mois')
  })

  it('opportunités : durées, baisse, retrait, agence', () => {
    const m = new Date('2026-12-24T10:00:00.000Z')
    const o = opportunites({ ...base, historiquePrix: [{ date: '2026-01-10', prix: 250000 }, { date: '2026-06-01', prix: 230000 }] }, m)
    expect([...o].sort()).toEqual(['baisse', 'plus_180', 'plus_90'])
    expect(opportunites({ ...base, veilleEtat: 'retiree' }, m).has('retiree')).toBe(true)
    expect(opportunites({ ...base, verifications: [{ date: '2026-06-01', resultat: 'agence' }] }, m).has('agence')).toBe(true)
    expect(opportunites({ ...base, miseEnVenteReelle: '2025-06-01' }, m).has('plus_365')).toBe(true)
  })
})
