import { useId } from 'react'

/** A theme-coloured, decorative ink wash. */
export function Landscape() {
  const id = useId()
  return <svg className="aw-landscape" viewBox="0 0 560 226" aria-hidden="true" fill="currentColor">
    <defs>
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor="currentColor" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
    </defs>
    <circle cx="350" cy="83" r="46" opacity=".15" />
    <g fill={'url(#' + id + ')'}>
      <path opacity=".28" d="M0 130Q20 120 37 120L76 102L91 104L138 71L151 70L169 55L187 64L229 100L253 104L284 113L334 95L358 99L426 63L457 80L477 78L531 116L560 123V159H0Z" />
      <path opacity=".5" d="M0 89L28 96L51 85L79 91L101 105L124 103L168 124L191 120L228 131L256 132L300 154H0ZM310 146L356 130L383 129L424 109L435 110L470 89L484 91L510 72L541 79L560 68V158H310Z" />
      <path opacity=".8" d="M0 112L38 109L73 125L91 124L123 138L171 149L210 155H0ZM335 161L372 154L399 143L414 145L482 121L512 125L560 105V164H335Z" />
    </g>
    <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path opacity=".74" d="M218 60q8-1 12 5q3-7 11-8m9-12q6-1 9 3q2-5 7-6m1 25q4 0 6 3q2-4 7-5" />
      <path opacity=".3" d="M38 156h123m-59 7h80m-62 13h37m214-10h120m-61 7h23m-164 18h41m-100-11h54m-28 7h16m4 13h21" />
    </g>
    <path opacity=".82" d="M261 171q17 2 38-1l-6 5h-26zm18-35v33h-15q11-12 15-33zm2 8q1 12 11 23h-11z" />
  </svg>
}
