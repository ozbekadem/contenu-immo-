import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { empreinte } from '@/domain/doublons'
import { preparerImport } from '@/domain/importation'
import { LinkimmoDB } from './db'
import { ContactRepository, contactVide } from './repositories/contacts'
import { annulerImport, importerContacts, importsPasses } from './repositories/importation'
import { InteractionRepository } from './repositories/interactions'
import { creerSauvegarde, lireSauvegarde, restaurer } from './sauvegarde'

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
