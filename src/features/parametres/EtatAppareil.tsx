import { CheckCircle2, CircleAlert, CircleDashed } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Card, SectionTitle } from '@/components/ui/Card'
import { dateBe } from '@/domain/dates'
import { serveurConfigure } from '@/data/sync/supabase'
import { useEtatSync } from '@/data/sync/service'
import { useInstallation } from '@/services/installation'
import { PUSH_TEST } from '@/services/serveurTest'
import { CLE_VAPID, estInstallee, estIos, useEtatNotifications } from '@/services/notifications'

type Niveau = 'ok' | 'attention' | 'neutre'

function Ligne({ niveau, titre, detail, action }: { niveau: Niveau; titre: string; detail: string; action?: ReactNode }) {
  const Icone = niveau === 'ok' ? CheckCircle2 : niveau === 'attention' ? CircleAlert : CircleDashed
  const couleur = niveau === 'ok' ? 'text-suivi-vert' : niveau === 'attention' ? 'text-suivi-orange' : 'text-doux'
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icone className={`mt-0.5 size-5 shrink-0 ${couleur}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{titre}</p>
        <p className="text-xs text-doux">{detail}</p>
      </div>
      {action}
    </li>
  )
}

const heure = (iso: string) => `${dateBe(iso)} à ${new Date(iso).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}`

/** Étape 7 : état de cet appareil en un coup d'œil (installation, notifications, synchronisation). */
export function EtatAppareil() {
  const { installee } = useInstallation()
  const n = useEtatNotifications()
  const s = useEtatSync()
  const appli = installee || estInstallee()
  const autorise = n.permission === 'granted'

  const sync: { niveau: Niveau; detail: string } = !serveurConfigure
    ? { niveau: 'neutre', detail: 'Version de test : données gardées sur cet appareil uniquement.' }
    : s.statut === 'a_jour'
      ? { niveau: 'ok', detail: s.derniere ? `À jour. Dernière synchronisation le ${heure(s.derniere)}.` : 'À jour.' }
      : s.statut === 'en_cours'
        ? { niveau: 'neutre', detail: 'Synchronisation en cours…' }
        : s.statut === 'hors_ligne'
          ? { niveau: 'attention', detail: `Hors ligne${s.enAttente ? ` : ${s.enAttente} modification(s) en attente, envoyées au retour du réseau` : ''}.` }
          : s.statut === 'erreur'
            ? { niveau: 'attention', detail: `Erreur : ${s.erreur ?? 'inconnue'}. Rien n’est perdu, nouvel essai automatique.` }
            : s.statut === 'revoque'
              ? { niveau: 'attention', detail: 'Cet appareil a été déconnecté du compte.' }
              : { niveau: 'neutre', detail: 'Non connecté : données sur cet appareil uniquement.' }

  return (
    <Card id="etat">
      <SectionTitle>État de cet appareil</SectionTitle>
      <ul className="divide-y divide-bord/60">
        <Ligne
          niveau={appli ? 'ok' : 'attention'}
          titre={appli ? 'Application installée' : 'Application pas installée'}
          detail={appli ? 'Ouverte depuis son icône.' : estIos() ? 'Sur iPhone, les notifications exigent l’icône sur l’écran d’accueil.' : 'Installe-la pour l’ouvrir en un geste.'}
          action={!appli && <Link to="/installer" className="shrink-0 text-xs font-bold text-primaire-texte underline">Installer</Link>}
        />
        <Ligne
          niveau={autorise && n.active ? 'ok' : n.permission === 'denied' ? 'attention' : 'neutre'}
          titre={autorise && n.active ? 'Notifications autorisées' : n.permission === 'denied' ? 'Notifications bloquées' : 'Notifications pas activées'}
          detail={n.permission === 'denied' ? 'Autorise-les dans les réglages du téléphone (Prospect’Immo → Notifications).' : autorise && n.active ? 'Cet appareil peut afficher les notifications.' : 'Active-les dans la carte Notifications ci-dessous.'}
        />
        <Ligne
          niveau={n.push ? 'ok' : (serveurConfigure || PUSH_TEST) && CLE_VAPID ? 'attention' : 'neutre'}
          titre={n.push ? 'Reçues application fermée' : 'Application fermée : pas encore'}
          detail={
            n.push
              ? `Appareil abonné au serveur${PUSH_TEST ? ' de test' : ''}. Vérifie avec « Test réel dans 2 minutes ».`
              : PUSH_TEST && CLE_VAPID
                ? 'Touche « Activer » dans la carte Notifications pour abonner cet appareil au serveur de test.'
                : serveurConfigure && CLE_VAPID
                ? 'Connecte-toi puis touche « Activer » pour abonner cet appareil.'
                : 'Serveur de notifications pas encore en place : seules les notifications simulées fonctionnent (app ouverte).'
          }
        />
        <Ligne niveau={sync.niveau} titre="Synchronisation iPhone ↔ ordinateur" detail={sync.detail} />
      </ul>
    </Card>
  )
}
