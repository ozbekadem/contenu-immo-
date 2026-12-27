// POST /api/push  { action: 'abonner' | 'planning' | 'test' | 'etat', jeton, ... }
// Le jeton est un identifiant aléatoire créé par l'appareil (pas de compte, pas de donnée personnelle).
import type { Config, Context } from '@netlify/functions'
import { actif, appareils, envoyer, preparerWebPush, type Appareil } from './commun.mts'

const json = (d: unknown, status = 200) => Response.json(d, { status })

export default async (req: Request, _ctx: Context) => {
  if (!actif()) return json({ erreur: 'Serveur de test désactivé' }, 503)
  if (req.method !== 'POST') return json({ erreur: 'POST uniquement' }, 405)
  const corps = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const jeton = typeof corps?.jeton === 'string' ? corps.jeton : ''
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(jeton)) return json({ erreur: 'Jeton invalide' }, 400)
  const store = appareils()
  const existant = ((await store.get(jeton, { type: 'json' })) as Appareil | null) ?? { abonnement: null, nom: '', planning: [], majLe: '', essais: [] }
  const maintenant = new Date()

  switch (corps!.action) {
    case 'abonner': {
      const a = corps!.abonnement as Appareil['abonnement']
      if (!a?.endpoint?.startsWith('https://') || !a.keys?.p256dh || !a.keys?.auth) return json({ erreur: 'Abonnement invalide' }, 400)
      await store.setJSON(jeton, { ...existant, abonnement: a, nom: String(corps!.nom ?? '').slice(0, 60), majLe: maintenant.toISOString() })
      return json({ ok: true })
    }
    case 'planning': {
      const liste = Array.isArray(corps!.rappels) ? (corps!.rappels as Appareil['planning']).slice(0, 300) : []
      // Garde la trace de ce qui est déjà parti : jamais deux fois la même notification.
      const envoyes = new Map(existant.planning.filter((r) => r.envoyeLe).map((r) => [r.cle, r.envoyeLe]))
      const planning = liste
        .filter((r) => typeof r.cle === 'string' && typeof r.quand === 'string' && !Number.isNaN(Date.parse(r.quand)))
        .map((r) => ({ cle: r.cle.slice(0, 200), titre: String(r.titre).slice(0, 120), corps: String(r.corps).slice(0, 240), url: String(r.url).slice(0, 200), quand: r.quand, envoyeLe: envoyes.get(r.cle) }))
      // Les notifications déjà envoyées restent mémorisées 2 jours.
      // …et un test programmé (bouton « dans 2 minutes ») n'est jamais effacé par un nouveau planning.
      const garder = existant.planning.filter(
        (r) => !planning.some((p) => p.cle === r.cle) && ((r.envoyeLe && Date.parse(r.envoyeLe) > maintenant.getTime() - 2 * 86_400_000) || (!r.envoyeLe && r.cle.startsWith('test:'))),
      )
      await store.setJSON(jeton, { ...existant, planning: [...planning, ...garder], majLe: maintenant.toISOString() })
      return json({ ok: true, prevus: planning.filter((r) => !r.envoyeLe).length })
    }
    case 'test': {
      if (!existant.abonnement) return json({ erreur: 'Appareil pas abonné' }, 400)
      const essais = existant.essais.filter((t) => Date.parse(t) > maintenant.getTime() - 3_600_000)
      if (essais.length >= 5) return json({ erreur: 'Trop de tests : réessaie dans une heure' }, 429)
      const delai = Math.max(0, Math.min(600, Number(corps!.delai) || 0))
      const heure = (d: Date) => new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(d).replace(':', 'h')
      const test = { cle: `test:${maintenant.getTime()}`, titre: '✅ Test reçu du serveur', corps: `Demandé à ${heure(maintenant)}, envoyé par le serveur de test. Les notifications fonctionnent.`, url: '/parametres' }
      if (delai === 0) {
        preparerWebPush()
        const r = await envoyer(existant.abonnement, test)
        await store.setJSON(jeton, { ...existant, essais: [...essais, maintenant.toISOString()] })
        return r === 'ok' ? json({ ok: true, envoye: true }) : json({ erreur: r === 'perime' ? 'Abonnement expiré : désactive puis réactive' : 'Envoi refusé par le service de notifications' }, 502)
      }
      const quand = new Date(maintenant.getTime() + delai * 1000)
      await store.setJSON(jeton, { ...existant, essais: [...essais, maintenant.toISOString()], planning: [...existant.planning, { ...test, quand: quand.toISOString() }] })
      return json({ ok: true, quand: quand.toISOString() })
    }
    case 'etat':
      return json({ abonne: !!existant.abonnement, prevus: existant.planning.filter((r) => !r.envoyeLe).length, envoyes: existant.planning.filter((r) => r.envoyeLe).length, majLe: existant.majLe })
    default:
      return json({ erreur: 'Action inconnue' }, 400)
  }
}

export const config: Config = { path: '/api/push' }
