// @vitest-environment node
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { empreinte } from '@/domain/doublons'
import { preparerImport } from '@/domain/importation'
import { LinkimmoDB } from './db'
import { ContactRepository, contactVide } from './repositories/contacts'
import { annulerImport, importerContacts, importsPasses } from './repositories/importation'
import { InteractionRepository } from './repositories/interactions'
import { creerSauvegarde, creerSauvegardeZip, octets, lireSauvegarde, restaurer, restaurerZip } from './sauvegarde'

let db: LinkimmoDB
beforeEach(() => {
  db = new LinkimmoDB(`test-${crypto.randomUUID()}`)
})

describe('Sauvegarde et restauration', () => {
  it('sauvegarde tout (sauf la démo) et restaure sans écraser ce qui est plus récent', async () => {
    const contacts = new ContactRepository(db)
    const marc = await contacts.creer({ ...contactVide(), prenom: 'Marc', nom: 'Dupont' })
    await new InteractionRepository(db).creer({ contactId: marc.id, pisteId: null, type: 'appel', resultat: 'interesse', commentaire: 'ok', date: new Date().toISOString(), relanceAt: null, numero: null })
    await contacts.creer({ ...contactVide(), nom: 'Démo' }, { demo: true })
    const s = lireSauvegarde(JSON.stringify(await creerSauvegarde(db)))
    expect(s.tables.contacts).toHaveLength(1)
    expect(s.tables.interactions).toHaveLength(1)
    expect(s.tables.contacts![0]).not.toHaveProperty('_recherche') // champs recalculés : pas sauvegardés
    expect(await db.meta.get('sauvegarde.derniere')).toBeDefined()

    // Sur un nouvel appareil vide : tout revient, avec la recherche recalculée, prêt à partir au serveur
    const neuf = new LinkimmoDB(`test-${crypto.randomUUID()}`)
    expect(await restaurer(neuf, s)).toEqual({ restaurees: 2, ignorees: 0 })
    expect((await neuf.contacts.get(marc.id))!._recherche).toContain('dupont')
    expect(await neuf.outbox.count()).toBe(2)
    expect(await neuf.journal.count()).toBeGreaterThan(0)

    // Une fiche modifiée depuis la sauvegarde n'est pas écrasée
    await new Promise((r) => setTimeout(r, 5))
    await contacts.modifier(marc.id, { nom: 'Dupont-Renard' })
    expect(await restaurer(db, s)).toMatchObject({ restaurees: 0 })
    expect((await contacts.get(marc.id))!.nom).toBe('Dupont-Renard')
  })

  it('refuse un fichier qui n’est pas une sauvegarde', () => {
    expect(() => lireSauvegarde('{"a":1}')).toThrow(/pas une sauvegarde/)
    expect(() => lireSauvegarde('pas du json')).toThrow(/illisible/)
  })
})

describe('Import de contacts', () => {
  it('importe, ignore les doublons, et peut être annulé', async () => {
    const contacts = new ContactRepository(db)
    const marc = await contacts.creer({ ...contactVide(), prenom: 'Marc', nom: 'Dupont', telephones: [{ numero: '0472 18 90 33' }] })
    const existants = (await db.contacts.toArray()).map((c) => ({ id: c.id, empreinte: c._empreinte ?? empreinte(c) }))
    const p = preparerImport(
      [
        ['Dupont', '0472189033'],
        ['Claes', '0478554433'],
        ['Lambert', '071456789'],
      ],
      ['nom', 'telephone'],
      existants,
    )
    const r = await importerContacts(p.lignes, { doublons: 'ignorer', etiquette: 'import 2026-10-02 14h00' }, db)
    expect(r).toMatchObject({ creees: 2, ignorees: 1 })
    expect(await importsPasses(db)).toEqual([{ etiquette: 'import 2026-10-02 14h00', fiches: 2 }])
    expect(await annulerImport('import 2026-10-02 14h00', db)).toBe(2)
    expect((await contacts.tous()).filter((c) => !c.archivedAt).map((c) => c.id)).toEqual([marc.id])
  })
})

