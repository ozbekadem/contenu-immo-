import type { Table } from 'dexie'
import type { LinkimmoDB } from './db'
import { ENTITES_SYNC } from './sync/entites'
import type { Enregistrement, EntreeJournal, PieceJointe } from './types'

export const FORMAT_SAUVEGARDE = 'linkimmo-sauvegarde'
export const CLE_DERNIERE_SAUVEGARDE = 'sauvegarde.derniere'

export interface Sauvegarde {
  format: typeof FORMAT_SAUVEGARDE
  version: 1
  creeLe: string
  tables: Record<string, Enregistrement[]>
  journal: EntreeJournal[]
}

const TECHNIQUES = new Set(['id', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', '_ts', '_demo'])
/** Champs locaux recalculés sur l'appareil (index de recherche…) : inutile de les sauvegarder. */
const sansChampsLocaux = (f: Enregistrement) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith('_') || k === '_ts')) as Enregistrement

/**
 * Sauvegarde complète (fiches, historique, pistes, biens, rendez-vous, modèles, campagnes, journal).
 * Les données de démonstration n'y sont pas. Le contenu des photos et documents n'y est pas non plus
 * (il reste sur le serveur et sur les appareils) : seules leurs descriptions y figurent.
 */
export async function creerSauvegarde(db: LinkimmoDB): Promise<Sauvegarde> {
  const tables: Record<string, Enregistrement[]> = {}
  for (const [nom, config] of Object.entries(ENTITES_SYNC)) {
    tables[nom] = ((await (config.table(db) as Table<Enregistrement, string>).toArray()) as Enregistrement[]).filter((f) => !f._demo).map(sansChampsLocaux)
  }
  const journal = (await db.journal.toArray()).filter((j) => !tables[j.table] || tables[j.table]!.some((f) => f.id === j.rowId)).map(({ id: _id, ...j }) => j as EntreeJournal)
  const s: Sauvegarde = { format: FORMAT_SAUVEGARDE, version: 1, creeLe: new Date().toISOString(), tables, journal }
  await db.meta.put({ cle: CLE_DERNIERE_SAUVEGARDE, valeur: s.creeLe })
  return s
}

export function compterSauvegarde(s: Sauvegarde): { table: string; nombre: number }[] {
  return Object.entries(s.tables).map(([table, l]) => ({ table, nombre: l.length }))
}

/** Vérifie qu'un fichier est bien une sauvegarde Prospect’Immo lisible. */
export function lireSauvegarde(texte: string): Sauvegarde {
  let d: Partial<Sauvegarde>
  try {
    d = JSON.parse(texte) as Partial<Sauvegarde>
  } catch {
    throw new Error('Ce fichier n’est pas une sauvegarde Prospect’Immo (format illisible).')
  }
  if (d.format !== FORMAT_SAUVEGARDE || d.version !== 1 || typeof d.tables !== 'object' || !d.tables) throw new Error('Ce fichier n’est pas une sauvegarde Prospect’Immo.')
  return { ...d, journal: Array.isArray(d.journal) ? d.journal : [] } as Sauvegarde
}

export interface BilanRestauration {
  restaurees: number
  ignorees: number
}

/**
 * Restauration « sans écraser » : une fiche est remise si elle manque sur cet appareil ou si la version
 * de la sauvegarde est plus récente. Les fiches restaurées repartent vers le serveur (et l'équipe) ;
 * la fusion champ par champ du serveur garde toujours la valeur la plus récente.
 */
