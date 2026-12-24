import { CalendarClock, ChevronDown, ExternalLink, Pencil, Phone, SearchCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { RelanceChoix } from '@/components/RelanceChoix'
import { classesBouton } from '@/components/ui/Bouton'
import { Card, SectionTitle } from '@/components/ui/Card'
import { Puce, Saisie } from '@/components/ui/Champ'
import { Feuille } from '@/components/ui/Feuille'
import { pistes, relanceProtegee } from '@/data/repositories/pistes'
import type { Piste } from '@/data/types'
import {
  dateSuggeree,
  durees,
  dureeLisible,
  ecartLisible,
  ecartPrix,
  TYPES_ANNONCEUR,
  VERIF,
  VERIFICATIONS_PRINCIPALES,
  type ResultatVerification,
  type TypeAnnonceur,
} from '@/domain/annonces'
import { dateBe, depuisDateLocale, versDateLocale } from '@/domain/dates'
import { detecterSource } from '@/domain/liens'
import { prixLisible } from '@/domain/prospection'
import { LIBELLE_ACTION } from '@/domain/resultats'
import { vendeur } from './PisteLigne'

const ETAT: Record<string, string> = {
  actif: 'En vente',
  option: 'Sous option',
  retiree: 'Annonce retirée (à vérifier)',
  disparue: 'Affiche disparue',
  agence: 'Changement d’agence',
  vendu: 'Vendu (confirmé)',
  injoignable: 'Lien inaccessible (à vérifier)',
}

/** Étape 6 : tout le suivi de l'annonce sur la fiche, sans créer de nouveau dossier quand le prix, l'agence ou le lien changent. */
export function SuiviAnnonce({ piste, maintenant }: { piste: Piste; maintenant: Date }) {
  // Depuis l'accueil (« Fait » sur une vérification d'annonce) : la feuille s'ouvre directement.
  const { state, pathname } = useLocation() as { state: { verifier?: boolean } | null; pathname: string }
  const navigate = useNavigate()
  const [verifier, setVerifier] = useState(!!state?.verifier)
  useEffect(() => {
    if (!state?.verifier) return
    document.getElementById('suivi-annonce')?.scrollIntoView({ block: 'center' })
    // Consommé une fois : une actualisation ou un retour ne rouvre pas la feuille.
    navigate(pathname, { replace: true, state: null })
  }, [state, pathname, navigate])
  const [modifier, setModifier] = useState(false)
  const [historique, setHistorique] = useState(false)
  const { suiviJours, enVenteJours } = durees(piste, maintenant)
  const ecart = ecartPrix(piste.historiquePrix, piste.prix)
  const initial = [...piste.historiquePrix].sort((a, b) => a.date.localeCompare(b.date))[0]?.prix ?? piste.prix
  const source = piste.sourceUrl ? detecterSource(piste.sourceUrl).libelle : null
  const annonceur = piste.annonceur
  const typeAnnonceur = annonceur?.type ? TYPES_ANNONCEUR.find((t) => t.code === annonceur.type)!.libelle : vendeur(piste)
  const aVerifier = piste.veilleProchaine && new Date(piste.veilleProchaine) <= maintenant

  // Historique discret : vérifications + changements de prix, du plus récent au plus ancien.
  const lignes = [
    ...(piste.verifications ?? []).map((v) => ({
      date: v.date,
      texte: VERIF[v.resultat].libelle + (v.prix ? ` : ${prixLisible(v.prix)}` : '') + (v.agence ? ` : ${v.agence}` : ''),
    })),
    ...(piste.historiquePrix.length ? [{ date: piste.historiquePrix[0]!.date, texte: `Première observation : ${prixLisible(piste.historiquePrix[0]!.prix)}` }] : []),
  ].sort((a, b) => b.date.localeCompare(a.date))

  const ouvrirEtVerifier = () => {
    if (piste.sourceUrl) {
      const a = document.createElement('a')
      a.href = piste.sourceUrl
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.click()
    }
    setVerifier(true)
  }

  return (
    <Card id="suivi-annonce">
      <SectionTitle
        action={
          <button type="button" onClick={() => setModifier(true)} className="presse flex items-center gap-1 text-xs font-bold text-primaire-texte">
            <Pencil className="size-3.5" aria-hidden /> Modifier
          </button>
        }
      >
        Suivi de l’annonce
      </SectionTitle>

      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="rounded-full bg-primaire-doux px-2.5 py-0.5 text-xs font-bold text-primaire-texte">{typeAnnonceur ?? 'Annonceur ?'}</span>
        {annonceur?.nom && <span className="font-bold">{annonceur.nom}</span>}
        {annonceur?.telephone && (
          <a href={`tel:${annonceur.telephone}`} className="flex items-center gap-1 font-semibold text-primaire-texte">
            <Phone className="size-3.5" aria-hidden /> {annonceur.telephone}
          </a>
        )}
        <span className="text-xs text-doux">· {ETAT[piste.veilleEtat] ?? 'En vente'}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-2xl bg-surface-2 p-3">
          <div className="text-xs font-semibold text-doux">Prix actuel</div>
          <div className="font-extrabold">{piste.prix ? prixLisible(piste.prix) : '—'}</div>
          {ecart && (
            <div className="mt-0.5 flex items-center gap-1 text-xs font-bold text-primaire-texte">
              {ecart.euros < 0 ? <TrendingDown className="size-3.5" aria-hidden /> : <TrendingUp className="size-3.5" aria-hidden />}
              {ecartLisible(ecart)}
            </div>
          )}
          {ecart && <div className="text-[11px] text-doux">Prix initial : {prixLisible(ecart.initial)}</div>}
        </div>
        <div className="rounded-2xl bg-surface-2 p-3">
          <div className="text-xs font-semibold text-doux">Suivie dans l’app depuis</div>
          <div className="font-extrabold">{dureeLisible(suiviJours)}</div>
          <div className="text-[11px] text-doux">1re observation : {dateBe(new Date(piste.enVenteDepuis ?? piste.createdAt))}</div>
        </div>
        <div className="rounded-2xl bg-surface-2 p-3">
          <div className="text-xs font-semibold text-doux">Réellement en vente depuis</div>
          <div className="font-extrabold">{enVenteJours !== null ? dureeLisible(enVenteJours) : 'Inconnu'}</div>
          <div className="text-[11px] text-doux">{piste.miseEnVenteReelle ? `Mise en vente : ${dateBe(new Date(piste.miseEnVenteReelle))}` : 'Date réelle non connue'}</div>
        </div>
        <div className={`rounded-2xl p-3 ${aVerifier ? 'bg-suivi-orange/10 ring-1 ring-suivi-orange/30' : 'bg-surface-2'}`}>
          <div className="text-xs font-semibold text-doux">Dernière vérification</div>
          <div className="font-extrabold">{piste.derniereVerification ? dateBe(new Date(piste.derniereVerification)) : 'Jamais'}</div>
          <div className="text-[11px] text-doux">
            {piste.veilleProchaine ? `${aVerifier ? 'À revérifier' : 'Prochaine'} : ${dateBe(new Date(piste.veilleProchaine))}` : 'Pas de vérification prévue'}
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
        <button type="button" onClick={ouvrirEtVerifier} className={`${classesBouton('primaire')} h-12 rounded-2xl`}>
          <SearchCheck className="size-5" aria-hidden /> {piste.sourceUrl ? 'Ouvrir et vérifier' : 'Noter une vérification'}
        </button>
        {piste.sourceUrl && (
          <a href={piste.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir l’annonce ${source ?? ''}`} className={`${classesBouton('secondaire')} h-12 rounded-2xl px-4`}>
            <ExternalLink className="size-4" aria-hidden /> {source}
          </a>
        )}
      </div>
      <p className="mt-2 text-[11px] text-doux">Photos, PDF et captures restent sur la fiche même si l’annonce disparaît. Autres liens : dans « Documents ».</p>

      {lignes.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setHistorique((h) => !h)} aria-expanded={historique} className="flex w-full items-center justify-between text-xs font-bold text-doux">
            Historique de l’annonce ({lignes.length})
            <ChevronDown className={`size-4 transition-transform ${historique ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {historique && (
            <ol className="mt-2 flex flex-col gap-1.5 text-sm">
              {lignes.map((l, i) => (
                <li key={`${l.date}-${i}`} className="flex gap-3">
                  <span className="w-[5.5rem] shrink-0 text-doux">{dateBe(new Date(l.date))}</span>
                  <span className="font-semibold">{l.texte}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <FeuilleVerification piste={piste} ouverte={verifier} fermer={() => setVerifier(false)} />
      <FeuilleInfos piste={piste} ouverte={modifier} fermer={() => setModifier(false)} initial={initial} />
    </Card>
  )
}

function FeuilleVerification({ piste, ouverte, fermer }: { piste: Piste; ouverte: boolean; fermer: () => void }) {
  const [resultat, setResultat] = useState<ResultatVerification | null>(null)
  const [prix, setPrix] = useState('')
  const [agence, setAgence] = useState('')
  const [date, setDate] = useState<string | null>(null)
  const [remplacer, setRemplacer] = useState(false)
  const [vendu, setVendu] = useState(false)

  const reinitialiser = () => {
    setResultat(null)
    setPrix('')
    setAgence('')
    setDate(null)
    setRemplacer(false)
    setVendu(false)
    fermer()
  }
  const nouveauPrix = Number(prix.replace(/[^\d]/g, '')) || null
  const choisir = (r: ResultatVerification) => {
    setResultat(r)
    const d = dateSuggeree(r, new Date(), piste.prix, nouveauPrix)
    setDate(d ? d.toISOString() : null)
  }
  const protegee = relanceProtegee(piste)

  const enregistrer = async () => {
    if (!resultat) return
    const prochaine = date ? new Date(date) : null
    await pistes.verifierAnnonce(piste, { resultat, prix: nouveauPrix, agence, prochaine, remplacer })
    if (resultat === 'vendu') setVendu(true)
    else reinitialiser()
  }

  const def = resultat ? VERIF[resultat] : null
  return (
    <Feuille titre="Vérification de l’annonce" ouverte={ouverte} fermer={reinitialiser}>
      {vendu ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">Vente confirmée et notée. Veux-tu clôturer ce dossier ? Tout reste consultable dans les archives.</p>
          <button
            type="button"
            onClick={async () => {
              await pistes.cloturer(piste.id, 'vendu_tiers')
              reinitialiser()
            }}
            className={`${classesBouton('primaire')} h-12 rounded-2xl`}
          >
            Clôturer : vendu à quelqu’un d’autre
          </button>
          <button type="button" onClick={reinitialiser} className={`${classesBouton('fantome')} h-12 rounded-2xl`}>
            Garder le dossier ouvert
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-doux">Qu’as-tu constaté sur l’annonce ?</p>
          <div className="grid grid-cols-2 gap-2">
            {VERIFICATIONS_PRINCIPALES.map((v) => (
              <button
                key={v.code}
                type="button"
                aria-pressed={resultat === v.code}
                onClick={() => choisir(v.code)}
                className={`presse min-h-12 rounded-2xl px-3 py-2 text-left text-sm font-bold transition-colors ${
                  resultat === v.code ? 'bg-nuit text-white' : 'bg-surface-2'
                }`}
              >
                {v.libelle}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={resultat === 'injoignable'}
              onClick={() => choisir('injoignable')}
              className={`presse min-h-12 rounded-2xl px-3 py-2 text-left text-xs font-bold ${resultat === 'injoignable' ? 'bg-nuit text-white' : 'text-doux ring-1 ring-bord'}`}
            >
              Le lien ne s’ouvre plus
            </button>
          </div>

          {resultat === 'prix' && (
            <Saisie
              inputMode="numeric"
              autoFocus
              placeholder={`Nouveau prix (actuel : ${piste.prix ? prixLisible(piste.prix) : '—'})`}
              aria-label="Nouveau prix"
              value={prix}
              onChange={(e) => {
                setPrix(e.target.value)
                const p = Number(e.target.value.replace(/[^\d]/g, '')) || null
                const d = dateSuggeree('prix', new Date(), piste.prix, p)
                setDate(d ? d.toISOString() : null)
              }}
            />
          )}
          {resultat === 'agence' && <Saisie placeholder="Nom de la nouvelle agence (facultatif)" aria-label="Nouvelle agence" value={agence} onChange={(e) => setAgence(e.target.value)} />}
          {(resultat === 'retiree' || resultat === 'injoignable') && (
            <p className="rounded-2xl bg-surface-2 p-3 text-xs">Ce n’est pas considéré comme vendu : une action « Vérifier l’annonce » est créée pour savoir ce qui s’est passé.</p>
          )}

          {def && resultat !== 'vendu' && (
            <div className="flex flex-col gap-2">
              <div className="text-sm font-bold">
                Suite proposée : {LIBELLE_ACTION[def.action]}
                {def.delai === 0 && ' (aujourd’hui)'}
              </div>
              <RelanceChoix obligatoire valeur={date} onChange={(iso) => iso && setDate(iso)} />
              {protegee && (
                <div className="rounded-2xl bg-ambre/15 p-3 text-sm">
                  <p>
                    Ta relance « {LIBELLE_ACTION[piste.prochaineAction ?? 'appeler']} » du <strong>{dateBe(new Date(piste.prochaineRelanceAt!))}</strong> est conservée. La vérification est
                    notée à part pour la date choisie (elle aura sa propre ligne à l’accueil).
                  </p>
                  <label className="mt-2 flex items-center gap-2 font-semibold">
                    <input type="checkbox" checked={remplacer} onChange={(e) => setRemplacer(e.target.checked)} className="size-5 accent-[var(--primaire)]" />
                    Remplacer ma relance par cette vérification
                  </label>
                </div>
              )}
            </div>
          )}
          {resultat === 'vendu' && <p className="rounded-2xl bg-surface-2 p-3 text-xs">Je te proposerai ensuite de clôturer le dossier (rien n’est effacé).</p>}

          <button
            type="button"
            disabled={!resultat || (resultat === 'prix' && !nouveauPrix)}
            onClick={enregistrer}
            className={`${classesBouton('primaire')} h-12 rounded-2xl`}
          >
            <CalendarClock className="size-4" aria-hidden /> Enregistrer la vérification
          </button>
        </div>
      )}
    </Feuille>
  )
}

function FeuilleInfos({ piste, ouverte, fermer, initial }: { piste: Piste; ouverte: boolean; fermer: () => void; initial: number | null }) {
  const a = piste.annonceur
  const [type, setType] = useState<TypeAnnonceur | null>(a?.type ?? null)
  const [nom, setNom] = useState(a?.nom ?? '')
  const [tel, setTel] = useState(a?.telephone ?? '')
  const [email, setEmail] = useState(a?.email ?? '')
  const [lien, setLien] = useState(piste.sourceUrl ?? '')
  const [prixInitial, setPrixInitial] = useState(initial ? String(initial) : '')
  const [miseEnVente, setMiseEnVente] = useState(versDateLocale(piste.miseEnVenteReelle ?? null))

  const enregistrer = async () => {
    const pi = Number(prixInitial.replace(/[^\d]/g, '')) || null
    const h = [...piste.historiquePrix].sort((x, y) => x.date.localeCompare(y.date))
    let historiquePrix = h
    if (pi && h[0] && h[0].prix !== pi) historiquePrix = [{ ...h[0], prix: pi }, ...h.slice(1)]
    if (pi && !h.length) historiquePrix = [{ date: piste.enVenteDepuis ?? piste.createdAt, prix: pi }]
    await pistes.modifier(piste.id, {
      annonceur: type || nom.trim() || tel.trim() || email.trim() ? { type: type ?? 'particulier', nom: nom.trim(), telephone: tel.trim(), email: email.trim() } : null,
      sourceUrl: lien.trim() || null,
      historiquePrix,
      prix: piste.prix ?? pi,
      miseEnVenteReelle: depuisDateLocale(miseEnVente),
    })
    fermer()
  }

  return (
    <Feuille titre="Infos de l’annonce" ouverte={ouverte} fermer={fermer}>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-doux">Tout est facultatif. Changer de lien, de prix ou d’agence ne crée jamais un nouveau dossier.</p>
        <div className="flex gap-2">
          {TYPES_ANNONCEUR.map((t) => (
            <Puce key={t.code} actif={type === t.code} onClick={() => setType(t.code)}>
              {t.libelle}
            </Puce>
          ))}
        </div>
        <Saisie placeholder="Nom de l’annonceur (agence, notaire, particulier)" aria-label="Nom de l’annonceur" value={nom} onChange={(e) => setNom(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <Saisie type="tel" inputMode="tel" placeholder="Téléphone" aria-label="Téléphone de l’annonceur" value={tel} onChange={(e) => setTel(e.target.value)} />
          <Saisie type="email" placeholder="E-mail" aria-label="E-mail de l’annonceur" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <Saisie inputMode="url" placeholder="Lien principal de l’annonce" aria-label="Lien de l’annonce" value={lien} onChange={(e) => setLien(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-doux">
            Prix initial (€)
            <Saisie inputMode="numeric" aria-label="Prix initial" value={prixInitial} onChange={(e) => setPrixInitial(e.target.value)} className="mt-1" />
          </label>
          <label className="text-xs font-semibold text-doux">
            Vraie mise en vente (si connue)
            <Saisie type="date" aria-label="Date réelle de mise en vente" value={miseEnVente} onChange={(e) => setMiseEnVente(e.target.value)} className="mt-1" />
          </label>
        </div>
        <button type="button" onClick={enregistrer} className={`${classesBouton('primaire')} h-12 rounded-2xl`}>
          Enregistrer
        </button>
      </div>
    </Feuille>
  )
}
