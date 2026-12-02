import type { NavKey } from "../nav";

const paths: Record<NavKey, string> = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  documents: "M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6",
  qa: "M4 4h16v13H9l-5 4z M8 9h8 M8 13h5",
  records: "M8 4h12v16H8 M4 7h4 M4 12h4 M4 17h4 M11 8h6 M11 12h6 M11 16h4",
  debug: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6 M6 10h8 M10 6v8",
  evaluation: "M4 20V4 M4 20h17 M9 16v-5 M14 16V7 M19 16V3",
  integration: "M8 5l-5 7 5 7 M16 5l5 7-5 7 M14 3l-4 18",
  users: "M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M2 21v-3a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v3 M16 4a4 4 0 0 1 0 8 M19 14a5 5 0 0 1 3 4v3",
  settings: "M4 5h16 M4 12h16 M4 19h16 M8 2v6 M16 9v6 M10 16v6",
};

export function NavIcon({ name, className = "" }: { name: NavKey; className?: string }) {
  return <svg className={`nav-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
