import {
  BarChart3,
  Building2,
  CalendarDays,
  CircleHelp,
  Download,
  Home,
  KeyRound,
  LineChart,
  Map,
  MessageSquareQuote,
  MessageSquareText,
  Settings,
  Smartphone,
  Sparkles,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export interface EntreeNav {
  chemin: string
  libelle: string
  icone: LucideIcon
}

/** Navigation principale (V2) : onglets du bas sur smartphone, haut de la barre latérale sur ordinateur. */
export const ONGLETS: EntreeNav[] = [
  { chemin: '/', libelle: 'Accueil', icone: Home },
  { chemin: '/a-acheter', libelle: 'À acheter', icone: Wallet },
  { chemin: '/mandats', libelle: 'Mandats', icone: KeyRound },
  { chemin: '/carte', libelle: 'Carte', icone: Map },
  { chemin: '/agenda', libelle: 'Agenda', icone: CalendarDays },
]

/** Menu « Outils » : tout le reste de l'application, regroupé (rien n'a été retiré). */
export const MODULES: (EntreeNav & { description: string })[] = [
  { chemin: '/prospection', libelle: 'Toutes les pistes', icone: Target, description: 'Annonces, maisons vides, portefeuille, tournée' },
  { chemin: '/contacts', libelle: 'Contacts', icone: Users, description: 'Propriétaires, clients, notaires' },
  { chemin: '/suggestions', libelle: 'Suggestions du jour', icone: Sparkles, description: 'Qui appeler en premier, annonces à vérifier, anniversaires' },
  { chemin: '/biens', libelle: 'Biens', icone: Building2, description: 'Liste, carte, photos, documents' },
  { chemin: '/argumentaires', libelle: 'Argumentaires d’appel', icone: MessageSquareQuote, description: 'Phrases et réponses aux objections' },
  { chemin: '/marche', libelle: 'Marché local', icone: LineChart, description: 'Prix de vente réels par commune (Statbel)' },
  { chemin: '/communication', libelle: 'Communication', icone: MessageSquareText, description: 'Modèles de messages et campagnes' },
  { chemin: '/equipe', libelle: 'Équipe et statistiques', icone: BarChart3, description: 'Activité, résultats par origine, revue du vendredi, doublons' },
  { chemin: '/import-export', libelle: 'Import, export, sauvegarde', icone: Download, description: 'CSV, Excel, sauvegardes JSON' },
  { chemin: '/installer', libelle: "Installer l'application", icone: Smartphone, description: 'Guide iPhone et Android' },
  { chemin: '/parametres', libelle: 'Paramètres', icone: Settings, description: 'Apparence, seuils, notifications' },
  { chemin: '/aide', libelle: 'Aide', icone: CircleHelp, description: 'Mode d’emploi et questions fréquentes' },
]
