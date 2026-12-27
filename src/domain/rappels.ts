import type { Bien, Contact, Evenement, Piste } from '@/data/types'

/**
 * Étape 7 : trois systèmes complémentaires et réglables, plus les rendez-vous.
 * 1. Récapitulatif quotidien (8 h 30) ; 2. notification individuelle pour une relance À HEURE PRÉCISE ;
 * 3. rappel facultatif (17 h 30) s'il reste des prospects à traiter ; 4. rendez-vous N minutes avant.
 * Une notification vue ou ignorée ne traite jamais un prospect : seuls un résultat, un report ou une clôture le font.
 */
export interface PreferencesNotifications {
  /** Notification individuelle pour les relances qui ont une heure précise. */
  relances: boolean
  /** Minutes avant un rendez-vous (0 = à l'heure ; null = pas de rappel). */
  rdvMinutes: number
  rdv?: boolean
  resumeMatin: boolean
  /** « HH:MM », heure de Bruxelles. */
  heureMatin: string
  /** Rappel de fin de journée s'il reste des prospects à traiter (facultatif). */
  rappelSoir?: boolean
  heureSoir?: string
  weekEnd: boolean
}

export const PREFERENCES_DEFAUT: PreferencesNotifications = {
  relances: true,
  rdvMinutes: 30,
  rdv: true,
  resumeMatin: true,
  heureMatin: '08:30',
  rappelSoir: false,
  heureSoir: '17:30',
  weekEnd: false,
}

/** Minutes depuis minuit et jour ISO (1 = lundi) à Bruxelles. */
function horlogeBruxelles(d: Date): { minutes: number; isoJour: number; date: string } {
  const f = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  const jours: Record<string, number> = { 'lun.': 1, 'mar.': 2, 'mer.': 3, 'jeu.': 4, 'ven.': 5, 'sam.': 6, 'dim.': 7 }
  return { minutes: Number(p.hour) * 60 + Number(p.minute), isoJour: jours[p.weekday!] ?? 1, date: `${p.year}-${p.month}-${p.day}` }
}
const versMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export interface CompteJour {
  retard: number
  jour: number
  verifications: number
  rdv: number
}

/**
 * Ce qui reste à traiter aujourd'hui (mêmes règles que l'accueil) : dossiers actifs et contacts suivis,
 * hors « Ne plus contacter ». Un prospect traité a une échéance future : il n'est plus compté.
 */
export function compterJour(d: { contacts: Contact[]; pistes: Piste[]; evenements: Evenement[] }, maintenant: Date): CompteJour {
  const debut = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate()).getTime()
  const fin = debut + 86_400_000
  const contacts = new Map(d.contacts.map((c) => [c.id, c]))
  const enCours = d.pistes.filter((p) => !p.archivedAt && !p.cloture && p.statut !== 'gagne' && p.statut !== 'perdu')
  const avecDossier = new Set(enCours.map((p) => p.contactId))
  const r: CompteJour = { retard: 0, jour: 0, verifications: 0, rdv: 0 }
  const compter = (iso: string | null | undefined) => {
    const t = iso ? new Date(iso).getTime() : -Infinity // sans date = à traiter
    if (t < debut) r.retard++
    else if (t < fin) r.jour++
  }
  for (const p of enCours) {
    if (p.contactId && contacts.get(p.contactId)?.nePasContacter) continue
    compter(p.prochaineRelanceAt)
    if (p.categorie === 'annonce' && p.prochaineAction !== 'verifier_annonce' && p.veilleProchaine && new Date(p.veilleProchaine).getTime() < fin) r.verifications++
  }
  for (const c of d.contacts) {
    if (c.archivedAt || c.nePasContacter) continue
    if (avecDossier.has(c.id) && !c.prochaineRelanceAt) continue
    if (!avecDossier.has(c.id) && !c.prochaineRelanceAt) continue // contact au suivi conclu ou encore sans action : signalé par le contrôle
    compter(c.prochaineRelanceAt)
  }
  r.rdv = d.evenements.filter((e) => !e.archivedAt && new Date(e.debut).getTime() >= debut && new Date(e.debut).getTime() < fin).length
  return r
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

export function texteResume(c: CompteJour): string {
  return [
    c.retard && `${c.retard} en retard`,
    c.jour && `${c.jour} aujourd’hui`,
    c.verifications && pluriel(c.verifications, 'annonce') + ' à vérifier',
    c.rdv && `${c.rdv} rendez-vous`,
  ]
    .filter(Boolean)
    .join(', ')
}

export interface Rappel {
  /** Même clé que le serveur : une notification reçue des deux côtés ne s'affiche qu'une fois. */
  cle: string
  titre: string
  corps: string
  url: string
}

const nom = (c: Contact) => [c.prenom, c.nom].filter(Boolean).join(' ').trim() || c.societe || 'un contact'
const adresse = (b: Bien | undefined) => {
  const a = b?.adresse
  const rue = a ? [a.rue, a.numero].filter(Boolean).join(' ') : ''
  return [rue, a?.ville].filter(Boolean).join(', ') || 'bien sans adresse'
}
const heure = (iso: string) => new Intl.DateTimeFormat('fr-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' }).format(new Date(iso)).replace(':', 'h')

/**
 * Rappels à afficher maintenant (mêmes règles que le serveur, voir rappels_a_envoyer) :
 * relances arrivées à l'heure prévue et rendez-vous dans N minutes, pour l'utilisateur
 * (fiches qui lui sont attribuées, ou attribuées à personne).
 */