export async function restaurer(db: LinkimmoDB, s: Sauvegarde): Promise<BilanRestauration> {
  const bilan: BilanRestauration = { restaurees: 0, ignorees: 0 }
  const maintenant = new Date().toISOString()
  const tables = Object.values(ENTITES_SYNC).map((c) => c.table(db) as unknown as Table)
  await db.transaction('rw', [...tables, db.outbox, db.journal], async () => {
    for (const [nom, liste] of Object.entries(s.tables)) {
      const config = ENTITES_SYNC[nom]
      if (!config) continue
      const table = config.table(db) as Table<Enregistrement, string>
      for (const brut of liste) {
        if (!brut?.id || brut._demo) continue
        const existant = await table.get(brut.id)
        if (existant && existant.updatedAt >= brut.updatedAt) {
          bilan.ignorees++
          continue
        }
        await table.put(config.deriver({ ...brut, _ts: brut._ts ?? {} }) as Enregistrement)
        await db.outbox.add({
          table: nom,
          rowId: brut.id,
          champs: Object.fromEntries(Object.entries(brut).filter(([k]) => !TECHNIQUES.has(k) && !k.startsWith('_'))),
          ts: brut._ts ?? {},
          creeLe: maintenant,
        })
        bilan.restaurees++
      }
    }
    const connus = new Set((await db.journal.toArray()).map((j) => j.uid))
    const manquants = s.journal.filter((j) => j?.uid && !connus.has(j.uid)).map(({ id: _id, ...j }) => ({ ...j, envoye: 0 as const }))
    if (manquants.length) await db.journal.bulkAdd(manquants)
  })
  return bilan
}

// ─── Étape 7 : sauvegarde ZIP complète (fiches + photos + documents) ─────────────────────────

export interface BilanZip {
  photos: number
  documents: number
  /** Médias introuvables (ni sur cet appareil, ni sur le serveur) au moment de la sauvegarde. */
  manquants: number
}

const extension = (mime: string | null | undefined, defaut: string) =>
  ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png', 'application/pdf': 'pdf' })[mime ?? ''] ?? defaut
/** Contenu d'un Blob (avec repli FileReader pour les anciens navigateurs). */
export async function octets(b: Blob): Promise<Uint8Array> {
  if (typeof b.arrayBuffer === 'function') return new Uint8Array(await b.arrayBuffer())
  return new Promise((ok, ko) => {
    const r = new FileReader()
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer))
    r.onerror = () => ko(r.error)
    r.readAsArrayBuffer(b)
  })
}
const nomSur = (n: string) => n.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80)

/**
 * Crée un fichier .zip qui contient TOUT : sauvegarde.json (fiches, historique, relances…),
 * photos/ (pleine taille + miniature) et documents/. Un média absent de cet appareil est
 * téléchargé du serveur quand c'est possible. Le fichier se rouvre avec n'importe quel
 * gestionnaire de fichiers (les photos sont lisibles directement).
 */
export async function creerSauvegardeZip(db: LinkimmoDB): Promise<{ zip: Uint8Array; bilan: BilanZip; sauvegarde: Sauvegarde }> {
  const { zipSync, strToU8 } = await import('fflate')
  const { PhotoRepository } = await import('./repositories/photos')
  const { PieceJointeRepository } = await import('./repositories/piecesJointes')
  const s = await creerSauvegarde(db)
  const fichiers: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {}
  const bilan: BilanZip = { photos: 0, documents: 0, manquants: 0 }

  const repoPhotos = new PhotoRepository(db)
  for (const p of s.tables.photos ?? []) {
    if (p.archivedAt) continue
    const image = await repoPhotos.contenu(p.id, false).catch(() => undefined)
    const mini = (await db.photosLocales.get(p.id))?.miniature ?? (await repoPhotos.contenu(p.id, true).catch(() => undefined))
    if (!image && !mini) {
      bilan.manquants++
      continue
    }
    // Les photos sont déjà compressées : stockées telles quelles (niveau 0), c'est plus rapide.
    if (image) fichiers[`photos/${p.id}.${extension(image.type, 'jpg')}`] = [await octets(image), { level: 0 }]
    if (mini) fichiers[`photos/miniatures/${p.id}.${extension(mini.type, 'jpg')}`] = [await octets(mini), { level: 0 }]
    bilan.photos++
  }
  const repoPieces = new PieceJointeRepository(db)
  for (const d of (s.tables.piecesJointes ?? []) as unknown as PieceJointe[]) {
    if (d.archivedAt || d.type !== 'fichier') continue
    const blob = await repoPieces.contenu(d.id).catch(() => undefined)
    if (!blob) {
      bilan.manquants++
      continue
    }
    fichiers[`documents/${d.id}__${nomSur(d.nomFichier ?? `document.${extension(d.mime, 'bin')}`)}`] = await octets(blob)
    bilan.documents++
  }
  fichiers['sauvegarde.json'] = strToU8(JSON.stringify({ ...s, medias: bilan }))
  fichiers['LISEZMOI.txt'] = strToU8(
    `Sauvegarde Prospect’Immo du ${new Date(s.creeLe).toLocaleString('fr-BE')}\n` +
      `${bilan.photos} photo(s), ${bilan.documents} document(s).\n` +
      `Pour restaurer : Prospect’Immo → Plus → Import / export → Restaurer une sauvegarde, puis choisir ce fichier .zip.\n`,
  )
  return { zip: zipSync(fichiers, { level: 6 }), bilan, sauvegarde: s }
}

