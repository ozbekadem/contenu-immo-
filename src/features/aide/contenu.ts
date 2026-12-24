/** Textes de l'aide : un petit guide par écran et les questions fréquentes. */

export interface GuideEcran {
  /** Début du chemin de l'écran (« / » seul pour l'accueil, « connexion » pour l'écran de connexion). */
  chemin: string
  titre: string
  resume: string
  etapes: string[]
}

export interface Question {
  q: string
  r: string
  /** Écrans où la question est mise en avant. */
  ecrans?: string[]
}

export const GUIDES: GuideEcran[] = [
  {
    chemin: 'connexion',
    titre: 'Se connecter',
    resume: 'Votre compte est créé par l’administrateur de l’agence. Vous vous connectez avec votre email et votre mot de passe.',
    etapes: [
      'Tapez votre adresse email dans la première case.',
      'Tapez votre mot de passe dans la deuxième case (les lettres s’affichent en points, c’est normal).',
      'Appuyez sur « Se connecter ».',
      'Pas encore de mot de passe, ou oublié ? Tapez votre email puis appuyez sur « Mot de passe oublié ? » : vous recevez un email pour en choisir un.',
    ],
  },
  {
    chemin: '/',
    titre: 'Accueil',
    resume: 'Votre liste de la journée : qui appeler, dans quel ordre, et vos rendez-vous.',
    etapes: [
      'Les couleurs indiquent l’urgence : rouge = en retard, orange = aujourd’hui, jaune = bientôt, vert = tout va bien.',
      'Appuyez sur une personne pour l’appeler, lui écrire un SMS, un WhatsApp ou un email.',
      'Au retour dans l’application, notez en un appui comment ça s’est passé et choisissez la prochaine relance.',
      '« Session d’appels » enchaîne tous vos appels l’un après l’autre, avec l’argumentaire.',
    ],
  },
  {
    chemin: '/reperer',
    titre: 'Repérer un bien',
    resume: 'Dans la rue : une affiche, une maison vide ? Enregistrez-la en quelques secondes, même sans réseau.',
    etapes: [
      'Prenez une ou plusieurs photos.',
      'La position GPS et l’adresse se remplissent toutes seules (vérifiez le numéro).',
      'Notez le numéro de téléphone de l’affiche si il y en a un : l’application vous prévient s’il est déjà connu.',
      'Appuyez sur « Enregistrer ». Sans réseau, tout est envoyé plus tard, automatiquement.',
    ],
  },
  {
    chemin: '/a-acheter',
    titre: 'À acheter',
    resume: 'Les maisons que vous voulez acheter : annonces et maisons vides, avec visites et offres.',
    etapes: [
      'Choisissez « Annonces » ou « Maisons vides » en haut.',
      'Appuyez sur une maison pour voir sa fiche, ses photos et vos offres.',
      '« Tournée » : cochez des adresses, elles se relient sur la carte, puis lancez l’itinéraire dans Google Maps.',
    ],
  },
  {
    chemin: '/mandats',
    titre: 'Mandats',
    resume: 'Les propriétaires à convaincre de vous confier la vente : annonces, maisons vides et anciens clients.',
    etapes: [
      'Choisissez « Annonces », « Maisons vides » ou « Portefeuille » en haut.',
      'Appuyez sur une piste pour voir sa fiche, le propriétaire et la prochaine relance.',
      '« Tournée » : cochez des adresses, elles se relient sur la carte, puis lancez l’itinéraire dans Google Maps.',
    ],
  },
  {
    chemin: '/carte',
    titre: 'Carte',
    resume: 'Toutes vos maisons sur la carte, ou en liste.',
    etapes: ['Appuyez sur une épingle pour ouvrir la fiche.', '« Autour de moi » trie les maisons de la plus proche à la plus éloignée.'],
  },
  {
    chemin: '/prospection',
    titre: 'Toutes les pistes',
    resume: 'Toutes vos pistes ensemble (achats et mandats) : annonces et affiches, maisons vides, portefeuille.',
    etapes: [
      'Choisissez une catégorie en haut pour filtrer les pistes.',
      'Appuyez sur une piste pour voir sa fiche, ses photos et les infos publiques du bien.',
      '« Tournée » : cochez des adresses, elles se relient sur la carte, puis lancez l’itinéraire dans Google Maps.',
    ],
  },
  {
    chemin: '/pistes/',
    titre: 'Fiche d’une piste',
    resume: 'Tout sur un bien repéré : photos, propriétaire, prix du marché, infos publiques et suivi.',
    etapes: [
      'Choisissez l’objectif : « Obtenir le mandat » ou « Acheter le bien ».',
      'Faites avancer l’étape (contacté, visite, offre, mandat…) au fur et à mesure.',
      'Les infos publiques (cadastre, zone, inondation, sous-sol…) arrivent toutes seules : elles sont indicatives.',
      'En achat : la calculette donne le prix maximum à proposer, et vous suivez vos offres.',
    ],
  },
  {
    chemin: '/session',
    titre: 'Session d’appels',
    resume: 'Un appel après l’autre, sans rien chercher.',
    etapes: [
      'L’application affiche la personne suivante et l’argumentaire adapté.',
      'Appelez, puis notez le résultat en un appui (joint, pas joint, rendez-vous…).',
      'Passez au suivant. Vous pouvez quitter à tout moment, rien n’est perdu.',
    ],
  },
  {
    chemin: '/argumentaires',
    titre: 'Argumentaires d’appel',
    resume: 'Les phrases pour démarrer un appel et les réponses aux objections courantes.',
    etapes: ['Choisissez la situation (affiche, maison vide, succession…).', 'Lisez la phrase d’accroche puis les réponses aux objections pendant l’appel.'],
  },
  {
    chemin: '/contacts/',
    titre: 'Fiche contact',
    resume: 'Coordonnées, historique des échanges, biens, documents et accords RGPD.',
    etapes: [
      'Appuyez sur le téléphone, le SMS, WhatsApp ou l’email pour contacter la personne.',
      '« Modifier » pour corriger ou compléter. Aucun champ n’est obligatoire.',
      'Notez ses accords (SMS, email…) pour pouvoir l’inclure dans les campagnes.',
    ],
  },
  {
    chemin: '/contacts',
    titre: 'Contacts',
    resume: 'Toutes les personnes : prospects, propriétaires, clients.',
    etapes: [
      'Tapez un nom, un numéro ou une rue dans la recherche : le résultat est immédiat.',
      'Le bouton « + » crée une nouvelle fiche. Si le numéro existe déjà, l’application vous prévient.',
    ],
  },
  {
    chemin: '/agenda',
    titre: 'Agenda',
    resume: 'Vos rendez-vous et relances, jour par jour.',
    etapes: [
      'Faites glisser ou utilisez les flèches pour changer de jour.',
      'Ajoutez un rendez-vous avec le bouton prévu à cet effet.',
      'Si Google Agenda est relié (Paramètres), tout s’y retrouve aussi.',
    ],
  },
  {
    chemin: '/biens',
    titre: 'Biens',
    resume: 'La liste et la carte de tous les biens, avec photos, documents et prix du marché.',
    etapes: ['Passez de la liste à la carte avec le bouton en haut.', 'Appuyez sur un bien pour ouvrir sa fiche.'],
  },
  {
    chemin: '/marche',
    titre: 'Marché local',
    resume: 'Les prix de vente réels (Statbel) par commune et par type de bien.',
    etapes: ['Choisissez la commune et le type de bien.', 'Le graphique montre l’évolution du prix médian, avec ou sans l’inflation.'],
  },
  {
    chemin: '/communication',
    titre: 'Communication',
    resume: 'Modèles de messages et campagnes SMS, WhatsApp ou email.',
    etapes: [
      'Créez une campagne, choisissez le canal et les destinataires.',
      'Seules les personnes qui ont donné leur accord pour ce canal sont gardées (RGPD).',
      'Suivez l’envoi message par message.',
    ],
  },
  {
    chemin: '/equipe',
    titre: 'Équipe et statistiques',
    resume: 'L’activité de chacun et les résultats, et pour l’administrateur : les rôles et les accès.',
    etapes: ['Consultez appels, personnes jointes, rendez-vous et mandats.', 'Administrateur : choisissez le rôle de chaque membre (administrateur, collaborateur, stagiaire).'],
  },
  {
    chemin: '/revue',
    titre: 'Revue du vendredi',
    resume: 'Le bilan de la semaine et les points à ne pas oublier, dont la sauvegarde.',
    etapes: ['Parcourez les chiffres de la semaine.', 'Faites la sauvegarde proposée et rangez le fichier dans votre Google Drive.'],
  },
  {
    chemin: '/doublons',
    titre: 'Doublons',
    resume: 'Les fiches qui semblent identiques, à fusionner.',
    etapes: ['Comparez les deux fiches.', 'Fusionnez : rien n’est perdu, rien n’est effacé.'],
  },
  {
    chemin: '/import-export',
    titre: 'Import, export, sauvegarde',
    resume: 'Faire entrer ou sortir vos données.',
    etapes: [
      'Importer : choisissez un fichier CSV ou Excel, les colonnes sont reconnues toutes seules (annulable).',
      'Exporter : un fichier Excel ou CSV de vos contacts et biens.',
      '« Sauvegarde complète » : un fichier à garder en lieu sûr, une fois par semaine.',
    ],
  },
  {
    chemin: '/installer',
    titre: 'Installer l’application',
    resume: 'Mettre Prospect’Immo sur l’écran d’accueil du téléphone, comme une vraie application.',
    etapes: ['Suivez les étapes affichées pour votre appareil (iPhone, Android ou ordinateur).'],
  },
  {
    chemin: '/parametres',
    titre: 'Paramètres',
    resume: 'Compte, synchronisation, Google Agenda, notifications, verrouillage, couleurs.',
    etapes: [
      '« Activité » : agence, marchand de biens, ou les deux.',
      '« Verrouillage » : un code ou Face ID pour protéger l’application.',
      '« Données de démonstration » : supprimez les fiches fictives quand vous commencez pour de vrai.',
    ],
  },
  {
    chemin: '/plus',
    titre: 'Plus',
    resume: 'Tous les autres écrans de l’application (contacts, biens, argumentaires, marché, sauvegardes, paramètres…).',
    etapes: ['Appuyez sur un écran pour l’ouvrir. La flèche en haut à gauche vous ramène ici.'],
  },
  {
    chemin: '/aide',
    titre: 'Aide',
    resume: 'Le mode d’emploi de chaque écran et les réponses aux questions fréquentes.',
    etapes: ['Tapez un mot dans la recherche, ou ouvrez une question pour lire la réponse.', 'Le bouton « ? » en haut de chaque écran ouvre l’aide de cet écran.'],
  },
]