export function rappelsDus(
  d: { contacts: Contact[]; pistes: Piste[]; biens: Bien[]; evenements: Evenement[] },
  prefs: PreferencesNotifications,
  options: { maintenant: Date; fenetreMs: number; utilisateur: string | null },
): Rappel[] {
  const { maintenant, fenetreMs, utilisateur } = options
  const t = maintenant.getTime()
  const dansFenetre = (ms: number) => ms <= t && ms > t - fenetreMs
  const aMoi = (f: { collaborateurId: string | null; createdBy: string | null }) => {
    const pour = f.collaborateurId ?? f.createdBy
    return !pour || !utilisateur || pour === utilisateur
  }
  const contacts = new Map(d.contacts.map((c) => [c.id, c]))
  const biens = new Map(d.biens.map((b) => [b.id, b]))
  const enCours = d.pistes.filter((p) => !p.archivedAt && p.statut !== 'gagne' && p.statut !== 'perdu')
  const liste: Rappel[] = []

  if (prefs.relances) {
    for (const c of d.contacts) {
      if (c.archivedAt || c.nePasContacter || !c.relanceHeure || !c.prochaineRelanceAt || !aMoi(c)) continue
      if (!dansFenetre(new Date(c.prochaineRelanceAt).getTime())) continue
      liste.push({
        cle: `relance:contacts:${c.id}:${c.prochaineRelanceAt}`,
        titre: `📞 Relancer ${nom(c)}`,
        corps: c.telephones[0]?.numero ? `Téléphone : ${c.telephones[0].numero}` : 'Prévue maintenant',
        url: `/contacts/${c.id}`,
      })
    }
    for (const p of enCours) {
      if (!p.relanceHeure || !p.prochaineRelanceAt || !dansFenetre(new Date(p.prochaineRelanceAt).getTime())) continue
      const proprio = p.contactId ? contacts.get(p.contactId) : undefined
      if (proprio?.nePasContacter) continue
      if (!aMoi({ collaborateurId: p.collaborateurId ?? proprio?.collaborateurId ?? null, createdBy: p.createdBy })) continue
      liste.push({
        cle: `relance:pistes:${p.id}:${p.prochaineRelanceAt}`,
        titre: `📞 ${p.categorie === 'maison_vide' ? 'Maison vide' : 'Annonce'} – ${adresse(biens.get(p.bienId))}`,
        corps: (proprio ? `Appeler ${nom(proprio)}` : 'Propriétaire encore inconnu') + (p.alerte ? ` · ${p.alerte}` : ''),
        url: `/pistes/${p.id}`,
      })
    }
  }
  for (const e of prefs.rdv === false ? [] : d.evenements) {
    if (e.archivedAt || e.journee || !aMoi(e)) continue
    if (!dansFenetre(new Date(e.debut).getTime() - prefs.rdvMinutes * 60_000)) continue
    liste.push({ cle: `rdv:${e.id}:${e.debut}`, titre: `📅 ${e.titre || 'Rendez-vous'} à ${heure(e.debut)}`, corps: e.lieu || 'Rendez-vous', url: '/agenda' })
  }

  // Récapitulatif du matin et rappel du soir (une fois par jour, dans la fenêtre qui suit l'heure choisie).
  const h = horlogeBruxelles(maintenant)
  const ouvrable = prefs.weekEnd || h.isoJour < 6
  const fenetreMin = Math.max(1, Math.round(fenetreMs / 60_000))
  const aLHeure = (hhmm: string) => h.minutes >= versMinutes(hhmm) && h.minutes < versMinutes(hhmm) + fenetreMin
  if (ouvrable && (prefs.resumeMatin || prefs.rappelSoir)) {
    const c = compterJour(d, maintenant)
    const aTraiter = c.retard + c.jour + c.verifications
    if (prefs.resumeMatin && aLHeure(prefs.heureMatin) && aTraiter + c.rdv > 0)
      liste.push({ cle: `matin:${h.date}`, titre: `Bonjour ! ${texteResume(c)}`, corps: 'Ouvre Prospect’Immo pour traiter tes prospects.', url: '/' })
    if (prefs.rappelSoir && aLHeure(prefs.heureSoir ?? '17:30') && aTraiter > 0)
      liste.push({
        cle: `soir:${h.date}`,
        titre: `Il reste ${pluriel(aTraiter, 'prospect')} à traiter`,
        corps: [c.retard && `${c.retard} en retard`, c.jour && `${c.jour} prévu${c.jour > 1 ? 's' : ''} aujourd’hui`, c.verifications && pluriel(c.verifications, 'annonce') + ' à vérifier'].filter(Boolean).join(', '),
        url: '/',
      })
  }
  return liste
}

export interface RappelPlanifie extends Rappel {
  /** Moment d'envoi prévu (ISO). */
  quand: string
}

/**
 * Serveur de test (étape 7) : calcule à l'avance les notifications des prochaines heures, minute par
 * minute, avec exactement les mêmes règles que rappelsDus(). Le serveur n'a plus qu'à les envoyer à
 * l'heure, même application fermée. Le planning est recalculé à chaque modification : un dossier
 * clôturé ou reporté disparaît donc du planning.
 */
export function planifierRappels(
  d: { contacts: Contact[]; pistes: Piste[]; biens: Bien[]; evenements: Evenement[] },
  prefs: PreferencesNotifications,
  options: { depuis: Date; heures: number; utilisateur: string | null },
): RappelPlanifie[] {
  const debut = Math.floor(options.depuis.getTime() / 60_000) * 60_000
  const vus = new Set<string>()
  const liste: RappelPlanifie[] = []
  for (let t = debut + 60_000; t <= debut + options.heures * 3_600_000; t += 60_000) {
    for (const r of rappelsDus(d, prefs, { maintenant: new Date(t), fenetreMs: 60_000, utilisateur: options.utilisateur })) {
      if (vus.has(r.cle)) continue
      vus.add(r.cle)
      liste.push({ ...r, quand: new Date(t).toISOString() })
    }
  }
  return liste
}
