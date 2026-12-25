# MyPinMap – Proposition de mise en service réelle

Proposition seulement : rien n'est créé, mis en ligne ni payé sans votre accord.

## Principe

MyPinMap reste une application web privée. Vous l'utilisez dans le navigateur de votre ordinateur et vous l'installez sur l'écran d'accueil de votre iPhone. Rien n'est à installer depuis l'App Store.

Trois services, tous à votre nom et propres à MyPinMap, séparés de Prospect'Immo :

| Rôle | Service | Formule proposée |
|---|---|---|
| Base de données, connexion, photos privées | Supabase (nouveau projet « MyPinMap », serveurs en Europe) | Gratuite |
| Site sécurisé (https) | Netlify (nouveau site « MyPinMap ») | Gratuite |
| Copie de sauvegarde hors Supabase | Backblaze B2 (Europe, copies verrouillées 30 jours) | Pratiquement gratuite |

## Étapes (environ une demi-journée, avec vous)

1. **Comptes.** Vous créez ou confirmez vos comptes Supabase, Netlify et Backblaze, avec la double authentification. Je ne crée aucun compte à votre place.
2. **Base de données.** Je crée le projet Supabase MyPinMap et j'y applique les migrations déjà testées. Puis :
   - les inscriptions publiques sont désactivées ;
   - un seul compte, le vôtre ;
   - l'espace photos est privé ;
   - les règles d'accès sont vérifiées.
3. **Site.** Je publie le site Netlify avec la seule clé publique (`publishable`). Aucune clé secrète n'est envoyée au navigateur.
4. **Sauvegardes.** J'active la sauvegarde quotidienne vers Backblaze, puis je fais une vraie restauration d'essai.
5. **Données.** La base réelle démarre vide et l'encodage reste exclusivement manuel. Les données fictives restent dans l'environnement de test : aucune ne passe dans la base réelle.
6. **Appareils.**
   - Ordinateur : Chrome ou Edge, puis « Installer MyPinMap ».
   - iPhone : Safari, puis Partager, puis « Sur l'écran d'accueil ».
   - Le mot de passe est enregistré dans le trousseau iCloud, ce qui permet de se connecter avec Face ID.
7. **Gel.** Une version stable est figée, avec son point de restauration.

## Vérifications indispensables avant d'encoder vos vrais biens

- Seul votre compte se connecte : une inscription ou un second compte sont refusés.
- Un autre compte ne voit et ne modifie rien : adresses, transactions, notes, photos.
- Les photos ne s'ouvrent pas par un lien direct sans connexion.
- Aucune clé secrète n'est présente dans le site publié.
- Le mode client masque les numéros, les boîtes, les notes, les sources et les photos masquées, sur l'ordinateur et sur l'iPhone.
- La sauvegarde quotidienne fonctionne, et une restauration complète est faite au moins une fois.
- Un rapport PDF est généré depuis l'iPhone et depuis l'ordinateur.
- La recherche d'adresses et le fond de carte de Wallonie fonctionnent depuis l'adresse réelle du site.
- Les 124 tests automatiques sont relancés sur la version publiée.

## Coûts et limites (vérifiés en décembre 2026, à reconfirmer le jour J)

| Poste | Offre | Limites utiles | Coût |
|---|---|---|---|
| Supabase | Gratuite | 500 Mo de base, 1 Go de photos, 5 Go de trafic sortant par mois ; pause après 7 jours sans utilisation (relance manuelle, sans perte) | 0 € |
| Netlify | Gratuite | 300 crédits par mois, soit environ 15 Go de trafic ; arrêt du site jusqu'au mois suivant en cas de dépassement, jamais de facture | 0 € |
| Backblaze B2 | À l'usage | 10 Go gratuits, puis 6,95 $ par To et par mois | 0 € au départ |
| Nom de domaine (facultatif) | — | — | 0 € (sous-domaine) à environ 15 € par an |
| **Total de départ** | | | **0 € par mois** |

Ordres de grandeur pour un seul utilisateur :
- L'application est mise en cache sur l'appareil après la première visite : le trafic Netlify reste faible.
- Les photos passent par Supabase. 5 Go représentent plusieurs dizaines de milliers d'affichages de photos par mois.
- Les Réglages affichent l'espace photos utilisé par rapport à 1 Go, avec une alerte à 80 %.
- Si les besoins grandissent : Supabase Pro coûte environ 25 $ par mois (aucune mise en pause, 100 Go de photos). Je vous indiquerais ce coût avant toute décision.

## Ce que j'attendrai de vous

- Votre accord explicite pour lancer la mise en service.
- La création ou la confirmation de vos trois comptes, avec la double authentification.
- Votre choix d'adresse du site : l'adresse Netlify gratuite, ou un sous-domaine de votre site.
