// Stroke icons for the note editor's toolbar, drawn on a 24×24 grid.
const PATHS = {
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></>,
  redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 000 11H13" /></>,
  bold: <path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z" strokeWidth="2.2" />,
  italic: <path d="M14 5h-4M14 19h-4M14 5l-4 14" strokeWidth="2" />,
  underline: <path d="M7 4v7a5 5 0 0010 0V4M5 20h14" />,
  strike: <><path d="M5 12h14" /><path d="M16.5 7.5C16 5.8 14.3 5 12 5c-2.8 0-4.5 1.3-4.5 3.2 0 1.2.6 2 1.7 2.6M8 16.5c.6 1.7 2.2 2.5 4.3 2.5 2.9 0 4.7-1.3 4.7-3.3 0-.6-.1-1.1-.4-1.6" /></>,
  code: <path d="M9 8l-4 4 4 4M15 8l4 4-4 4" />,
  highlight: <><path d="M14.5 4.5l5 5L11 18H6v-5z" /><path d="M4 21h16" strokeWidth="2.5" className="icon-swatch" /></>,
  textColor: <><path d="M7 16l5-12 5 12M8.7 12h6.6" /><path d="M4 21h16" strokeWidth="2.5" className="icon-swatch" /></>,
  link: <><path d="M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1-1" /></>,
  noteLink: <><circle cx="6" cy="7" r="2.5" /><circle cx="18" cy="7" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="M8.3 8.2l2.6 7.4M15.7 8.2l-2.6 7.4M8.5 7h7" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 15.5l-5-5-9 9" /></>,
  alignLeft: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  alignCenter: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  alignRight: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  alignJustify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  bulletList: <><path d="M10 6h10M10 12h10M10 18h10" /><circle cx="5" cy="6" r="1.2" fill="currentColor" /><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="5" cy="18" r="1.2" fill="currentColor" /></>,
  orderedList: <><path d="M10 6h10M10 12h10M10 18h10" /><path d="M4 4.5h1.5V9M4 9h3M4 14.2c.3-.6 1-.9 1.6-.8.7.1 1.1.6 1 1.2-.1.8-2.6 2.4-2.6 2.4H7.2" strokeWidth="1.4" /></>,
  taskList: <><rect x="3.5" y="4.5" width="5" height="5" rx="1" /><path d="M4.8 7l1 1 1.6-1.8" /><rect x="3.5" y="14.5" width="5" height="5" rx="1" /><path d="M12 7h8M12 17h8" /></>,
  indent: <path d="M4 5h16M11 10h9M11 14h9M4 19h16M4 9.5l3 2.5-3 2.5" />,
  outdent: <path d="M4 5h16M11 10h9M11 14h9M4 19h16M7 9.5L4 12l3 2.5" />,
  quote: <path d="M9.5 7.5C6.8 8.3 5.5 10 5.5 13v3.5h4v-4h-2.3M18.5 7.5c-2.7.8-4 2.5-4 5.5v3.5h4v-4h-2.3" />,
  codeBlock: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M10 10l-2 2 2 2M14 10l2 2-2 2" /></>,
  divider: <><path d="M4 12h16" /><path d="M8 7h8M8 17h8" strokeOpacity="0.4" /></>,
  clear: <><path d="M6 5h12M12 5l-3 14" /><path d="M15 14l5 5M20 14l-5 5" /></>,
  chevronDown: <path d="M7 10l5 5 5-5" />,
  minus: <path d="M6 12h12" />,
  plus: <path d="M12 6v12M6 12h12" />,
  more: <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="3" />,
  pin: <path d="M14.5 3.5l6 6-3 1.5-3 3 .5 4.5-1.5 1.5-4-4-5 5M10 10l-4-4 1.5-1.5 4.5.5 3-3z" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.5v.01" /></>,
  folder: <path d="M3.5 7.5a2 2 0 012-2h3.8l2 2h7.2a2 2 0 012 2v7a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  cloud: <><path d="M7 18.5a4.5 4.5 0 01-.6-9A6 6 0 0118 9.5a4.5 4.5 0 01-.5 9z" /><path d="M9.5 13.5l2 2 3.5-3.5" /></>,
  cloudOff: <><path d="M7 18.5a4.5 4.5 0 01-.6-9A6 6 0 0118 9.5a4.5 4.5 0 01-.5 9z" /><path d="M12 10.5v3M12 16v.01" /></>,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />,
  page: <><rect x="5.5" y="3.5" width="13" height="17" rx="1.5" /><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z" />,
  widthWide: <path d="M3.5 12h17M6.5 9l-3 3 3 3M17.5 9l3 3-3 3" />,
  widthNarrow: <path d="M8 12H3.5M16 12h4.5M10.5 9l-3 3 3 3M13.5 9l3 3-3 3" />,
}

export default function EditorIcon({ name, size = 18, className }) {
  const content = PATHS[name]
  if (!content) return null
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {content}
    </svg>
  )
}