export const QUESTIONS: Question[] = [
  {
    q: 'Je n’ai pas de mot de passe, ou je l’ai oublié',
    r: 'Sur l’écran de connexion, tapez votre adresse email puis appuyez sur « Mot de passe oublié ? ». Vous recevez un email (regardez aussi dans les courriers indésirables) avec un lien pour choisir votre mot de passe. Il doit faire au moins 8 caractères.',
    ecrans: ['connexion'],
  },
  {
    q: 'La connexion est refusée',
    r: 'Vérifiez l’adresse email (pas d’espace à la fin) et le mot de passe (majuscules comprises). Si le problème continue, demandez à l’administrateur de l’agence de vérifier que votre compte existe et que votre accès est actif.',
    ecrans: ['connexion'],
  },
  {
    q: 'La case du mot de passe reste vide quand je tape',
    r: 'Appuyez une fois au milieu de la case « Mot de passe » pour la sélectionner, puis tapez. Les lettres s’affichent sous forme de points, c’est normal. Si votre téléphone propose un mot de passe enregistré, vous pouvez le choisir.',
    ecrans: ['connexion'],
  },
  {
    q: 'Est-ce que ça marche sans Internet ?',
    r: 'Oui. Tout est d’abord enregistré sur votre téléphone. Dès que le réseau revient, l’application envoie tout au serveur toute seule. Le petit indicateur en haut montre si tout est bien envoyé.',
    ecrans: ['/', '/reperer'],
  },
  {
    q: 'Je ne vois pas une fiche créée par un collègue',
    r: 'Attendez quelques secondes avec Internet : la synchronisation est automatique. Si l’indicateur en haut signale un problème, fermez puis rouvrez l’application.',
    ecrans: ['/contacts', '/prospection'],
  },
  {
    q: 'Comment installer l’application sur mon téléphone ?',
    r: 'Ouvrez Plus (les trois points en haut à droite) → « Installer l’application » et suivez les étapes pour iPhone ou Android. Ensuite, ouvrez toujours Prospect’Immo depuis son icône.',
    ecrans: ['/plus', '/installer'],
  },
  {
    q: 'Que veulent dire les couleurs ?',
    r: 'Rouge : relance en retard. Orange : à faire aujourd’hui. Jaune : bientôt. Vert : tout va bien. Les délais se règlent dans Paramètres.',
    ecrans: ['/'],
  },
  {
    q: 'J’ai supprimé une fiche par erreur',
    r: 'Rien n’est vraiment effacé : les fiches sont archivées et chaque modification est gardée. Prévenez l’administrateur, elle peut être récupérée.',
  },
  {
    q: 'Comment supprimer les contacts de démonstration ?',
    r: 'Paramètres → « Données de démonstration » → supprimer. Seules les fiches marquées « Démo » partent.',
    ecrans: ['/parametres'],
  },
  {
    q: 'Pourquoi un contact n’est pas dans ma campagne ?',
    r: 'Une campagne ne part qu’aux personnes qui ont donné leur accord pour ce canal (RGPD). Ouvrez la fiche du contact et cochez son accord s’il l’a donné. Un appel ou un message individuel reste possible.',
    ecrans: ['/communication', '/contacts/'],
  },
  {
    q: 'J’ai perdu mon téléphone',
    r: 'Depuis un autre appareil : Paramètres → Compte et synchronisation → « Déconnecter » à côté du téléphone perdu. Dès qu’il retrouve Internet, ses données Prospect’Immo sont effacées.',
    ecrans: ['/parametres'],
  },
  {
    q: 'J’ai oublié mon code de verrouillage',
    r: 'Déconnectez-vous puis reconnectez-vous avec votre email et votre mot de passe : vos données reviennent du serveur.',
    ecrans: ['/parametres'],
  },
  {
    q: 'Les infos publiques d’un bien sont-elles fiables ?',
    r: 'Elles viennent de la Région wallonne et sont indicatives. Elles ne remplacent pas les renseignements urbanistiques demandés par le notaire.',
    ecrans: ['/pistes/', '/biens'],
  },
  {
    q: 'Comment avoir la dernière version ?',
    r: 'Les mises à jour sont automatiques. Quand un bandeau « Nouvelle version » apparaît, appuyez dessus pour recharger.',
  },
]

/** Le guide qui correspond le mieux à l'écran affiché (le chemin le plus précis l'emporte). */
export function guidePour(chemin: string): GuideEcran | undefined {
  const correspond = (g: GuideEcran) =>
    g.chemin === chemin || (g.chemin !== '/' && (g.chemin.endsWith('/') ? chemin.startsWith(g.chemin) : chemin.startsWith(g.chemin + '/')))
  return GUIDES.filter(correspond).sort((a, b) => b.chemin.length - a.chemin.length)[0]
}

/** Questions à montrer sur cet écran : d'abord celles de l'écran, puis les générales, puis les autres (sauf la connexion, déjà passée). */
export function questionsPour(chemin: string): Question[] {
  const g = guidePour(chemin)?.chemin
  const ici = QUESTIONS.filter((q) => g && q.ecrans?.includes(g))
  const generales = QUESTIONS.filter((q) => !q.ecrans)
  const autres = QUESTIONS.filter((q) => q.ecrans && !ici.includes(q) && !q.ecrans.includes('connexion'))
  return [...ici, ...generales, ...autres]
}
