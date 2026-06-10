'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  { href: '/', label: 'Dashboard' },
  { href: '/research', label: 'Research' },
  { href: '/portfolio', label: 'Portfolio' },
]

export function SiteNav() {
  const pathname = usePathname()

  return (
    <nav className="flex items-center gap-1 font-mono text-xs uppercase tracking-[0.2em]">
      {LINKS.map(link => {
        const active = pathname === link.href
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`rounded-sm px-3 py-1.5 transition-colors ${
              active
                ? 'bg-accent-soft text-accent'
                : 'text-text-muted hover:text-text'
            }`}
          >
            {active ? `[ ${link.label} ]` : link.label}
          </Link>
        )
      })}
    </nav>
  )
}
