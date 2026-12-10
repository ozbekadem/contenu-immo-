import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./sync/supabase', () => ({ serveurConfigure: true }))

const { db } = await import('./db')
const { initialiserDemo } = await import('./demo')
const { remiseAZeroUnique } = await import('./remiseAZero')
const { contacts, contactVide } = await import('./repositories/contacts')

function stockage(): Storage {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('remise à zéro unique', () => {
  it('efface les essais une seule fois, garde les réglages, et ne recrée pas la démonstration', async () => {
    await contacts.creer({ ...contactVide(), nom: 'Essai' })
    await db.meta.bulkPut([
      { cle: 'sync.curseur', valeur: 12 },
      { cle: 'auth.profil', valeur: { id: 'a' } },
      { cle: 'achat.droits', valeur: 3 },
    ])
    const s = stockage()
    expect(await remiseAZeroUnique(new Date('2026-12-11'), s)).toBe(true)
    expect(await db.contacts.count()).toBe(0)
    expect(await db.meta.get('sync.curseur')).toBeUndefined()
    expect(await db.meta.get('auth.profil')).toBeDefined()
    expect(await db.meta.get('achat.droits')).toBeDefined()

    await initialiserDemo()
    expect(await db.contacts.count()).toBe(0)

    await contacts.creer({ ...contactVide(), nom: 'Vrai client' })
    expect(await remiseAZeroUnique(new Date('2026-12-12'), s)).toBe(false)
    expect(await db.contacts.count()).toBe(1)
  })

  it('ne fait plus rien après la date limite', async () => {
    await contacts.creer({ ...contactVide(), nom: 'Client' })
    expect(await remiseAZeroUnique(new Date('2027-02-01'), stockage())).toBe(false)
    expect(await db.contacts.count()).toBe(1)
  })
})
