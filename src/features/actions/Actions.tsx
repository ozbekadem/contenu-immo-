import { useLiveQuery } from 'dexie-react-hooks'
import { objectifPiste, useActivite } from '@/app/activite'
import { CalendarClock, ChevronDown, FileText, ListTodo, Mail, MessageCircle, MessageSquare, NotebookPen, Phone, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { RelanceChoix } from '@/components/RelanceChoix'
import { LIBELLE_CLOTURE, MOTIFS } from '@/features/prospection/cloture'
import { classesBouton } from '@/components/ui/Bouton'
import { Saisie, Zone } from '@/components/ui/Champ'
import { Feuille } from '@/components/ui/Feuille'
import { contacts } from '@/data/repositories/contacts'
import { evenements, evenementVide } from '@/data/repositories/evenements'
import { interactions } from '@/data/repositories/interactions'
import { creneauParDefaut } from '@/features/agenda/FormulaireEvenement'
import { biens } from '@/data/repositories/biens'
import { pistes } from '@/data/repositories/pistes'
import type { Contact, Piste } from '@/data/types'
import { adresseCourte } from '@/features/prospection/affichage'
import { ListeMessagesTypes } from '@/features/communication/MessageType'
import { depuisDateLocale, versDateLocale } from '@/domain/dates'
import { ACTION_SUGGEREE, LIBELLE_ACTION, RESULTATS, resultatsPour, resultatsPrincipaux, TYPES_ACTION, type CodeResultat, type TypeAction } from '@/domain/resultats'
import { heureOuvrable } from '@/domain/relance'
import { formaterTelephone, ordreCanaux, type Canal } from '@/domain/telephone'
import { nomAffiche } from '@/features/contacts/affichage'
import { fermerMenuContact, lancerAction, lienPour, noterEchange, signalerResultat, surRetour, terminerAction, useActionEnCours, useMenuContact } from './actions'

export const CANAUX: Record<Canal, { libelle: string; icone: LucideIcon; classe: string }> = {
  appel: { libelle: 'Appeler', icone: Phone, classe: 'degrade text-white shadow-primaire' },
  whatsapp: { libelle: 'WhatsApp', icone: MessageCircle, classe: 'bg-whatsapp text-white shadow-[0_10px_24px_-8px_#25d366]' },
  sms: { libelle: 'SMS', icone: MessageSquare, classe: 'bg-primaire-doux text-primaire-texte' },
  email: { libelle: 'Email', icone: Mail, classe: 'bg-primaire-doux text-primaire-texte' },
}

/**
 * Menu de contact en un appui : le canal le plus utilisé pour ce contact en premier,
 * puis noter un échange sans appeler.
 */
export function MenuContact({
  contact,
  numero,
  pisteId = null,
  ouvert,
  fermer,
}: {
  contact: Contact
  numero?: string | null
  pisteId?: string | null
  ouvert: boolean
  fermer: () => void
}) {
  const [voirModeles, setModeles] = useState(false)
  const fermerTout = () => {
    setModeles(false)
    fermer()
  }
  const tel = numero ?? contact._telNorm[0]
  const canaux = ordreCanaux(contact.utilisationCanaux, !!contact.emails[0]).filter((c) => lienPour(c, contact, numero))
  return (
    <Feuille titre={voirModeles ? 'Message type' : nomAffiche(contact)} ouverte={ouvert} fermer={fermerTout}>
      {voirModeles && <ListeMessagesTypes contact={contact} numero={numero} pisteId={pisteId} fermer={fermerTout} />}
      {!voirModeles && tel && <p className="-mt-3 mb-4 text-sm font-semibold text-doux">{formaterTelephone(tel)}</p>}
      {!voirModeles && contact.nePasContacter && (
        <p className="mb-3 rounded-2xl bg-suivi-rouge/10 p-3 text-sm font-semibold text-suivi-rouge">Ce contact a demandé à ne plus être contacté.</p>
      )}
      <div className={`flex flex-col gap-2 ${voirModeles ? 'hidden' : ''}`}>
        {canaux.map((c, i) => {
          const { libelle, icone: Icone, classe } = CANAUX[c]
          return (
            <button
              key={c}
              type="button"
              onClick={() => {
                fermer()
                lancerAction(contact, c, numero, pisteId)
              }}
              className={`presse flex h-14 items-center gap-3 rounded-2xl px-4 text-left font-bold ${i === 0 ? classe : 'bg-surface-2'}`}
            >
              <Icone className="size-5" aria-hidden />
              <span className="flex-1">{c === 'email' ? `${libelle} · ${contact.emails[0]}` : libelle}</span>
              {i === 0 && Object.keys(contact.utilisationCanaux).length > 0 && <span className="text-xs font-semibold opacity-80">le plus utilisé</span>}
            </button>
          )
        })}
        {!contact.nePasContacter && (contact._telNorm.length > 0 || contact.emails.length > 0) && (
          <button type="button" onClick={() => setModeles(true)} className="presse flex h-14 items-center gap-3 rounded-2xl bg-surface-2 px-4 text-left font-bold">
            <FileText className="size-5" aria-hidden /> Message type (modèle)
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            fermer()
            noterEchange(contact.id, pisteId)
          }}
          className="presse flex h-14 items-center gap-3 rounded-2xl bg-surface-2 px-4 text-left font-bold"
        >
          <NotebookPen className="size-5" aria-hidden /> Noter un échange (sans appeler)
        </button>
      </div>
    </Feuille>
  )
}

const TON: Record<'positif' | 'neutre' | 'negatif', string> = {
  positif: 'bg-suivi-vert/12 text-suivi-vert',
  neutre: 'bg-surface-2 text-texte',
  negatif: 'bg-suivi-rouge/10 text-suivi-rouge',
}

const TITRE: Record<string, string> = {
  appel: 'Comment s’est passé l’appel ?',
  whatsapp: 'Message WhatsApp',
  sms: 'SMS',
  email: 'Email',
  note: 'C’est fait : quel résultat ?',
}

function SaisieResultat({
  contact,
  piste,
  canal,
  numero,
  fermer,
}: {
  contact: Contact | null
  piste: Piste | null
  canal: Canal | 'note'
  numero: string | null
  fermer: () => void
}) {
  const activite = useActivite()
  const tous = resultatsPour(canal, piste?.categorie ?? 'portefeuille', piste ? objectifPiste(piste, activite) : undefined)
  // V2 : pour un dossier, les résultats du tableau de relance d'abord ; tous les autres restent accessibles.
  const principaux = piste ? resultatsPrincipaux(piste.categorie, objectifPiste(piste, activite)) : tous
  const autres = piste ? tous.filter((c) => !principaux.includes(c)) : []
  const [voirAutres, setVoirAutres] = useState(false)
  const [changerAction, setChangerAction] = useState(false)
  const choix = voirAutres ? [...principaux, ...autres] : principaux
  const suivi = piste ?? contact!
  const [resultat, setResultat] = useState<CodeResultat | null>(canal === 'note' && !piste ? 'note' : null)
  const [action, setAction] = useState<TypeAction | null>(piste?.prochaineAction ?? null)
  const [commentaire, setCommentaire] = useState('')
  const [relance, setRelance] = useState<string | null>(suivi.prochaineRelanceAt)
  const [relanceManuelle, setRelanceManuelle] = useState(false)
  const [relanceHeure, setRelanceHeure] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const [voirCloture, setVoirCloture] = useState(false)
  // « RDV obtenu » / « Visite » : on l'inscrit tout de suite à l'agenda (et dans Google Agenda).
  const defautRdv = creneauParDefaut()
  const [rdvAgenda, setRdvAgenda] = useState(true)
  const [rdvJour, setRdvJour] = useState(versDateLocale(defautRdv.toISOString()))
  const [rdvHeure, setRdvHeure] = useState('10:00')
  const avecRdv = resultat === 'rdv' || resultat === 'visite'

  const choisir = (code: CodeResultat) => {
    setResultat(code)
    if (ACTION_SUGGEREE[code]) setAction(ACTION_SUGGEREE[code]!)
    // Relance proposée selon le résultat (demain pour « pas de réponse », +1 mois pour « rappeler »…)
    if (!relanceManuelle) {
      const defaut = RESULTATS[code].relanceParDefaut?.(new Date())
      const repli = piste ? (suivi.prochaineRelanceAt ?? depuisDateLocale(versDateLocale(new Date(Date.now() + 3 * 86_400_000).toISOString()))) : null
      setRelance(defaut ? depuisDateLocale(versDateLocale(defaut.toISOString()), heureOuvrable(defaut)) : code === 'note' ? (suivi.prochaineRelanceAt ?? repli) : repli)
    }
  }

  const enregistrer = async () => {
    if (!resultat) return
    setOccupe(true)
    await interactions.enregistrerResultat({
      contactId: contact?.id ?? null,
      pisteId: piste?.id ?? null,
      type: canal,
      resultat,
      commentaire,
      relance: relance ? new Date(relance) : null,
      relanceHeure,
      numero,
      ...(piste ? { action } : {}),
    })
    if (avecRdv && rdvAgenda && rdvJour) {
      const [a, m, j] = rdvJour.split('-').map(Number)
      const [h, mi] = rdvHeure.split(':').map(Number)
      const debut = new Date(a!, m! - 1, j!, h ?? 10, mi ?? 0)
      await evenements.creer(
        {
          ...evenementVide(debut),
          type: resultat === 'visite' ? 'visite' : piste ? 'estimation' : 'rdv',
          notes: commentaire.trim(),
          contactId: contact?.id ?? null,
          pisteId: piste?.id ?? null,
          bienId: piste?.bienId ?? null,
        },
        { demo: !!(contact?._demo || piste?._demo) },
      )
    }
    setOccupe(false)
    signalerResultat({ contactId: contact?.id ?? null, pisteId: piste?.id ?? null, resultat })
    fermer()
  }

  return (
    <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Résultat">
        {choix.map((code) => {
          const r = RESULTATS[code]
          const actif = resultat === code
          return (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={actif}
              onClick={() => choisir(code)}
              className={`presse h-11 rounded-full px-4 text-sm font-bold transition ${actif ? 'degrade text-white shadow-primaire' : TON[r.ton]}`}
            >
              {r.libelle}
            </button>
          )
        })}
        {autres.length > 0 && !voirAutres && (
          <button type="button" onClick={() => setVoirAutres(true)} className="presse flex h-11 items-center gap-1 rounded-full px-4 text-sm font-bold text-doux ring-1 ring-bord">
            Autres résultats <ChevronDown className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {piste && resultat && resultat !== 'ne_pas_rappeler' && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-doux">
            <ListTodo className="size-4" aria-hidden /> Prochaine action
          </div>
          {changerAction || !action ? (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Prochaine action">
              {TYPES_ACTION.map((a) => (
                <button
                  key={a.code}
                  type="button"
                  role="radio"
                  aria-checked={action === a.code}
                  onClick={() => {
                    setAction(a.code)
                    setChangerAction(false)
                  }}
                  className={`presse h-9 rounded-full px-3 text-[13px] font-bold transition ${action === a.code ? 'bg-nuit text-white' : 'bg-surface-2 text-texte'}`}
                >
                  {a.libelle}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 items-center rounded-full bg-nuit px-3 text-[13px] font-bold text-white">{LIBELLE_ACTION[action]}</span>
              <button type="button" onClick={() => setChangerAction(true)} className="text-xs font-bold text-doux underline">
                Changer
              </button>
            </div>
          )}
        </div>
      )}
      {avecRdv && (
        <div className="rounded-2xl bg-primaire-doux p-3">
          <label className="flex items-center gap-2 text-sm font-bold text-primaire-texte">
            <input type="checkbox" checked={rdvAgenda} onChange={(e) => setRdvAgenda(e.target.checked)} className="size-5 accent-[var(--color-primaire)]" />
            Ajouter le rendez-vous à l’agenda
          </label>
          {rdvAgenda && (
            <div className="mt-2 grid grid-cols-[1fr_7rem] gap-2">
              <Saisie type="date" aria-label="Date du rendez-vous" value={rdvJour} onChange={(e) => setRdvJour(e.target.value)} />
              <Saisie type="time" step={300} aria-label="Heure du rendez-vous" value={rdvHeure} onChange={(e) => setRdvHeure(e.target.value)} />
            </div>
          )}
        </div>
      )}
      <Zone rows={2} placeholder="Ce qui a été dit, prochaine étape…" aria-label="Commentaire" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
      {resultat !== 'ne_pas_rappeler' && (!piste || resultat) && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-doux">
            <CalendarClock className="size-4" aria-hidden /> {piste ? 'Quand' : 'Prochaine relance'}
          </div>
          <RelanceChoix
            obligatoire={!!piste}
            valeur={relance}
            onChange={(iso, h) => {
              setRelance(iso)
              setRelanceHeure(h)
              setRelanceManuelle(true)
            }}
          />
        </div>
      )}
      {/* Étape 7 : après chaque intervention, programmer la suite OU clôturer volontairement le dossier. */}
      {piste && !piste.cloture && (
        <div>
          <button type="button" onClick={() => setVoirCloture((v) => !v)} aria-expanded={voirCloture} className="text-[13px] font-semibold text-doux underline">
            Ou clôturer ce dossier
          </button>
          {voirCloture && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {MOTIFS(objectifPiste(piste, activite)).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={occupe}
                  onClick={async () => {
                    setOccupe(true)
                    if (resultat) await interactions.enregistrerResultat({ contactId: contact?.id ?? null, pisteId: piste.id, type: canal, resultat, commentaire, numero })
                    await pistes.cloturer(piste.id, m)
                    setOccupe(false)
                    fermer()
                  }}
                  className={`presse h-11 rounded-2xl px-3 text-sm font-bold ${m === 'ne_plus_contacter' ? 'bg-suivi-rouge/10 text-suivi-rouge' : 'bg-surface-2'}`}
                >
                  {LIBELLE_CLOTURE[m]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="sticky bottom-0 flex gap-2 bg-surface pt-1">
        <button type="button" onClick={fermer} className={`${classesBouton('fantome')} h-12 flex-1 rounded-2xl`}>
          Plus tard
        </button>
        <button type="button" disabled={!resultat || occupe} onClick={enregistrer} className={`${classesBouton('primaire')} h-12 flex-[2] rounded-2xl`}>
          {occupe ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </div>
  )
}

/**
 * À placer une fois dans l'application : au retour après un appel ou un message,
 * propose immédiatement de noter le résultat et la prochaine relance.
 */
export function RetourAction() {
  const action = useActionEnCours()
  const contact = useLiveQuery(async () => (action?.contactId ? ((await contacts.get(action.contactId)) ?? null) : null), [action?.contactId])
  const piste = useLiveQuery(async () => (action?.pisteId ? ((await pistes.get(action.pisteId)) ?? null) : null), [action?.pisteId])
  const bien = useLiveQuery(async () => (piste ? ((await biens.get(piste.bienId)) ?? null) : null), [piste?.bienId])

  useEffect(() => {
    const visible = () => document.visibilityState === 'visible' && surRetour()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    surRetour() // application rechargée pendant l'appel (fréquent sur iPhone)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('focus', visible)
    }
  }, [])

  if (!action?.afficher || contact === undefined || piste === undefined || (piste && bien === undefined)) return null
  if (!contact && !piste) return null
  // Les fiches se chargent après l'action : attendre la bonne avant d'ouvrir la fenêtre.
  if ((action.pisteId && piste?.id !== action.pisteId) || (action.contactId && contact?.id !== action.contactId)) return null
  const nom = piste && bien ? adresseCourte(bien) : contact ? nomAffiche(contact) : ''
  return (
    <Feuille titre={`${TITRE[action.canal]} · ${nom}`} ouverte fermer={terminerAction}>
      <SaisieResultat key={action.lanceeLe} contact={contact} piste={piste} canal={action.canal} numero={action.numero} fermer={terminerAction} />
    </Feuille>
  )
}

/** Menu de contact ouvert depuis une liste (bouton téléphone d'une ligne). */
export function MenuContactGlobal() {
  const menu = useMenuContact()
  const contact = useLiveQuery(() => (menu ? contacts.get(menu.contactId) : undefined), [menu?.contactId])
  if (!menu || !contact) return null
  return <MenuContact contact={contact} numero={menu.numero} pisteId={menu.pisteId} ouvert fermer={fermerMenuContact} />
}