/**
 * Restaure un .zip complet : d'abord les fiches (même règle « sans écraser » que restaurer()),
 * puis les photos et documents manquants sur cet appareil. Ils repartent ensuite vers le serveur
 * avec la synchronisation habituelle.
 */
export async function restaurerZip(db: LinkimmoDB, zip: Uint8Array): Promise<BilanRestauration & { photos: number; documents: number }> {
  const { unzipSync, strFromU8 } = await import('fflate')
  let contenu: Record<string, Uint8Array>
  try {
    contenu = unzipSync(zip)
  } catch {
    throw new Error('Ce fichier .zip est illisible ou incomplet.')
  }
  const json = contenu['sauvegarde.json']
  if (!json) throw new Error('Ce .zip ne contient pas de sauvegarde Prospect’Immo.')
  const s = lireSauvegarde(strFromU8(json))
  const bilan = await restaurer(db, s)
  const mime = (nom: string) => (nom.endsWith('.webp') ? 'image/webp' : nom.endsWith('.png') ? 'image/png' : 'image/jpeg')
  const idDe = (chemin: string) => chemin.split('/').pop()!.replace(/\.[^.]+$/, '')

  const photos = new Map<string, { image: Blob | null; miniature: Blob | null }>()
  for (const [chemin, o] of Object.entries(contenu)) {
    if (!chemin.startsWith('photos/') || chemin.endsWith('/')) continue
    const id = idDe(chemin)
    const e = photos.get(id) ?? { image: null, miniature: null }
    const blob = new Blob([o as BlobPart], { type: mime(chemin) })
    if (chemin.startsWith('photos/miniatures/')) e.miniature = blob
    else e.image = blob
    photos.set(id, e)
  }
  let nPhotos = 0
  let nDocs = 0
  const pieces = new Map(((s.tables.piecesJointes ?? []) as unknown as PieceJointe[]).map((d) => [d.id, d]))
  await db.transaction('rw', [db.photosLocales, db.fichiers], async () => {
    for (const [id, e] of photos) {
      if (await db.photosLocales.get(id)) continue
      await db.photosLocales.put({ id, image: e.image ?? e.miniature, miniature: e.miniature ?? e.image })
      nPhotos++
    }
    for (const [chemin, o] of Object.entries(contenu)) {
      if (!chemin.startsWith('documents/') || chemin.endsWith('/')) continue
      const id = chemin.slice('documents/'.length).split('__')[0]!
      if (await db.fichiers.get(id)) continue
      await db.fichiers.put({ id, blob: new Blob([o as BlobPart], { type: pieces.get(id)?.mime ?? 'application/octet-stream' }) })
      nDocs++
    }
  })
  return { ...bilan, photos: nPhotos, documents: nDocs }
}