describe('Audit : sauvegarde et restauration sur un appareil vierge', () => {
  it('un dossier d’annonce complet (vérifications, annonceur, prix, relances, historique) revient à l’identique', async () => {
    const { PisteRepository } = await import('./repositories/pistes')
    const { InteractionRepository } = await import('./repositories/interactions')
    const source = new LinkimmoDB(`audit-src-${crypto.randomUUID()}`)
    const pr = new PisteRepository(source)
    const p = await pr.creerDepuisTerrain({
      categorie: 'annonce', source: null, telephone: '0471 00 00 00', nomProprietaire: 'Test', adresse: { rue: 'Rue Test', numero: '1', boite: '', cp: '6000', ville: 'Charleroi' },
      position: null, adresseAChercher: false, typeBien: null, prix: 250000, sourceUrl: 'https://www.immoweb.be/fr/annonce/x/1', indices: [], notes: 'note', photos: [], objectif: 'mandat',
    })
    await pr.modifier(p.id, { annonceur: { type: 'agence', nom: 'Agence Test', telephone: '071', email: '' }, miseEnVenteReelle: '2026-01-01T09:00:00.000Z' })
    await pr.verifierAnnonce((await pr.get(p.id))!, { resultat: 'prix', prix: 230000, prochaine: new Date('2027-01-15T08:00:00.000Z') })
    await new InteractionRepository(source).enregistrerResultat({ contactId: p.contactId, pisteId: p.id, type: 'appel', resultat: 'pas_reponse', relance: new Date('2027-01-10T08:00:00.000Z') })
    const avant = (await pr.get(p.id))!

    const fichier = JSON.stringify(await creerSauvegarde(source))
    const vierge = new LinkimmoDB(`audit-dst-${crypto.randomUUID()}`)
    const bilan = await restaurer(vierge, lireSauvegarde(fichier))
    expect(bilan.ignorees).toBe(0)
    const apres = (await new PisteRepository(vierge).get(p.id))!
    for (const champ of ['annonceur', 'miseEnVenteReelle', 'verifications', 'historiquePrix', 'prix', 'prochaineRelanceAt', 'prochaineAction', 'veilleProchaine', 'tentatives', 'notes'] as const)
      expect(apres[champ]).toEqual(avant[champ])
    expect(await vierge.interactions.count()).toBe(1)
    expect(await vierge.contacts.count()).toBe(1)
    expect(await vierge.biens.count()).toBe(1)
    // Les fiches restaurées repartent vers le serveur
    expect(await vierge.outbox.count()).toBeGreaterThan(0)
  })
})

describe('Étape 7 : sauvegarde ZIP complète et restauration sur un environnement vierge', () => {
  it('le .zip contient les fiches, les photos et les documents, et tout revient sur un appareil vide', async () => {
    const { unzipSync, strFromU8 } = await import('fflate')
    const { BienRepository, bienVide } = await import('./repositories/biens')
    const { PhotoRepository } = await import('./repositories/photos')
    const { PieceJointeRepository } = await import('./repositories/piecesJointes')
    const contacts = new ContactRepository(db)
    const marc = await contacts.creer({ ...contactVide(), prenom: 'Marc', nom: 'Fictif' })
    const bien = await new BienRepository(db).creer({ ...bienVide(), rue: 'Rue Fictive', numero: '1', codePostal: '6000', commune: 'Charleroi' } as never)
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5])
    const [photo] = await new PhotoRepository(db).ajouter(bien.id, null, [
      { image: new Blob([jpeg], { type: 'image/jpeg' }), miniature: new Blob([jpeg.slice(0, 4)], { type: 'image/jpeg' }), largeur: 10, hauteur: 10 },
    ])
    const pdf = new File([new TextEncoder().encode('%PDF-1.4 compromis fictif')], 'compromis fictif.pdf', { type: 'application/pdf' })
    const doc = await new PieceJointeRepository(db).ajouterFichier('contacts', marc.id, pdf)

    const { zip, bilan } = await creerSauvegardeZip(db)
    expect(bilan).toEqual({ photos: 1, documents: 1, manquants: 0 })
    const fichiers = unzipSync(zip)
    expect(Object.keys(fichiers).sort()).toEqual(
      ['LISEZMOI.txt', `documents/${doc.id}__compromis_fictif.pdf`, `photos/${photo!.id}.jpg`, `photos/miniatures/${photo!.id}.jpg`, 'sauvegarde.json'].sort(),
    )
    expect(JSON.parse(strFromU8(fichiers['sauvegarde.json']!)).tables.contacts).toHaveLength(1)

    // Environnement vierge : nouvelle base, rien dedans
    const neuf = new LinkimmoDB(`test-${crypto.randomUUID()}`)
    expect(await neuf.contacts.count()).toBe(0)
    const r = await restaurerZip(neuf, zip)
    expect(r).toMatchObject({ photos: 1, documents: 1, ignorees: 0 })
    expect((await neuf.contacts.get(marc.id))!.nom).toBe('Fictif')
    expect(await neuf.photos.get(photo!.id)).toBeDefined()
    const image = (await neuf.photosLocales.get(photo!.id))!.image!
    expect(await octets(image)).toEqual(jpeg)
    expect((await neuf.photosLocales.get(photo!.id))!.miniature!.size).toBe(4)
    const blob = (await neuf.fichiers.get(doc.id))!.blob
    expect(new TextDecoder().decode(await octets(blob))).toBe('%PDF-1.4 compromis fictif')
    expect(blob.type).toBe('application/pdf')

    // Restaurer deux fois ne duplique rien
    expect(await restaurerZip(neuf, zip)).toMatchObject({ restaurees: 0, photos: 0, documents: 0 })
  })

  it('refuse un .zip qui n’est pas une sauvegarde', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    await expect(restaurerZip(db, zipSync({ 'autre.txt': strToU8('x') }))).rejects.toThrow(/ne contient pas/)
    await expect(restaurerZip(db, new Uint8Array([1, 2, 3]))).rejects.toThrow(/illisible/)
  })
})
