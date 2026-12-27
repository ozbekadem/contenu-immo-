import { CalendarX2, Clock } from 'lucide-react'
import { useState } from 'react'
import { Saisie } from '@/components/ui/Champ'
import { depuisDateLocale, versDateLocale, dateBe } from '@/domain/dates'
import { dateRelance, DELAIS_RELANCE } from '@/domain/relance'

const JOUR = new Intl.DateTimeFormat('fr-BE', { weekday: 'long' })
const FORMAT = { format: (d: Date) => `${JOUR.format(d)} ${dateBe(d)}` }

/** Choix de la prochaine relance en un appui : +1 semaine, +1 mois, +3 mois, +6 mois ou date au choix. */
/** `obligatoire` : dossier actif, pas d'option « Aucune ». */
/** Étape 7 : `heureFixe` = la relance a une heure précise (choisie avant ou après le jour) : notification à cette heure. */
export function RelanceChoix({
  valeur,
  onChange,
  obligatoire = false,
  heureFixe = false,
  immediat = false,
}: {
  valeur: string | null
  onChange: (iso: string | null, heureFixe: boolean) => void
  obligatoire?: boolean
  heureFixe?: boolean
  /** Feuille qui enregistre dès le choix du jour : l'heure se choisit d'abord, sans enregistrer. */
  immediat?: boolean
}) {
  const jour = versDateLocale(valeur)
  const aujourdhui = new Date()
  const [heure, setHeure] = useState(() => {
    if (!heureFixe || !valeur) return ''
    const d = new Date(valeur)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  })
  const [h, mi] = heure ? heure.split(':').map(Number) : [9, 0]
  const choisir = (j: string) => {
    const iso = depuisDateLocale(j, h, mi)
    if (iso || !obligatoire) onChange(iso, !!heure && !!iso)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {DELAIS_RELANCE.map(({ code, libelle }) => {
          const j = versDateLocale(dateRelance(code, aujourdhui).toISOString())
          const actif = jour === j
          return (
            <button
              key={code}
              type="button"
              aria-pressed={actif}
              onClick={() => choisir(j)}
              className={`presse h-12 rounded-2xl text-sm font-bold transition-colors ${actif ? 'degrade text-white shadow-primaire' : 'bg-primaire-doux text-primaire-texte'}`}
            >
              {libelle}
            </button>
          )
        })}
      </div>
      <div className="flex gap-2">
        <Saisie
          type="date"
          aria-label="Date de relance"
          value={jour}
          min={versDateLocale(aujourdhui.toISOString())}
          onChange={(e) => (e.target.value || !obligatoire) && (e.target.value ? choisir(e.target.value) : onChange(null, false))}
          className="flex-1"
        />
        <label className="flex h-12 items-center gap-1.5 rounded-2xl bg-surface-2 px-3 text-sm font-semibold text-doux" title="Heure précise (facultatif) : notification à cette heure">
          <Clock className="size-4 shrink-0" aria-hidden />
          <input
            type="time"
            aria-label="Heure précise (facultatif)"
            value={heure}
            onChange={(e) => {
              setHeure(e.target.value)
              if (jour && !immediat) {
                const [hh, mm] = e.target.value ? e.target.value.split(':').map(Number) : [9, 0]
                onChange(depuisDateLocale(jour, hh, mm), !!e.target.value)
              }
            }}
            className="w-[5.5rem] bg-transparent text-texte outline-none"
          />
        </label>
        {valeur && !obligatoire && (
          <button type="button" onClick={() => onChange(null, false)} className="presse flex h-12 items-center gap-1.5 rounded-2xl bg-surface-2 px-3 text-sm font-semibold text-doux">
            <CalendarX2 className="size-4" aria-hidden /> Aucune
          </button>
        )}
      </div>
      <p className="text-sm text-doux">
        {valeur ? (
          <>
            Relance prévue le <strong className="text-texte first-letter:uppercase">{FORMAT.format(new Date(valeur))}</strong>
            {heure ? ` à ${heure.replace(':', 'h')} (notification à cette heure)` : ''}
          </>
        ) : (
          'Aucune relance planifiée.'
        )}
      </p>
    </div>
  )
}
