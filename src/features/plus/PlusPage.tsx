import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { MODULES } from '@/app/navigation'
import { PageHeader } from '@/components/ui/PageHeader'

const TEINTES = [
  'bg-[#ffede9] text-[#c2321f]',
  'bg-[#e3f5f2] text-[#12786d]',
  'bg-[#e5edfd] text-[#2f6fde]',
  'bg-[#fff3df] text-[#b26a00]',
  'bg-[#e1f1f4] text-[#0f4c5c]',
  'bg-[#f0f2f5] text-[#344054]',
]

export default function PlusPage() {
  return (
    <>
      <PageHeader titre="Outils" />
      <ul className="overflow-hidden rounded-3xl bg-surface py-1 shadow-carte dark:shadow-none dark:ring-1 dark:ring-bord">
        {MODULES.map(({ chemin, libelle, description, icone: Icone }, i) => (
          <li key={chemin} className="relative after:absolute after:bottom-0 after:left-[72px] after:right-4 after:h-px after:bg-bord/70 last:after:hidden">
            <Link to={chemin} className="flex items-center gap-3 px-4 py-3.5 transition-colors active:bg-surface-2">
              <span className={`grid size-11 place-items-center rounded-2xl ${TEINTES[i % TEINTES.length]}`}>
                <Icone className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{libelle}</span>
                <span className="block truncate text-[13px] text-doux">{description}</span>
              </span>
              <ChevronRight className="size-5 text-doux" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
