import { cn } from "@/lib/utils"

const BRAND_NAME = (import.meta.env.VITE_BRAND_NAME as string) || "Selfinbox"

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="h-7 w-7 flex-shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="6" fill="#ffd400" />
        <path d="M6 9.5h20v13H6z" fill="#fff" stroke="#161616" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="m6.5 10 9.5 7.5 9.5-7.5" fill="none" stroke="#161616" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
      <span className="display text-lg">{BRAND_NAME}</span>
    </span>
  )
}

/** A stamped, postmarked envelope. Sits on a post-yellow field. */
export function EnvelopeArt({ className }: { className?: string }) {
  const ink = "#161616"
  return (
    <svg viewBox="0 0 640 460" className={className} aria-hidden="true">
      <g transform="rotate(-7 320 230)">
        <rect x="52" y="74" width="560" height="350" rx="8" fill="#e0b900" />
        <rect x="36" y="56" width="560" height="350" rx="8" fill="#fff" />
        <path d="M36 398V64l214 168z" fill="#f1f1ee" />
        <path d="M596 398V64L382 232z" fill="#f1f1ee" />
        <path d="M40 402 292 200q24-19 48 0l252 202z" fill="#fafaf8" stroke="#d9d9d4" strokeWidth="2" />
        <rect x="462" y="78" width="110" height="132" fill="#d8452e" stroke="#fff" strokeWidth="12" strokeDasharray="0 15.1" strokeLinecap="round" />
        <rect x="476" y="92" width="82" height="104" fill="#fff" />
        <rect x="482" y="98" width="70" height="92" fill="#d8452e" />
        <path d="M497 128h40v28h-40z" fill="#fff" />
        <path d="m497 128 20 16 20-16" fill="none" stroke="#d8452e" strokeWidth="4" />
        <g fill="none" stroke={ink} strokeWidth="4" opacity="0.85">
          <circle cx="430" cy="146" r="52" />
          <circle cx="430" cy="146" r="35" />
          {[120, 137, 154, 171].map((y) => (
            <path key={y} d={`M${y === 120 || y === 171 ? 476 : 482} ${y}q14-11 28 0t28 0 28 0 28 0`} />
          ))}
        </g>
        <text x="430" y="154" textAnchor="middle" fontSize="23" fontWeight="700" fill={ink} fontFamily="Archivo Variable, sans-serif">SES</text>
      </g>
    </svg>
  )
}
