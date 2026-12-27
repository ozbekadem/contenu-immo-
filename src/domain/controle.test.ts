import { describe, expect, it } from 'vitest'
import { controlerProspects } from './controle'

const m = new Date(2027, 0, 10, 10)
const iso = (j: number) => new Date(2027, 0, 10 + j, 9).toISOString()
const piste = (id: string, p: Record<string, unknown> = {}) =>
  ({ id, contactId: null, statut: 'en_cours', archivedAt: null, categorie: 'maison_vide', prochaineRelanceAt: iso(2), prochaineAction: 'appeler', cloture: null, veilleProchaine: null, ...p }) as never
const contact = (id: string, c: Record<string, unknown> = {}) => ({ id, archivedAt: null, nePasContacter: false, prochaineRelanceAt: null, ...c }) as never
const motifs = (b: ReturnType<typeof controlerProspects>, cle: string) => b.anomalies.find((a) => a.cle === cle)?.motifs ?? []

describe('Contrôle quotidien : aucun prospect oublié', () => {
  it('tout est à jour : aucune anomalie (l’encart reste caché)', () => {
    const b = controlerProspects({ pistes: [piste('1', { contactId: 'c' })], contacts: [contact('c')] }, m)
    expect(b.anomalies).toHaveLength(0)
  })
  it('contact commercial sans bien ni prochaine action', () => {
    const b = controlerProspects({ pistes: [], contacts: [contact('c')] }, m)
    expect(motifs(b, 'c-c')).toEqual(['sans_action'])
  })
  it('contact sans bien avec une relance à venir : rien à signaler', () => {
    expect(controlerProspects({ pistes: [], contacts: [contact('c', { prochaineRelanceAt: iso(1) })] }, m).anomalies).toHaveLength(0)
  })
  it('contact avec plusieurs dossiers actifs : chaque dossier est contrôlé', () => {
    const b = controlerProspects({ pistes: [piste('1', { contactId: 'c' }), piste('2', { contactId: 'c', prochaineRelanceAt: iso(-3) }), piste('3', { contactId: 'c', prochaineRelanceAt: null })], contacts: [contact('c')] }, m)
    expect(motifs(b, 'p-1')).toEqual([])
    expect(motifs(b, 'p-2')).toEqual(['retard'])
    expect(motifs(b, 'p-3')).toEqual(['sans_action'])
  })
  it('client à rappeler aujourd’hui, dossier prévu plus tard : le rappel du client en retard est signalé', () => {
    const b = controlerProspects({ pistes: [piste('1', { contactId: 'c', prochaineRelanceAt: iso(20) })], contacts: [contact('c', { prochaineRelanceAt: iso(-1) })] }, m)
    expect(motifs(b, 'c-c')).toEqual(['retard'])
    expect(motifs(b, 'p-1')).toEqual([])
  })
  it('prospect enregistré sans prochaine action (date ou action manquante)', () => {
    const b = controlerProspects({ pistes: [piste('1', { prochaineRelanceAt: null }), piste('2', { prochaineAction: null })], contacts: [] }, m)
    expect(motifs(b, 'p-1')).toEqual(['sans_action'])
    expect(motifs(b, 'p-2')).toEqual(['sans_action'])
  })
  it('relance ignorée depuis plus de 60 jours : en retard ET oubliée', () => {
    const b = controlerProspects({ pistes: [piste('1', { prochaineRelanceAt: iso(-75) })], contacts: [] }, m)
    expect(motifs(b, 'p-1')).toEqual(['retard', 'oublie'])
    expect(b.anomalies[0]!.joursRetard).toBe(75)
  })
  it('« Ne plus contacter » avec un dossier encore actif : signalé pour décision', () => {
    const b = controlerProspects({ pistes: [piste('1', { contactId: 'c' })], contacts: [contact('c', { nePasContacter: true })] }, m)
    expect(motifs(b, 'p-1')).toEqual(['bloque'])
    expect(b.compte.bloque).toBe(1)
  })
  it('dossier clôturé ou archivé : plus contrôlé ; contact au suivi conclu : pas d’alerte', () => {
    const b = controlerProspects({ pistes: [piste('1', { contactId: 'c', prochaineRelanceAt: null, cloture: { motif: 'achete', le: '' }, statut: 'gagne' })], contacts: [contact('c')] }, m)
    expect(b.anomalies).toHaveLength(0)
  })
  it('vérification d’annonce en retard alors que l’appel est plus tard', () => {
    const b = controlerProspects({ pistes: [piste('1', { categorie: 'annonce', veilleProchaine: iso(-2) })], contacts: [] }, m)
    expect(motifs(b, 'p-1')).toEqual(['verification'])
  })
})
