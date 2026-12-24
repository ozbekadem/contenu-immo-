import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from './App'

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: () => {} }),
}))

function afficher(chemin = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [chemin] })
  return render(<RouterProvider router={router} />)
}

describe('Mise en page', () => {
  it("affiche les onglets du bas, le bouton « Ajouter » et le menu Outils", () => {
    afficher()
    const onglets = screen.getByRole('navigation', { name: 'Onglets' })
    for (const nom of ['Accueil', 'À acheter', 'Mandats', 'Carte', 'Agenda']) {
      expect(onglets).toHaveTextContent(nom)
    }
    expect(screen.getAllByRole('link', { name: /Ajouter une maison/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Outils' }).length).toBeGreaterThan(0)
  })

  it('garde tous les anciens écrans dans le menu Outils', async () => {
    afficher('/outils')
    expect(await screen.findByRole('heading', { level: 1, name: 'Outils' })).toBeInTheDocument()
    for (const nom of ['Toutes les pistes', 'Contacts', 'Biens', 'Argumentaires d’appel', 'Marché local', 'Communication', 'Paramètres', 'Aide']) {
      expect(screen.getAllByRole('link', { name: new RegExp(nom) }).length).toBeGreaterThan(0)
    }
  })

  it('ouvre les deux activités séparément', async () => {
    afficher('/a-acheter')
    expect(await screen.findByRole('heading', { level: 1, name: 'À acheter' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Portefeuille/ })).not.toBeInTheDocument()
  })

  it("affiche l'accueil avec les quatre compteurs cliquables", async () => {
    afficher()
    expect(screen.getByRole('heading', { level: 1, name: /^(Bonjour|Bon après-midi|Bonsoir)( \S+)? !$/ })).toBeInTheDocument()
    for (const libelle of ['Relances en retard', 'Relances du jour', 'Maisons à acheter', 'Mandats potentiels']) {
      expect(await screen.findByText(libelle)).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: /Maisons à acheter/ })).toHaveAttribute('href', '/a-acheter')
  })

  it('masque les onglets en mode capture terrain', async () => {
    afficher('/reperer')
    expect(await screen.findByRole('heading', { name: 'Ajouter une maison' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Onglets' })).not.toBeInTheDocument()
  })

  it('+ Ajouter : un seul choix, puis la photo', async () => {
    afficher('/reperer')
    expect(await screen.findByRole('button', { name: /Maison à acheter/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mandat potentiel/ })).toBeInTheDocument()
  })

  it('+ Ajouter depuis « À acheter » : directement la photo, le reste est facultatif', async () => {
    afficher('/reperer?objectif=achat')
    expect(await screen.findByRole('heading', { name: 'Maison à acheter' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Prendre une photo/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeEnabled()
    expect(screen.getByText(/Rechercher le propriétaire/)).toBeInTheDocument()
  })
})
