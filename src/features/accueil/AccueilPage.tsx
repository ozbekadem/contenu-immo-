import { CalendarClock, Check, ChevronDown, DoorOpen, Headset, KeyRound, Phone, Signpost, Wallet, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { objectifPiste, useActivite } from '@/app/activite'
import { useAuth } from '@/app/auth'
import { VignetteBien } from '@/components/Photos'
import { RelanceChoix } from '@/components/RelanceChoix'
import { Avatar } from '@/components/ui/Avatar'
import { Feuille } from '@/components/ui/Feuille'
import { contacts } from '@/data/repositories/contacts'
import { interactions } from '@/data/repositories/interactions'
import { pistes } from '@/data/repositories/pistes'
import { dateBe, debutJour, ecartJours, heureBe } from '@/domain/dates'
import { LIBELLE_ACTION } from '@/domain/resultats'
import { noterEchange, ouvrirMenuContact } from '@/features/actions/actions'
import { initiales } from '@/features/contacts/affichage'
import { ControleProspects } from './ControleProspects'
import { fileAppels, useSuivables, type Suivable } from '@/features/aujourdhui/useSuivables'

/** Les trois groupes de l'accueil, dans l'ordre où on les traite. */
export function grouperRelances<T extends Suivable>(liste: T[], maintenant: Date) {
  const aujourdhui = debutJour(maintenant).getTime()
  const demain = aujourdhui + 86_400_000
  const quand = (s: Suivable) => (s.prochaineRelanceAt ? new Date(s.prochaineRelanceAt).getTime() : Number.NEGATIVE_INFINITY)
  const actifs = liste.filter((s) => !s.contact?.nePasContacter).sort((a, b) => quand(a) - quand(b))
  return {
    // Sans date = en retard : un dossier actif ne peut jamais sortir du suivi.
    retard: actifs.filter((s) => quand(s) < aujourdhui),
    jour: actifs.filter((s) => quand(s) >= aujourdhui && quand(s) < demain),
    prochaines: actifs.filter((s) => quand(s) >= demain),
  }
}

/** Ligne de l'accueil : une relance, ou (étape 6) la vérification d'une annonce suivie à part. */
export type LigneAccueil = Suivable & { verification?: boolean }

/**
 * Relance téléphonique et vérification d'annonce coexistent : quand un dossier garde un appel
 * (ou un rendez-vous) programmé et que la vérification de son annonce tombe à une autre date,
 * la vérification a sa propre ligne. Pas de doublon quand la relance du dossier est déjà « Vérifier l'annonce ».
 */
export function lignesVerification(liste: Suivable[]): LigneAccueil[] {
  return liste
    .filter(({ piste }) => {
      if (!piste || piste.categorie !== 'annonce' || !piste.veilleProchaine || piste.cloture) return false
      // La relance du dossier est déjà « Vérifier l'annonce » : une seule ligne.
      return piste.prochaineAction !== 'verifier_annonce'
    })
    .map((s) => ({ ...s, cle: `v-${s.piste!.id}`, prochaineRelanceAt: s.piste!.veilleProchaine, verification: true }))
}

function salutation(d: Date): string {
  const h = d.getHours()
  return h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir'
}

function Compteur({ n, libelle, icone: Icone, ton, onClick, lien }: { n: number; libelle: string; icone: LucideIcon; ton: string; onClick?: () => void; lien?: string }) {
  const contenu = (
    <>
      <span className="flex items-center justify-between">
        <span className={`text-3xl font-extrabold tabular-nums ${ton}`}>{n}</span>
        <Icone className={`size-5 ${ton}`} aria-hidden />
      </span>
      <span className="mt-1 block text-[13px] font-semibold text-doux">{libelle}</span>
    </>
  )
  const classe = 'presse block rounded-2xl bg-surface p-4 text-left shadow-carte ring-1 ring-bord/60 dark:shadow-none'
  return lien ? (
    <Link to={lien} className={classe}>
      {contenu}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={classe}>
      {contenu}
    </button>
  )
}

const BOUTON = 'presse flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-bold lg:size-11 lg:gap-0'

function Ligne({ s, maintenant, reporter }: { s: LigneAccueil; maintenant: Date; reporter: (s: LigneAccueil) => void }) {
  const activite = useActivite()
  const navigate = useNavigate()
  const c = s.contact
  const joignable = !!c && !c.nePasContacter && (c._telNorm.length > 0 || c.emails.length > 0)
  const relance = s.prochaineRelanceAt ? new Date(s.prochaineRelanceAt) : null
  const ecart = relance ? ecartJours(maintenant, relance) : null
  const enRetard = ecart === null || ecart < 0
  const objectif = s.piste ? objectifPiste(s.piste, activite) : null
  const categorie = s.piste
    ? `${objectif === 'achat' ? 'À acheter' : 'Mandat'} · ${s.piste.categorie === 'annonce' ? 'Annonce' : 'Maison vide'}`
    : s.dossiersEnCours
      ? `Client · rappel personnel (${s.dossiersEnCours} dossier${s.dossiersEnCours > 1 ? 's' : ''} en cours)`
      : 'Portefeuille'
  const derniere = s.piste?.verifications?.at(-1)?.resultat
  const action = s.verification ? (derniere === 'remise' || derniere === 'agence' ? 'Réexaminer le dossier (annonce)' : 'Vérifier l’annonce') : s.piste?.prochaineAction ? LIBELLE_ACTION[s.piste.prochaineAction] : 'Relancer'
  const precise = !s.verification && relance && (s.piste ? s.piste.relanceHeure : s.contact?.relanceHeure) ? ` à ${heureBe(relance)}` : ''
  const echeance = (relance === null ? 'date à fixer' : ecart! < 0 ? `retard ${-ecart!} j · ${dateBe(relance)}` : ecart === 0 ? "aujourd'hui" : dateBe(relance)) + precise
  const IconeCat = s.piste ? (s.piste.categorie === 'annonce' ? Signpost : DoorOpen) : null

  return (
    <li className="flex flex-col gap-2 px-3 py-3 lg:flex-row lg:items-center lg:gap-3 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-bord/60">
      <button type="button" onClick={() => navigate(s.lien)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        {s.bienId ? (
          <span className="relative size-16 shrink-0 overflow-hidden rounded-2xl bg-surface-2">
            <span className="absolute inset-0 grid place-items-center text-doux">{IconeCat && <IconeCat className="size-6" aria-hidden />}</span>
            <VignetteBien bienId={s.bienId} className="relative size-16" />
          </span>
        ) : (
          <span className="grid size-16 shrink-0 place-items-center">
            <Avatar initiales={c ? initiales(c) : ''} cle={s.cle} couleur={s.couleur} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[15px] font-bold leading-snug">{s.titre}</span>
          <span className="block truncate text-xs text-doux">{categorie}</span>
          <span className={`mt-0.5 block truncate text-[13px] font-semibold ${enRetard ? 'text-suivi-rouge' : 'text-texte'}`}>
            {action} · {echeance}
          </span>
          <span className="block truncate text-[11px] text-doux">
            Dernier échange : {s.dernierContactAt ? dateBe(s.dernierContactAt) : 'aucun'}
            {(s.tentatives ?? 0) > 0 && ` · ${s.tentatives} tentative${(s.tentatives ?? 0) > 1 ? 's' : ''}`}
          </span>
        </span>
      </button>
      {/* Smartphone : trois boutons sous la ligne ; ordinateur : à droite */}
      <div className="grid grid-cols-3 gap-2 lg:flex lg:shrink-0 lg:items-center lg:gap-1.5">
        <button
          type="button"
          disabled={!joignable}
          onClick={() => joignable && ouvrirMenuContact(c!.id, null, s.piste?.id ?? null)}
          className={`${BOUTON} bg-primaire text-white disabled:bg-surface-2 disabled:text-doux`}
          aria-label={`Appeler · ${s.titre}`}
          title={c?.nePasContacter ? 'Ne plus contacter' : undefined}
        >
          <Phone className="size-[18px]" aria-hidden /> <span className="lg:hidden">Appeler</span>
        </button>
        <button type="button" onClick={() => reporter(s)} className={`${BOUTON} bg-surface-2 text-texte`} aria-label={`Reporter · ${s.titre}`}>
          <CalendarClock className="size-[18px]" aria-hidden /> <span className="lg:hidden">Reporter</span>
        </button>
        <button
          type="button"
          onClick={() => (s.verification ? navigate(s.lien, { state: { verifier: true } }) : noterEchange(c?.id ?? null, s.piste?.id ?? null))}
          className={`${BOUTON} bg-nuit text-white`} aria-label={`C’est fait · ${s.titre}`}>
          <Check className="size-[18px]" aria-hidden /> <span className="lg:hidden">Fait</span>
        </button>
      </div>
    </li>
  )
}

function Section({ id, titre, lignes, maintenant, reporter, ton = '' }: { id: string; titre: string; lignes: LigneAccueil[]; maintenant: Date; reporter: (s: LigneAccueil) => void; ton?: string }) {
  if (lignes.length === 0) return null
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className={`mb-2 px-1 text-sm font-bold uppercase tracking-wide ${ton || 'text-doux'}`}>
        {titre} <span className="font-semibold">({lignes.length})</span>
      </h2>
      <ul className="overflow-hidden rounded-3xl bg-surface shadow-carte ring-1 ring-bord/60 dark:shadow-none">
        {lignes.map((s) => (
          <Ligne key={s.cle} s={s} maintenant={maintenant} reporter={reporter} />
        ))}
      </ul>
    </section>
  )
}

/** V2 · Accueil : quatre compteurs, puis les dossiers à traiter (retards, aujourd'hui, prochaines). */
export default function AccueilPage() {
  const { liste, maintenant } = useSuivables()
  const activite = useActivite()
  const { profil } = useAuth()
  const [voirProchaines, setVoirProchaines] = useState(false)
  const [aReporter, setAReporter] = useState<LigneAccueil | null>(null)

  const { retard, jour, prochaines, achats, mandats, appels } = useMemo(() => {
    const l = liste ?? []
    const g = grouperRelances([...l, ...lignesVerification(l)], maintenant)
    return {
      ...g,
      achats: l.filter((s) => s.piste && objectifPiste(s.piste, activite) === 'achat').length,
      mandats: l.filter((s) => s.piste && objectifPiste(s.piste, activite) === 'mandat').length,
      appels: fileAppels(l, maintenant).length,
    }
  }, [liste, maintenant, activite])

  const aller = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const prenom = profil?.nom?.split(' ')[0]

  const reporter = async (iso: string | null, heure = false) => {
    const s = aReporter
    if (!s || !iso) return
    if (s.verification && s.piste) await pistes.modifier(s.piste.id, { veilleProchaine: iso })
    else if (s.piste) await interactions.reporter(s.piste.id, new Date(iso), undefined, new Date(), heure)
    else if (s.contact) await contacts.modifier(s.contact.id, { prochaineRelanceAt: iso, relanceHeure: heure })
    setAReporter(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="pt-2">
        <p className="text-sm font-semibold text-doux">{dateBe(maintenant)}</p>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">
          {salutation(maintenant)}
          {prenom ? ` ${prenom}` : ''} !
        </h1>
        <p className="mt-0.5 text-sm text-doux">
          {liste === undefined
            ? 'Chargement…'
            : retard.length + jour.length === 0
              ? 'Rien en retard, rien pour aujourd’hui. Tout est à jour.'
              : `${retard.length + jour.length} relance${retard.length + jour.length > 1 ? 's' : ''} à traiter aujourd’hui.`}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Compteur n={retard.length} libelle="Relances en retard" icone={CalendarClock} ton={retard.length ? 'text-suivi-rouge' : 'text-texte'} onClick={() => aller('retard')} />
        <Compteur n={jour.length} libelle="Relances du jour" icone={Check} ton={jour.length ? 'text-primaire' : 'text-texte'} onClick={() => aller('jour')} />
        <Compteur n={achats} libelle="Maisons à acheter" icone={Wallet} ton="text-nuit dark:text-white" lien="/a-acheter" />
        <Compteur n={mandats} libelle="Mandats potentiels" icone={KeyRound} ton="text-nuit dark:text-white" lien="/mandats" />
      </div>

      <ControleProspects />

      {appels > 3 && (
        <Link to="/session" className="presse flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-sm font-bold shadow-carte ring-1 ring-bord/60 dark:shadow-none">
          <Headset className="size-5 text-nuit dark:text-white" aria-hidden />
          <span className="flex-1">Enchaîner les {appels} appels</span>
          <span className="text-xs font-semibold text-doux">un par un, avec l’argumentaire</span>
        </Link>
      )}

      <Section id="retard" titre="En retard" ton="text-suivi-rouge" lignes={retard} maintenant={maintenant} reporter={setAReporter} />
      <Section id="jour" titre="Aujourd’hui" lignes={jour} maintenant={maintenant} reporter={setAReporter} />

      {prochaines.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setVoirProchaines(!voirProchaines)}
            aria-expanded={voirProchaines}
            className="flex w-full items-center justify-between rounded-2xl bg-surface px-4 py-3 text-left text-sm font-bold shadow-carte ring-1 ring-bord/60 dark:shadow-none"
          >
            Prochaines relances ({prochaines.length})
            <ChevronDown className={`size-5 text-doux transition-transform ${voirProchaines ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {voirProchaines && (
            <div className="mt-3">
              <Section id="prochaines" titre="À venir" lignes={prochaines} maintenant={maintenant} reporter={setAReporter} />
            </div>
          )}
        </section>
      )}

      <Link to="/suggestions" className="pb-4 text-center text-xs font-semibold text-doux underline">
        Suggestions du jour (qui appeler en premier, annonces à vérifier, anniversaires…)
      </Link>

      <Feuille titre={aReporter ? `Reporter · ${aReporter.titre}` : 'Reporter'} ouverte={!!aReporter} fermer={() => setAReporter(null)}>
        {aReporter && <RelanceChoix obligatoire immediat heureFixe={!aReporter.verification && !!(aReporter.piste ? aReporter.piste.relanceHeure : aReporter.contact?.relanceHeure)} valeur={aReporter.prochaineRelanceAt} onChange={(iso, h) => void reporter(iso, h)} />}
      </Feuille>
    </div>
  )
}
