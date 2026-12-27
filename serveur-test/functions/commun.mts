// Serveur de TEST des notifications (étape 7) — site Netlify « prospectimmo-test » uniquement.
// Aucune donnée réelle : il ne reçoit que des abonnements d'appareils et des plannings de rappels
// calculés par l'application de test (données fictives). Désactivé tant que PUSH_TEST ≠ "1".
import { getStore } from '@netlify/blobs'
import webpush from 'web-push'

export const actif = () => Netlify.env.get('PUSH_TEST') === '1'
export const appareils = () => getStore({ name: 'appareils-test', consistency: 'strong' })

export interface Abonnement {
  endpoint: string
  keys: { p256dh: string; auth: string }
}
export interface Planifie {
  cle: string
  titre: string
  corps: string
  url: string
  quand: string
  envoyeLe?: string
}
export interface Appareil {
  abonnement: Abonnement | null
  nom: string
  planning: Planifie[]
  majLe: string
  essais: string[]
}

export function preparerWebPush(): void {
  webpush.setVapidDetails(Netlify.env.get('VAPID_SUJET') ?? 'mailto:test@example.com', Netlify.env.get('VAPID_PUBLIC_KEY')!, Netlify.env.get('VAPID_PRIVATE_KEY')!)
}

/** Envoie une notification ; renvoie false si l'abonnement n'existe plus (appareil désinstallé). */
export async function envoyer(a: Abonnement, r: Pick<Planifie, 'titre' | 'corps' | 'url' | 'cle'>): Promise<'ok' | 'perime' | 'erreur'> {
  try {
    await webpush.sendNotification(a, JSON.stringify({ titre: r.titre, corps: r.corps, url: r.url, tag: r.cle }), { TTL: 3600, urgency: 'high' })
    return 'ok'
  } catch (e) {
    const s = (e as { statusCode?: number }).statusCode
    console.error('Envoi impossible', s)
    return s === 404 || s === 410 ? 'perime' : 'erreur'
  }
}
