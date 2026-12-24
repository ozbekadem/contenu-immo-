import { ChevronsLeft, ChevronsRight, Plus, Wrench } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { IndicateurSync } from '@/components/IndicateurSync'
import { BoutonAide } from '@/features/aide/Aide'
import { MenuContactGlobal, RetourAction } from '@/features/actions/Actions'
import { useSuivables } from '@/features/aujourdhui/useSuivables'
import { mettreAJourPastille } from '@/services/notifications'
import { MODULES, ONGLETS } from './navigation'
import logo from '@/assets/logo.svg'

function Logo({ sombre = false, reduit = false }: { sombre?: boolean; reduit?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="Prospect’Immo, accueil">
      <img src={logo} alt="" className="size-9 rounded-xl" />
      {!reduit && (
        <span className={`text-lg font-extrabold tracking-tight ${sombre ? 'text-white' : ''}`}>
          Prospect<span className="text-primaire">’Immo</span>
        </span>
      )}
    </Link>
  )
}

/** « + Ajouter » : la capture rapide (photo, GPS, rien d'obligatoire). */
function BoutonAjouter({ className = '', reduit = false }: { className?: string; reduit?: boolean }) {
  // Depuis « À acheter » ou « Mandats », le choix de l'activité est déjà fait.
  const { pathname } = useLocation()
  const objectif = pathname === '/a-acheter' ? '?objectif=achat' : pathname === '/mandats' ? '?objectif=mandat' : ''
  return (
    <Link
      to={`/reperer${objectif}`}
      aria-label="Ajouter une maison"
      className={`presse flex items-center justify-center gap-2 font-extrabold ${className}`}
    >
      <Plus className="size-5" strokeWidth={2.8} aria-hidden />
      {!reduit && <span>Ajouter</span>}
    </Link>
  )
}

const CLE_BARRE = 'v2.barreReduite'
function lireBarreReduite() {
  try {
    return localStorage.getItem(CLE_BARRE) === '1'
  } catch {
    return false
  }
}

