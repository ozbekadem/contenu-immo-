// Étape 7 — serveur de TEST des notifications (site Netlify « prospectimmo-test », données fictives).
// Activé seulement quand l'application est construite avec VITE_PUSH_TEST=1. Il n'y a pas de compte :
// l'appareil a un jeton aléatoire ; l'application calcule son planning de notifications et l'envoie.
import { db } from '@/data/db'
import { utilisateurCourant } from '@/data/appareil'
import { planifierRappels, PREFERENCES_DEFAUT, type PreferencesNotifications } from '@/domain/rappels'

export const PUSH_TEST = import.meta.env.VITE_PUSH_TEST === '1'
const CLE_JETON = 'pushTest.jeton'
const HEURES = 36

async function jeton(): Promise<string> {
  const j = (await db.meta.get(CLE_JETON))?.valeur as string | undefined
  if (j) return j
  const octets = crypto.getRandomValues(new Uint8Array(32))
  const nouveau = btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  await db.meta.put({ cle: CLE_JETON, valeur: nouveau })
  return nouveau
}

async function appeler(action: string, donnees: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const r = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, jeton: await jeton(), ...donnees }) })
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) throw new Error(String(d.erreur ?? `erreur ${r.status}`))
  return d
}

export async function abonnerServeurTest(abonnement: PushSubscription, nom: string): Promise<void> {
  await appeler('abonner', { abonnement: abonnement.toJSON(), nom })
  await envoyerPlanning()
}

let enCours: Promise<void> | null = null
/** Recalcule les notifications des 36 prochaines heures et les confie au serveur. */
export function envoyerPlanning(): Promise<void> {
  enCours ??= (async () => {
    try {
      const [contacts, pistes, biens, evenements, p] = await Promise.all([db.contacts.toArray(), db.pistes.toArray(), db.biens.toArray(), db.evenements.toArray(), db.meta.get('notif.preferences')])
      const prefs: PreferencesNotifications = { ...PREFERENCES_DEFAUT, ...(p?.valeur as Partial<PreferencesNotifications> | undefined) }
      const rappels = planifierRappels({ contacts, pistes, biens, evenements }, prefs, { depuis: new Date(), heures: HEURES, utilisateur: utilisateurCourant })
      await appeler('planning', { rappels })
    } finally {
      enCours = null
    }
  })()
  return enCours
}

export async function testServeurTest(delaiSecondes: number): Promise<{ ok: boolean; message: string }> {
  try {
    const d = await appeler('test', { delai: delaiSecondes })
    if (delaiSecondes === 0) return { ok: true, message: 'Envoyée par le serveur de test. Elle doit s’afficher dans quelques secondes.' }
    const h = new Date(String(d.quand)).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })
    return { ok: true, message: `Test programmé pour ${h} (au plus tard une minute après). Ferme l’app et verrouille le téléphone maintenant.` }
  } catch (e) {
    return { ok: false, message: `Serveur de test : ${(e as Error).message}` }
  }
}

/** Planning tenu à jour : au démarrage, toutes les 5 minutes, au retour dans l'app et après chaque modification. */
let suivi = false
export function suivrePlanning(): void {
  if (suivi) return
  suivi = true
  let minuterie: ReturnType<typeof setTimeout> | undefined
  const bientot = () => {
    clearTimeout(minuterie)
    minuterie = setTimeout(() => void envoyerPlanning().catch(() => {}), 2500)
  }
  for (const t of [db.pistes, db.contacts, db.evenements, db.meta]) {
    t.hook('creating', bientot)
    t.hook('updating', bientot)
    t.hook('deleting', bientot)
  }
  setInterval(bientot, 5 * 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void envoyerPlanning().catch(() => {}))
  bientot()
}
