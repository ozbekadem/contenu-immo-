import { lazy } from 'react'
import { createBrowserRouter, createMemoryRouter, RouterProvider, type RouteObject } from 'react-router'
import AccueilPage from '@/features/accueil/AccueilPage'
import AujourdhuiPage from '@/features/aujourdhui/AujourdhuiPage'
import { ConnexionPage, NouveauMotDePassePage } from '@/features/auth/ConnexionPage'
import { AuthProvider, useAuth } from './auth'
import { EcranVerrou } from './EcranVerrou'
import { Layout } from './Layout'
import { ThemeProvider } from './theme'
import { UpdatePrompt } from './UpdatePrompt'
import { ZoneConfirmation } from '@/components/ui/Confirmation'

// L'accueil est chargé immédiatement ; les autres écrans à la demande (ouverture plus rapide).
const ProspectionPage = lazy(() => import('@/features/prospection/ProspectionPage'))
const PlusPage = lazy(() => import('@/features/plus/PlusPage'))
const ParametresPage = lazy(() => import('@/features/parametres/ParametresPage'))
const RepererPage = lazy(() => import('@/features/reperer/RepererPage'))
const ContactsPage = lazy(() => import('@/features/contacts/ContactsPage'))
const ContactPage = lazy(() => import('@/features/contacts/ContactPage'))
const ContactFormPage = lazy(() => import('@/features/contacts/ContactFormPage'))
const PistePage = lazy(() => import('@/features/prospection/PistePage'))
const BiensPage = lazy(() => import('@/features/biens/BiensPage'))
const BienPage = lazy(() => import('@/features/biens/BienPage'))
const InstallerPage = lazy(() => import('@/features/installer/InstallerPage'))
const ImportExportPage = lazy(() => import('@/features/importexport/ImportExportPage'))
const EquipePage = lazy(() => import('@/features/equipe/EquipePage'))
const RevuePage = lazy(() => import('@/features/equipe/RevuePage'))
const DoublonsPage = lazy(() => import('@/features/equipe/DoublonsPage'))
const CommunicationPage = lazy(() => import('@/features/communication/CommunicationPage'))
const NouvelleCampagnePage = lazy(() => import('@/features/communication/NouvelleCampagnePage'))
const CampagnePage = lazy(() => import('@/features/communication/CampagnePage'))
const MarchePage = lazy(() => import('@/features/marche/MarchePage'))
const AgendaPage = lazy(() => import('@/features/agenda/AgendaPage'))
const SessionPage = lazy(() => import('@/features/session/SessionPage'))
const ArgumentairesPage = lazy(() => import('@/features/argumentaires/ArgumentairesPage'))
const AidePage = lazy(() => import('@/features/aide/Aide'))

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <AccueilPage /> },
      { path: 'suggestions', element: <AujourdhuiPage /> },
      { path: 'prospection', element: <ProspectionPage /> },
      { path: 'a-acheter', element: <ProspectionPage objectif="achat" /> },
      { path: 'mandats', element: <ProspectionPage objectif="mandat" /> },
      { path: 'reperer', element: <RepererPage /> },
      { path: 'pistes/:id', element: <PistePage /> },
      { path: 'session', element: <SessionPage /> },
      { path: 'argumentaires', element: <ArgumentairesPage /> },
      { path: 'contacts', element: <ContactsPage /> },
      { path: 'contacts/nouveau', element: <ContactFormPage /> },
      { path: 'contacts/:id', element: <ContactPage /> },
      { path: 'contacts/:id/modifier', element: <ContactFormPage key="modifier" /> },
      { path: 'agenda', element: <AgendaPage /> },
      { path: 'outils', element: <PlusPage /> },
      { path: 'plus', element: <PlusPage /> },
      { path: 'biens', element: <BiensPage /> },
      { path: 'carte', element: <BiensPage carte /> },
      { path: 'biens/:id', element: <BienPage /> },
      { path: 'marche', element: <MarchePage /> },
      { path: 'communication', element: <CommunicationPage /> },
      { path: 'communication/nouvelle', element: <NouvelleCampagnePage /> },
      { path: 'communication/:id', element: <CampagnePage /> },
      { path: 'equipe', element: <EquipePage /> },
      { path: 'revue', element: <RevuePage /> },
      { path: 'doublons', element: <DoublonsPage /> },
      { path: 'import-export', element: <ImportExportPage /> },
      { path: 'installer', element: <InstallerPage /> },
      { path: 'parametres', element: <ParametresPage /> },
      { path: 'aide', element: <AidePage /> },
      { path: '*', element: <AccueilPage /> },
    ],
  },
]

// L'aperçu de démonstration tourne dans un cadre sans barre d'adresse : navigation en mémoire.
const router = import.meta.env.MODE === 'apercu' ? createMemoryRouter(routes) : createBrowserRouter(routes)

/** Affiche l'application si l'utilisateur est connecté (ou en mode local), sinon l'écran de connexion. */
function Portail() {
  const { etat } = useAuth()
  switch (etat.etape) {
    case 'chargement':
      return null
    case 'deconnecte':
      return <ConnexionPage message={etat.message} />
    case 'mot_de_passe':
      return <NouveauMotDePassePage />
    default:
      return <RouterProvider router={router} />
  }
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Portail />
        <EcranVerrou />
      </AuthProvider>
      {import.meta.env.MODE !== 'apercu' && <UpdatePrompt />}
      <ZoneConfirmation />
    </ThemeProvider>
  )
}
