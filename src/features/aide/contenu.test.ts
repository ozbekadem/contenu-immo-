import { describe, expect, it } from 'vitest'
import { guidePour, questionsPour } from './contenu'

describe('aide', () => {
  it('choisit le guide le plus précis pour chaque écran', () => {
    expect(guidePour('/')?.titre).toBe('Aujourd’hui')
    expect(guidePour('/contacts')?.titre).toBe('Contacts')
    expect(guidePour('/contacts/abc')?.titre).toBe('Fiche contact')
    expect(guidePour('/pistes/xyz')?.titre).toBe('Fiche d’une piste')
    expect(guidePour('/communication/nouvelle')?.titre).toBe('Communication')
    expect(guidePour('connexion')?.titre).toBe('Se connecter')
    expect(guidePour('/inconnu')).toBeUndefined()
  })
  it('met en avant les questions de connexion sur l’écran de connexion', () => {
    expect(questionsPour('connexion')[0]?.q).toMatch(/mot de passe/)
  })
  it('ne montre pas les questions de connexion dans l’application', () => {
    expect(questionsPour('/contacts').some((q) => q.ecrans?.includes('connexion'))).toBe(false)
  })
})
