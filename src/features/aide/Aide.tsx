import { BookOpen, ChevronDown, CircleHelp, LifeBuoy, Search } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { Card, SectionTitle } from '@/components/ui/Card'
import { Feuille } from '@/components/ui/Feuille'
import { PageHeader } from '@/components/ui/PageHeader'
import { GUIDES, QUESTIONS, guidePour, questionsPour, type GuideEcran, type Question } from './contenu'

function Etapes({ etapes }: { etapes: string[] }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {etapes.map((e, i) => (
        <li key={i} className="flex gap-3">
          <span className="degrade grid size-6 shrink-0 place-items-center rounded-full text-xs font-extrabold text-white">{i + 1}</span>
          <span className="text-[15px] leading-snug">{e}</span>
        </li>
      ))}
    </ol>
  )
}

function BlocGuide({ guide }: { guide: GuideEcran }) {
  return (
    <div className="rounded-3xl bg-primaire-doux/60 p-4">
      <p className="mb-3 text-[15px] font-semibold text-primaire-texte">{guide.resume}</p>
      <Etapes etapes={guide.etapes} />
    </div>
  )
}

function ListeQuestions({ questions }: { questions: Question[] }) {
  return (
    <div className="flex flex-col gap-2">
      {questions.map((q) => (
        <details key={q.q} className="group rounded-2xl bg-surface-2 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
            {q.q}
            <ChevronDown className="size-5 shrink-0 text-doux transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <p className="mt-2 text-[15px] leading-snug text-doux">{q.r}</p>
        </details>
      ))}
    </div>
  )
}

function Contact() {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-surface-2 p-4">
      <LifeBuoy className="mt-0.5 size-5 shrink-0 text-primaire-texte" aria-hidden />
      <p className="text-sm leading-snug text-doux">
        <span className="font-bold text-texte">Toujours bloqué ?</span> Contactez l’administrateur de l’agence : il peut vérifier votre compte, vos accès et
        vous aider à distance.
      </p>
    </div>
  )
}

function Titre({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 mt-5 text-sm font-extrabold uppercase tracking-wide text-doux">{children}</h3>
}

/** Contenu du panneau d'aide pour un écran donné. */
function PanneauAide({ chemin, versAideComplete }: { chemin: string; versAideComplete?: () => void }) {
  const guide = guidePour(chemin)
  const questions = useMemo(() => questionsPour(chemin).slice(0, guide ? 5 : 8), [chemin, guide])
  return (
    <>
      {guide && (
        <>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-doux">Sur cet écran : {guide.titre}</h3>
          <BlocGuide guide={guide} />
        </>
      )}
      <Titre>Questions fréquentes</Titre>
      <ListeQuestions questions={questions} />
      {versAideComplete && (
        <Link to="/aide" onClick={versAideComplete} className="presse mt-3 flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface-2 text-sm font-bold text-primaire-texte">
          <BookOpen className="size-5" aria-hidden />
          Toute l’aide, écran par écran
        </Link>
      )}
      <div className="mt-4">
        <Contact />
      </div>
    </>
  )
}

/**
 * Bouton « ? » qui ouvre l'aide de l'écran affiché.
 * `chemin` force l'écran (écran de connexion, hors du routeur) ; sinon l'adresse actuelle est utilisée.
 */
export function BoutonAide({ chemin, variante = 'rond' }: { chemin?: string; variante?: 'rond' | 'texte' | 'menu' }) {
  const [ouverte, setOuverte] = useState(false)
  const fermer = useCallback(() => setOuverte(false), [])
  const contenu = chemin ? <PanneauAide chemin={chemin} /> : <PanneauAideRoute fermer={fermer} />

  const bouton =
    variante === 'texte' ? (
      <button type="button" onClick={() => setOuverte(true)} className="presse mx-auto flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold text-primaire-texte">
        <CircleHelp className="size-5" aria-hidden />
        Besoin d’aide pour vous connecter ?
      </button>
    ) : variante === 'menu' ? (
      <button
        type="button"
        onClick={() => setOuverte(true)}
        className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-doux transition-colors hover:bg-surface-2 hover:text-texte"
      >
        <CircleHelp className="size-5" aria-hidden />
        Aide sur cet écran
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOuverte(true)}
        aria-label="Aide"
        title="Aide"
        className="presse flex h-9 items-center gap-1.5 rounded-full bg-surface px-3 text-sm font-bold text-primaire-texte shadow-carte ring-1 ring-bord/60 dark:shadow-none"
      >
        <CircleHelp className="size-[18px]" strokeWidth={2.4} aria-hidden />
        Aide
      </button>
    )

  return (
    <>
      {bouton}
      <Feuille titre="Aide" ouverte={ouverte} fermer={fermer}>
        {contenu}
      </Feuille>
    </>
  )
}

function PanneauAideRoute({ fermer }: { fermer: () => void }) {
  const { pathname } = useLocation()
  return <PanneauAide chemin={pathname} versAideComplete={pathname === '/aide' ? undefined : fermer} />
}

const sansAccents = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Écran « Aide » complet : recherche, questions fréquentes et guide de chaque écran. */
export default function AidePage() {
  const [recherche, setRecherche] = useState('')
  const r = sansAccents(recherche.trim())
  const questions = r ? QUESTIONS.filter((q) => sansAccents(q.q + ' ' + q.r).includes(r)) : QUESTIONS
  const guides = GUIDES.filter((g) => g.chemin !== '/aide' && (!r || sansAccents([g.titre, g.resume, ...g.etapes].join(' ')).includes(r)))

  return (
    <>
      <PageHeader titre="Aide" sousTitre="Le mode d’emploi, écran par écran" />
      <div className="relative mb-5">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-doux" aria-hidden />
        <input
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher : mot de passe, photo, campagne…"
          className="h-12 w-full rounded-2xl bg-surface pl-11 pr-4 text-[15px] shadow-carte outline-none ring-1 ring-bord/60 focus:ring-2 focus:ring-primaire dark:shadow-none"
        />
      </div>

      <div className="flex flex-col gap-4">
        {questions.length > 0 && (
          <Card>
            <SectionTitle>Questions fréquentes</SectionTitle>
            <ListeQuestions questions={questions} />
          </Card>
        )}
        {guides.length > 0 && (
          <Card>
            <SectionTitle>Écran par écran</SectionTitle>
            <div className="flex flex-col gap-2">
              {guides.map((g) => (
                <details key={g.chemin} className="group rounded-2xl bg-surface-2 px-4 py-3" open={!!r}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                    <span>
                      <span className="block font-bold">{g.titre}</span>
                      <span className="block text-[13px] text-doux">{g.resume}</span>
                    </span>
                    <ChevronDown className="size-5 shrink-0 text-doux transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="mt-3">
                    <Etapes etapes={g.etapes} />
                  </div>
                </details>
              ))}
            </div>
          </Card>
        )}
        {questions.length === 0 && guides.length === 0 && <p className="py-6 text-center text-doux">Aucun résultat pour « {recherche} ».</p>}
        <Contact />
      </div>
    </>
  )
}
