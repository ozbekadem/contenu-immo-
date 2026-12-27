import { ChevronDown, ChevronsLeft, ChevronsRight, Ellipsis, Plus } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { IndicateurSync } from '@/components/IndicateurSync'
import { BoutonAide } from '@/features/aide/Aide'
import { MenuContactGlobal, RetourAction } from '@/features/actions/Actions'
import { useSuivables } from '@/features/aujourdhui/useSuivables'
import { mettreAJourPastille } from '@/services/notifications'
import { MODULES, ONGLETS } from './navigation'
import { PUSH_TEST } from '@/services/serveurTest'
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
  const pleinEcran = pathname.startsWith('/reperer') || pathname.startsWith('/session') || pathname === '/communication/nouvelle' || /\/(nouveau|modifier)$/.test(pathname)

  const [reduite, setReduite] = useState(lireBarreReduite)
  // Rubrique « Plus » repliable (fermée par défaut, choix mémorisé)
  const [plusOuvert, setPlusOuvert] = useState(() => {
    try {
      return localStorage.getItem('v2.plusOuvert') === '1'
    } catch {
      return false
    }
  })
  const basculerPlus = () =>
    setPlusOuvert((o) => {
      try {
        localStorage.setItem('v2.plusOuvert', o ? '0' : '1')
      } catch {
        /* stockage indisponible */
      }
      return !o
    })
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
          {reduite ? (
            <NavLink to="/plus" className={lienBarre(true)} title="Plus">
              <Ellipsis className="size-5" aria-hidden />
            </NavLink>
          ) : (
            <>
              <button
                type="button"
                onClick={basculerPlus}
                aria-expanded={plusOuvert}
                className="flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-white/75 hover:bg-white/10 hover:text-white"
              >
                <span className="flex items-center gap-3">
                  <Ellipsis className="size-5" aria-hidden /> Plus
                </span>
                <ChevronDown className={`size-4 transition-transform ${plusOuvert ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {plusOuvert &&
                MODULES.map(({ chemin, libelle, icone: Icone }) => (
                  <NavLink key={chemin} to={chemin} className={lienBarre(false)}>
                    <Icone className="size-[18px] shrink-0" aria-hidden />
                    <span className="truncate">{libelle}</span>
                  </NavLink>
                ))}
            </>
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
              <Link to="/plus" aria-label="Plus" className="presse grid size-10 place-items-center rounded-full bg-surface text-texte shadow-carte">
                <Ellipsis className="size-5" aria-hidden />
              </Link>
            </div>
          </header>
        )}

        <main
          key={pathname}
          className={`mx-auto w-full max-w-5xl flex-1 animate-apparition px-4 lg:px-10 lg:pb-10 lg:pt-8 ${pleinEcran ? 'pb-8 pt-[max(1rem,env(safe-area-inset-top))]' : 'pb-32 pt-2'}`}
        >
          {PUSH_TEST && (
            <div className="mb-2 rounded-xl bg-[#b42318] px-3 py-1.5 text-center text-xs font-extrabold text-white">VERSION DE TEST · données fictives · pas ta production</div>
          )}
          <Suspense fallback={<div className="py-20 text-center text-doux">Chargement…</div>}>
            <Outlet />
          </Suspense>
        </main>

        <RetourAction />
        <MenuContactGlobal />

        {!pleinEcran && (
          <>
            <nav
              aria-label="Onglets"
              className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 grid grid-cols-6 rounded-[28px] bg-surface/90 p-1.5 shadow-flottant ring-1 ring-bord/60 backdrop-blur-xl lg:hidden"
            >
              {/* « + » au centre de la barre : il ne recouvre jamais le contenu (fini le bouton flottant). */}
              {[...ONGLETS.slice(0, 2), null, ...ONGLETS.slice(2)].map((o) =>
                o === null ? (
                  <BoutonAjouter key="ajouter" reduit className="mx-auto my-auto size-14 rounded-full bg-primaire text-white shadow-primaire" />
                ) : (
                  <NavLink
                    key={o.chemin}
                    to={o.chemin}
                    end={o.chemin === '/'}
                    className={({ isActive }) =>
                      `presse flex h-14 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[10px] font-bold transition-colors ${
                        isActive ? 'bg-nuit text-white' : 'text-doux'
                      }`
                    }
                  >
                    <o.icone className="size-[22px]" strokeWidth={2.2} aria-hidden />
                    {o.libelle}
                  </NavLink>
                ),
              )}
            </nav>
          </>
        )}
      </div>
    </div>
  )
}
