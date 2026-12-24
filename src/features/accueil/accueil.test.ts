import { describe, expect, it } from 'vitest'
import type { Suivable } from '@/features/aujourdhui/useSuivables'
import { grouperRelances, lignesVerification } from './AccueilPage'

const maintenant = new Date(2026, 11, 24, 10, 0)
const s = (cle: string, prochaineRelanceAt: string | null, nePasContacter = false) =>
  ({ cle, prochaineRelanceAt, contact: nePasContacter ? { nePasContacter: true } : null }) as unknown as Suivable

describe('Accueil V2', () => {
  it('retards (les plus anciens d’abord, sans date compris), puis aujourd’hui, puis prochaines', () => {
    const g = grouperRelances(
      [
        s('demain', new Date(2026, 11, 25, 9).toISOString()),
        s('hier', new Date(2026, 11, 23, 9).toISOString()),
        s('sans-date', null),
        s('il-y-a-10-j', new Date(2026, 11, 14, 9).toISOString()),
        s('ce-soir', new Date(2026, 11, 24, 18).toISOString()),
        s('bloque', new Date(2026, 11, 20, 9).toISOString(), true),
      ],
      maintenant,
    )
    expect(g.retard.map((x) => x.cle)).toEqual(['sans-date', 'il-y-a-10-j', 'hier'])
    expect(g.jour.map((x) => x.cle)).toEqual(['ce-soir'])
    expect(g.prochaines.map((x) => x.cle)).toEqual(['demain'])
  })
})

describe('Relance téléphonique et vérification d’annonce sur un même dossier', () => {
  const piste = (p: Record<string, unknown>) =>
    ({ cle: 'p-1', piste: { id: '1', categorie: 'annonce', cloture: null, ...p }, contact: null, prochaineRelanceAt: p.prochaineRelanceAt ?? null }) as never
  it('un appel programmé et une vérification à une autre date : deux lignes indépendantes', () => {
    const s = piste({ prochaineAction: 'appeler', prochaineRelanceAt: '2027-01-10T08:00:00.000Z', veilleProchaine: '2027-01-03T08:00:00.000Z' })
    const v = lignesVerification([s])
    expect(v).toHaveLength(1)
    expect(v[0]).toMatchObject({ verification: true, prochaineRelanceAt: '2027-01-03T08:00:00.000Z', cle: 'v-1' })
    const g = grouperRelances([s, ...v], new Date('2027-01-03T10:00:00.000Z'))
    expect(g.jour.map((x) => x.cle)).toEqual(['v-1'])
    expect(g.prochaines.map((x) => x.cle)).toEqual(['p-1'])
  })
  it('pas de doublon quand la relance du dossier est déjà « Vérifier l’annonce »', () => {
    expect(lignesVerification([piste({ prochaineAction: 'verifier_annonce', prochaineRelanceAt: '2027-01-03T08:00:00.000Z', veilleProchaine: '2027-01-03T08:00:00.000Z' })])).toHaveLength(0)
  })
  it('dossier clôturé : plus de vérification', () => {
    expect(lignesVerification([piste({ prochaineAction: 'appeler', veilleProchaine: '2027-01-03T08:00:00.000Z', cloture: { motif: 'abandonne', le: '' } })])).toHaveLength(0)
  })
})
