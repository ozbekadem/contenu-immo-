import { db } from './db'
import { serveurConfigure } from './sync/supabase'

/**
 * Remise à zéro unique avant la mise en service (demandée le 10/12/2026) :
 * les essais et les données de démonstration enregistrés sur l'appareil sont effacés,
 * puis l'appareil repart de ce que contient le serveur (vide à cette date).
 * Ne se fait qu'une fois par appareil, et plus du tout après la date limite.
 */
const CLE = 'linkimmo.remiseAZero.2026-12'
const LIMITE = new Date('2027-01-15T00:00:00Z')

/** Réglages de l'appareil conservés (le reste de la table « meta » suit les données). */
const REGLAGES_GARDES = ['auth.', 'achat.', 'notif.', 'stats.', 'aujourdhui.', 'google.lie', 'google.lectureAgendas', 'google.agendasEstimations']

export async function remiseAZeroUnique(maintenant = new Date(), stockage: Storage = localStorage): Promise<boolean> {
  if (!serveurConfigure || stockage.getItem(CLE) || maintenant >= LIMITE) return false
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      if (table.name === 'meta') continue
      await table.clear()
    }
    const cles = (await db.meta.toCollection().primaryKeys()) as string[]
    await db.meta.bulkDelete(cles.filter((c) => !REGLAGES_GARDES.some((g) => c.startsWith(g))))
  })
  stockage.setItem(CLE, maintenant.toISOString())
  return true
}
