import { describe, expect, it } from 'vitest'
import type { Suivable } from '@/features/aujourdhui/useSuivables'
import { grouperRelances } from './AccueilPage'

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
