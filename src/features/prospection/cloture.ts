import type { Objectif } from '@/domain/achat'
import type { MotifCloture } from '@/data/types'

export const LIBELLE_CLOTURE: Record<MotifCloture, string> = {
  achete: 'Maison achetée',
  mandat_signe: 'Mandat signé',
  vendu_tiers: 'Vendu à un tiers',
  abandonne: 'Abandonné',
  ne_plus_contacter: 'Ne plus contacter',
}

export const MOTIFS = (objectif: Objectif): MotifCloture[] => [objectif === 'achat' ? 'achete' : 'mandat_signe', 'vendu_tiers', 'abandonne', 'ne_plus_contacter']
