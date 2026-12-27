import { AlertTriangle, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Feuille } from '@/components/ui/Feuille'
import { RelanceChoix } from '@/components/RelanceChoix'
import { contacts as depotContacts } from '@/data/repositories/contacts'
import { interactions } from '@/data/repositories/interactions'
import { pistes as depotPistes } from '@/data/repositories/pistes'
import { controlerProspects, LIBELLE_MOTIF, type Anomalie } from '@/domain/controle'
import { nomAffiche } from '@/features/contacts/affichage'
import { useContactsColores } from '@/features/contacts/useContacts'
import { usePistes } from '@/features/prospection/usePistes'

/**
 * Étape 7 : contrôle quotidien. L'encart n'apparaît que lorsqu'au moins un prospect actif
 * demande une intervention (sans prochaine action, échéance dépassée, oublié, ou « Ne plus contacter »
 * avec un dossier encore ouvert). Il disparaît dès que chaque cas est traité : un résultat noté,
 * un report ou une clôture volontaire. Ouvrir une fiche ne suffit pas.
 */
export function ControleProspects() {
  const navigate = useNavigate()
  const { liste: vues, maintenant } = usePistes()
  const { liste: contactsColores } = useContactsColores()
  const [ouvert, setOuvert] = useState(false)
  const [programmer, setProgrammer] = useState<Anomalie | null>(null)

  const bilan = useMemo(() => {
    if (!vues || !contactsColores) return null
    return controlerProspects({ pistes: vues.map((v) => v.piste), contacts: contactsColores.map((c) => c.contact) }, maintenant)
  }, [vues, contactsColores, maintenant])
  if (!bilan || bilan.anomalies.length === 0) return null

  const titre = (a: Anomalie) =>
    a.type === 'piste'
      ? (vues!.find((v) => v.piste.id === a.id)?.titre ?? 'Dossier')
      : nomAffiche(contactsColores!.find((c) => c.contact.id === a.id)!.contact)
  const lien = (a: Anomalie) => (a.type === 'piste' ? `/pistes/${a.id}` : `/contacts/${a.id}`)
  const { compte } = bilan
  const n = bilan.anomalies.length
  const details = [
    compte.sans_action && `${compte.sans_action} sans prochaine action`,
    compte.retard && `${compte.retard} en retard${compte.oublie ? ` (dont ${compte.oublie} depuis plus de 60 j)` : ''}`,
    compte.verification && `${compte.verification} annonce${compte.verification > 1 ? 's' : ''} à vérifier`,
    compte.bloque && `${compte.bloque} « Ne plus contacter » encore ouvert${compte.bloque > 1 ? 's' : ''}`,
  ].filter(Boolean)

  const enregistrer = async (iso: string | null, heure: boolean) => {
    const a = programmer
    if (!a || !iso) return
    if (a.type === 'piste') await interactions.reporter(a.id, new Date(iso), undefined, new Date(), heure)
    else await depotContacts.modifier(a.id, { prochaineRelanceAt: iso, relanceHeure: heure })
    setProgrammer(null)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        id="controle"
        className="presse flex w-full items-center gap-3 rounded-2xl bg-ambre/15 px-4 py-3 text-left ring-1 ring-ambre/50"
      >
        <AlertTriangle className="size-5 shrink-0 text-[#8a5a00]" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold">
            {n} prospect{n > 1 ? 's' : ''} nécessite{n > 1 ? 'nt' : ''} une intervention
          </span>
          <span className="block text-xs text-doux">{details.join(' · ')}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-doux" aria-hidden />
      </button>

      <Feuille titre="Contrôle des prospects" ouverte={ouvert && !programmer} fermer={() => setOuvert(false)}>
        <p className="mb-3 text-sm text-doux">Chaque prospect sort de cette liste quand tu notes un résultat, programmes la suite ou clôtures le dossier.</p>
        <ul className="flex flex-col gap-2">
          {bilan.anomalies.map((a) => (
            <li key={a.cle} className="rounded-2xl bg-surface-2 p-3">
              <div className="line-clamp-2 text-sm font-bold">{titre(a)}</div>
              <div className="text-xs font-semibold text-suivi-rouge">
                {a.motifs.filter((m) => m !== 'retard' || !a.motifs.includes('oublie')).map((m) => (m === 'retard' && a.joursRetard ? `En retard de ${a.joursRetard} j` : LIBELLE_MOTIF[m])).join(' · ')}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => navigate(lien(a))} className="presse h-10 rounded-full bg-surface text-sm font-bold">
                  Ouvrir
                </button>
                {a.motifs.includes('bloque') ? (
                  <button type="button" onClick={() => void depotPistes.cloturer(a.id, 'ne_plus_contacter')} className="presse h-10 rounded-full bg-suivi-rouge/10 text-sm font-bold text-suivi-rouge">
                    Clôturer
                  </button>
                ) : (
                  <button type="button" onClick={() => setProgrammer(a)} className="presse h-10 rounded-full bg-nuit text-sm font-bold text-white">
                    Programmer
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Feuille>
      <Feuille titre={programmer ? `Programmer · ${titre(programmer)}` : 'Programmer'} ouverte={!!programmer} fermer={() => setProgrammer(null)}>
        {programmer && <RelanceChoix obligatoire immediat valeur={null} onChange={(iso, h) => void enregistrer(iso, h)} />}
      </Feuille>
    </>
  )
}
