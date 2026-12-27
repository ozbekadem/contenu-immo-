// Toutes les minutes : envoie les notifications prévues (jusqu'à 15 min de retard), une seule fois.
import type { Config } from '@netlify/functions'
import { actif, appareils, envoyer, preparerWebPush, type Appareil } from './commun.mts'

export default async () => {
  if (!actif()) return
  preparerWebPush()
  const store = appareils()
  const maintenant = Date.now()
  const { blobs } = await store.list()
  for (const { key } of blobs) {
    const a = (await store.get(key, { type: 'json' })) as Appareil | null
    if (!a?.abonnement) continue
    const dus = a.planning.filter((r) => !r.envoyeLe && Date.parse(r.quand) <= maintenant && Date.parse(r.quand) > maintenant - 15 * 60_000)
    if (!dus.length) continue
    let perime = false
    for (const r of dus) {
      const res = await envoyer(a.abonnement, r)
      if (res === 'ok') r.envoyeLe = new Date().toISOString()
      if (res === 'perime') perime = true
    }
    await store.setJSON(key, { ...a, abonnement: perime ? null : a.abonnement })
    console.log(`${key.slice(0, 6)}… : ${dus.filter((r) => r.envoyeLe).length}/${dus.length} envoyée(s)`)
  }
}

export const config: Config = { schedule: '* * * * *' }