const lienBarre = (reduit: boolean) => ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-2xl text-sm font-semibold transition-colors ${reduit ? 'size-11 justify-center' : 'px-3.5 py-2.5'} ${
    isActive ? 'bg-white text-nuit shadow-carte' : 'text-white/75 hover:bg-white/10 hover:text-white'
  }`

/** Bandeau de la version de démonstration en ligne. */
function BandeauApercu() {
  return (
    <div className="degrade px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-center text-xs font-semibold text-white">
      Aperçu de démonstration · contacts fictifs · rien n’est envoyé, tout reste dans votre navigateur
    </div>
  )
}

/** Pastille sur l'icône de l'application installée : relances en retard + du jour. */
function Pastille() {
  const { liste } = useSuivables()
  const n = liste?.filter((s) => s.couleur === 'rouge' || s.couleur === 'orange').length
  useEffect(() => {
    if (n !== undefined) mettreAJourPastille(n)
  }, [n])
  return null
}

export function Layout() {
  const { pathname } = useLocation()
  // Capture terrain et formulaires : pas d'onglets ni de bouton flottant (place pour le bouton « Enregistrer »).
  // Fiche ouverte (dossier, bien, contact) : pas de bouton flottant, il masquerait le contenu.
  const fiche = /^\/(pistes|biens|contacts)\/[^/]+$/.test(pathname)
  const pleinEcran = pathname.startsWith('/reperer') || pathname.startsWith('/session') || pathname === '/communication/nouvelle' || /\/(nouveau|modifier)$/.test(pathname)

  const [reduite, setReduite] = useState(lireBarreReduite)
  const basculer = () =>
    setReduite((r) => {
      try {
        localStorage.setItem(CLE_BARRE, r ? '0' : '1')
      } catch {
        /* stockage indisponible */
      }
      return !r
    })

  return (
    <div className="flex min-h-dvh">
      {/* Barre latérale (tablette paysage et ordinateur) : repliable, le choix est mémorisé */}
      <aside
        className={`sticky top-3 m-3 hidden h-[calc(100dvh-1.5rem)] shrink-0 flex-col gap-5 overflow-y-auto rounded-[24px] bg-nuit py-5 text-white shadow-flottant transition-[width] duration-200 lg:flex ${
          reduite ? 'w-[76px] items-center px-2.5' : 'w-[292px] px-4'
        }`}
      >
        <div className={`flex items-center ${reduite ? 'flex-col gap-3' : 'justify-between'}`}>
          <Logo sombre reduit={reduite} />
          <div className={`flex items-center gap-1 ${reduite ? 'flex-col' : ''}`}>
            <IndicateurSync />
            <button
              type="button"
              onClick={basculer}
              title={reduite ? 'Déplier le menu' : 'Replier le menu'}
              aria-label={reduite ? 'Déplier le menu' : 'Replier le menu'}
              className="grid size-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
            >
              {reduite ? <ChevronsRight className="size-5" aria-hidden /> : <ChevronsLeft className="size-5" aria-hidden />}
            </button>
          </div>
        </div>
        <BoutonAjouter reduit={reduite} className={`h-12 shrink-0 rounded-full bg-primaire text-white shadow-carte ${reduite ? 'w-12' : 'w-full'}`} />
        <nav className="flex flex-col gap-1" aria-label="Navigation principale">
          {ONGLETS.map(({ chemin, libelle, icone: Icone }) => (
            <NavLink key={chemin} to={chemin} end={chemin === '/'} className={lienBarre(reduite)} title={reduite ? libelle : undefined}>
              <Icone className="size-5 shrink-0" aria-hidden />
              {!reduite && libelle}
            </NavLink>
          ))}
        </nav>
        <div className="flex flex-col gap-1">
          {!reduite && <p className="px-3.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-white/45">Outils</p>}
          {reduite ? (
            <NavLink to="/outils" className={lienBarre(true)} title="Outils">
              <Wrench className="size-5" aria-hidden />
            </NavLink>
          ) : (
            MODULES.map(({ chemin, libelle, icone: Icone }) => (
              <NavLink key={chemin} to={chemin} className={lienBarre(false)}>
                <Icone className="size-[18px] shrink-0" aria-hidden />
                <span className="truncate">{libelle}</span>
              </NavLink>
            ))
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <Pastille />
        {import.meta.env.MODE === 'apercu' && <BandeauApercu />}
        {/* En-tête compact : smartphone et tablette portrait */}
        {!pleinEcran && (
          <header className="sticky top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between bg-fond px-4 pt-[env(safe-area-inset-top)] lg:hidden">
            <Logo />
            <div className="flex items-center gap-2">
              <IndicateurSync />
              <BoutonAide />
              <Link to="/outils" aria-label="Outils" className="presse grid size-10 place-items-center rounded-full bg-surface text-texte shadow-carte">
                <Wrench className="size-5" aria-hidden />
              </Link>
            </div>
          </header>
        )}

        <main
          key={pathname}
          className={`mx-auto w-full max-w-5xl flex-1 animate-apparition px-4 lg:px-10 lg:pb-10 lg:pt-8 ${pleinEcran ? 'pb-8 pt-[max(1rem,env(safe-area-inset-top))]' : 'pb-36 pt-2'}`}
        >
          <Suspense fallback={<div className="py-20 text-center text-doux">Chargement…</div>}>
            <Outlet />
          </Suspense>
        </main>

        <RetourAction />
        <MenuContactGlobal />

        {!pleinEcran && (
          <>
            {!fiche && <BoutonAjouter className="fixed bottom-[calc(6.25rem+env(safe-area-inset-bottom))] right-4 z-30 h-14 rounded-[22px] bg-primaire px-5 text-base text-white shadow-primaire lg:hidden" />}

            <nav
              aria-label="Onglets"
              className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 grid grid-cols-5 rounded-[28px] bg-surface/90 p-1.5 shadow-flottant ring-1 ring-bord/60 backdrop-blur-xl lg:hidden"
            >
              {ONGLETS.map(({ chemin, libelle, icone: Icone }) => (
                <NavLink
                  key={chemin}
                  to={chemin}
                  end={chemin === '/'}
                  className={({ isActive }) =>
                    `presse flex h-14 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[10.5px] font-bold transition-colors ${
                      isActive ? 'bg-nuit text-white' : 'text-doux'
                    }`
                  }
                >
                  <Icone className="size-[22px]" strokeWidth={2.2} aria-hidden />
                  {libelle}
                </NavLink>
              ))}
            </nav>
          </>
        )}
      </div>
    </div>
  )
}
