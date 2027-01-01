// Données de démonstration ENTIÈREMENT FICTIVES (rues, prix, dates inventés).
// Marquées « Démo – données fictives », elles se retirent en un clic dans Réglages.

export const DEMO = [
  {
    address: { street: 'Rue Fictive des Tilleuls', number: '14', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012', lat: 50.4255, lng: 4.5060 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 145, land_area: 410, garden: 1, terrace: 1, parking: 1,
      transactions: [{ kind: 'vente', tx_date: '2025-03-14', price: 245000, asking_price: 259000, condition: 'bon', peb: 'D', notes: 'Démo : vendu après 3 visites, acheteur primo-acquérant.' }] }],
  },
  {
    address: { street: 'Rue de l’Exemple', number: '27', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4275, lng: 4.4960 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 128, land_area: 300, garden: 1, terrace: null, parking: 0,
      transactions: [{ kind: 'vente', tx_date: '2024-10-02', price: 198000, asking_price: 215000, condition: 'a_rafraichir', peb: 'E', notes: null }] }],
  },
  {
    address: { street: 'Place de la Démo', number: '3', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4330, lng: 4.4790 },
    units: [
      { label: 'Rez commercial', property_type: 'commerce', bedrooms: null, living_area: 85, land_area: null, garden: null, terrace: null, parking: null,
        transactions: [{ kind: 'location', tx_date: '2024-05-01', rent: 950, charges: 40, asking_rent: 1000, condition: 'bon', notes: null }] },
      { label: 'Appartement 011', property_type: 'appartement', bedrooms: 2, living_area: 78, land_area: null, garden: 0, terrace: 1, parking: null,
        transactions: [
          { kind: 'location', tx_date: '2022-02-01', rent: 620, charges: 50, asking_rent: 650, condition: 'bon', peb: 'C', notes: 'Démo : premier locataire, bail 3 ans.' },
          { kind: 'location', tx_date: '2025-04-01', rent: 690, charges: 55, asking_rent: 700, condition: 'renove', peb: 'C', notes: 'Démo : relocation après rafraîchissement.' },
        ] },
      { label: 'Appartement 021', property_type: 'appartement', bedrooms: 1, living_area: 62, land_area: null, garden: 0, terrace: 0, parking: null,
        transactions: [{ kind: 'location', tx_date: '2024-09-15', rent: 650, charges: 50, condition: 'bon', peb: 'C', notes: null }] },
    ],
  },
  {
    address: { street: 'Boulevard du Modèle', number: '8', postal_code: '6000', localite: 'Charleroi', commune: 'Charleroi', commune_ins: '52011', lat: 50.4120, lng: 4.4470 },
    units: [{ label: 'Boîte 2', property_type: 'appartement', bedrooms: 2, living_area: 85, land_area: null, garden: 0, terrace: 1, parking: 1,
      transactions: [{ kind: 'location', tx_date: '2025-09-01', rent: 780, charges: 60, asking_rent: 800, condition: 'renove', peb: 'B', notes: null }] }],
  },
  {
    address: { street: 'Rue du Spécimen', number: null, postal_code: '6040', localite: 'Jumet', commune: 'Charleroi', commune_ins: '52011', lat: 50.4430, lng: 4.4400 },
    units: [{ label: null, property_type: 'terrain', bedrooms: null, living_area: null, land_area: 620, garden: null, terrace: null, parking: null,
      transactions: [{ kind: 'vente', tx_date: '2023-06-20', price: 85000, condition: null, notes: null }] }],
  },
  // Phase 3 : références du marché (ventes que je n'ai pas réalisées moi-même), fictives elles aussi
  {
    address: { street: 'Rue Fictive du Marché', number: '9', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4290, lng: 4.4925 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 120, land_area: 250, garden: 1, terrace: 0, parking: 0,
      transactions: [{ kind: 'vente', tx_date: '2025-01-20', price: 205000, asking_price: 219000, condition: 'bon', peb: 'D', notes: null, origin: 'marche', source: 'Démo : confrère' }] }],
  },
  {
    address: { street: 'Avenue de la Référence', number: '41', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012', lat: 50.4232, lng: 4.5095 },
    units: [{ label: null, property_type: 'maison', bedrooms: 4, living_area: 160, land_area: 480, garden: 1, terrace: 1, parking: 1,
      transactions: [{ kind: 'vente', tx_date: '2024-11-08', price: 268000, condition: 'renove', peb: 'C', notes: null, origin: 'marche', source: 'Démo : notaire' }] }],
  },
  // Référence du marché connue seulement par son annonce : prix demandé, prix obtenu inconnu (jamais compté)
  {
    address: { street: 'Rue de l’Annonce', number: '5', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011', lat: 50.4268, lng: 4.4962 },
    units: [{ label: null, property_type: 'maison', bedrooms: 3, living_area: 135, land_area: 300, garden: 1, terrace: 1, parking: 0,
      transactions: [{ kind: 'vente', tx_date: '2025-06-02', price: null, asking_price: 239000, condition: 'bon', peb: 'D', notes: null, origin: 'marche', source: 'Démo : annonce en ligne' }] }],
  },
];

// Espace « Affiches publicitaires » : emplacements ENTIÈREMENT FICTIFS (rues inventées).
// poses / retraits : [il y a N jours, nombre d'affiches]. Total : 9 emplacements, dont 8 actifs avec 12 affiches en place.
export const DEMO_POSTERS = [
  { street: 'Rue Fictive des Affiches', number: '12', postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011',
    lat: 50.4352, lng: 4.4872, note: 'Démo : sur la clôture, côté parking.', poses: [[21, 2]] },
  { street: 'Chaussée de l’Essai', number: null, postal_code: '6060', localite: 'Gilly', commune: 'Charleroi', commune_ins: '52011',
    lat: 50.4268, lng: 4.4715, note: 'Démo : terrain sans numéro, face au n° 30.', poses: [[9, 1]] },
  { street: 'Rue du Panneau Imaginaire', number: '5', postal_code: '6040', localite: 'Jumet', commune: 'Charleroi', commune_ins: '52011',
    lat: 50.4441, lng: 4.4340, note: null, poses: [[35, 1]] },
  { street: 'Avenue de la Démo', number: '88', postal_code: '6001', localite: 'Marcinelle', commune: 'Charleroi', commune_ins: '52011',
    lat: 50.3890, lng: 4.4420, note: 'Démo : façade et pignon.', poses: [[48, 3]], retraits: [[6, 1]] },
  { street: 'Rue Imaginaire', number: '40', postal_code: '6200', localite: 'Châtelineau', commune: 'Châtelet', commune_ins: '52012',
    lat: 50.4190, lng: 4.5120, note: null, poses: [[14, 1]] },
  { street: 'Place du Test', number: '2', postal_code: '6220', localite: 'Fleurus', commune: 'Fleurus', commune_ins: '52021',
    lat: 50.4832, lng: 4.5480, note: 'Démo : commerce d’angle.', poses: [[30, 1], [12, 1]] },
  { street: 'Rue de l’Essai', number: '19', postal_code: '6180', localite: 'Courcelles', commune: 'Courcelles', commune_ins: '52015',
    lat: 50.4620, lng: 4.3750, note: null, poses: [[4, 1]] },
  { street: 'Rue Fictive du Moulin', number: '7', postal_code: '6110', localite: 'Montigny-le-Tilleul', commune: 'Montigny-le-Tilleul', commune_ins: '52048',
    lat: 50.3790, lng: 4.3800, note: null, poses: [[27, 2]] },
  { street: 'Rue du Passé Fictif', number: '3', postal_code: '6240', localite: 'Farciennes', commune: 'Farciennes', commune_ins: '52018',
    lat: 50.4330, lng: 4.5450, note: 'Démo : bien vendu, affiche retirée.', poses: [[70, 1]], retraits: [[33, 1]] },
];
