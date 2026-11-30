import { useEffect, useRef, useState } from 'react'
import { useEditorState } from '@tiptap/react'
import { ACCEPTED_IMAGE_TYPES } from '../utils/imageUpload'
import EditorIcon from './editorIcons'

// Word-processor style toolbar for the note editor: undo/redo, paragraph style, font,
// size, inline formatting, colour, links, images, alignment, lists and blocks.

export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

// Body text size and the sizes headings render at (see .doc-page h1–h3 in NoteEditor.css).
export const BASE_FONT_SIZE = 16
const HEADING_SIZES = { 1: 28, 2: 22, 3: 18 }
const FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 40]

const BLOCK_STYLES = [
  { id: 'paragraph', label: 'Normal text' },
  { id: 'h1', label: 'Heading 1', level: 1 },
  { id: 'h2', label: 'Heading 2', level: 2 },
  { id: 'h3', label: 'Heading 3', level: 3 },
]

const FONTS = [
  { id: 'sans', label: 'Sans', value: null, css: 'var(--font-body)' },
  { id: 'serif', label: 'Serif', value: 'Georgia, "Times New Roman", serif', css: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', label: 'Mono', value: '"JetBrains Mono", monospace', css: '"JetBrains Mono", monospace' },
]

// Colours are stored as CSS variables so they adapt to the dark and light page styles.
export const TEXT_COLORS = [
  { name: 'Gray', value: 'var(--note-gray)' },
  { name: 'Red', value: 'var(--note-red)' },
  { name: 'Orange', value: 'var(--note-orange)' },
  { name: 'Yellow', value: 'var(--note-yellow)' },
  { name: 'Green', value: 'var(--note-green)' },
  { name: 'Blue', value: 'var(--note-blue)' },
  { name: 'Purple', value: 'var(--note-purple)' },
  { name: 'Pink', value: 'var(--note-pink)' },
]

export const HIGHLIGHT_COLORS = [
  { name: 'Yellow', value: 'var(--note-hl-yellow)' },
  { name: 'Green', value: 'var(--note-hl-green)' },
  { name: 'Blue', value: 'var(--note-hl-blue)' },
  { name: 'Purple', value: 'var(--note-hl-purple)' },
  { name: 'Pink', value: 'var(--note-hl-pink)' },
  { name: 'Orange', value: 'var(--note-hl-orange)' },
  { name: 'Red', value: 'var(--note-hl-red)' },
  { name: 'Gray', value: 'var(--note-hl-gray)' },
]

const ALIGNMENTS = [
  { id: 'left', label: 'Left', icon: 'alignLeft', keys: `${MOD}+Shift+L` },
  { id: 'center', label: 'Center', icon: 'alignCenter', keys: `${MOD}+Shift+E` },
  { id: 'right', label: 'Right', icon: 'alignRight', keys: `${MOD}+Shift+R` },
  { id: 'justify', label: 'Justify', icon: 'alignJustify', keys: `${MOD}+Shift+J` },
]

// Accepts "example.com" as https; refuses anything that isn't http(s) or mailto.
export function normalizeUrl(raw) {
  const value = raw.trim()
  if (!value) return ''
  if (/^(https?:\/\/|mailto:)/i.test(value)) return value
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null
  return `https://${value}`
}

export function applyLink(editor, rawUrl) {
  const href = normalizeUrl(rawUrl)
  if (href === null) return false
  if (!href) {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    return true
  }
  const { empty } = editor.state.selection
  if (empty && !editor.isActive('link')) {
    // Nothing selected: insert the URL itself as linked text.
    editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
  } else {
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
  return true
}

export function LinkForm({ editor, onDone, autoFocus = true }) {
  const current = editor.getAttributes('link').href || ''
  const [value, setValue] = useState(current)
  const [invalid, setInvalid] = useState(false)
  function submit(e) {
    e.preventDefault()
    if (applyLink(editor, value)) onDone()
    else setInvalid(true)
  }
  return (
    <form className="link-form" onSubmit={submit}>
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={e => { setValue(e.target.value); setInvalid(false) }}
        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onDone(); editor.commands.focus() } }}
        placeholder="Paste or type a link"
        aria-label="Link address"
        aria-invalid={invalid}
      />
      <button type="submit" className="link-form-apply">Apply</button>
      {current && (
        <button
          type="button"
          className="link-form-remove"
          onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onDone() }}
          title="Remove link"
        >
          Remove
        </button>
      )}
      {invalid && <span className="link-form-error">Use a web (https://) or email (mailto:) link.</span>}
    </form>
  )
}

export function ToolbarButton({ active, disabled, onClick, title, label, children, className = '' }) {
  return (
    <button
      type="button"
      className={`tb-btn${active ? ' is-active' : ''} ${className}`}
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={label || title}
      aria-pressed={active === undefined ? undefined : !!active}
    >
      {children}
    </button>
  )
}

// A toolbar button that opens a small menu. `open`/`onOpenChange` may be passed to
// control it from outside (the link popover opens from Ctrl+K).
function Dropdown({ trigger, title, className = '', menuClassName = '', disabled, open: openProp, onOpenChange, children }) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = v => { onOpenChange ? onOpenChange(v) : setOpenState(v) }
  const ref = useRef(null)
  const setOpenRef = useRef(setOpen)
  setOpenRef.current = setOpen
  useEffect(() => {
    if (!open) return
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) setOpenRef.current(false) }
    function onKey(e) { if (e.key === 'Escape') setOpenRef.current(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  const close = () => setOpen(false)
  return (
    <div className="tb-dropdown" ref={ref}>
      <button
        type="button"
        className={`tb-btn tb-btn--dropdown${open ? ' is-open' : ''} ${className}`}
        onMouseDown={e => e.preventDefault()}
        onClick={() => setOpen(!open)}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
      >
        {trigger}
        <EditorIcon name="chevronDown" size={14} className="tb-caret" />
      </button>
      {open && (
        <div
          className={`tb-menu ${menuClassName}`}
          role="menu"
          // Keep the editor's selection while clicking menu items; inputs still take focus.
          onMouseDown={e => { if (!['INPUT', 'TEXTAREA'].includes(e.target.tagName)) e.preventDefault() }}
        >
          {children(close)}
        </div>
      )}
    </div>
  )
}

function MenuItem({ active, onClick, children, style, className = '' }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={!!active} className={`tb-menu-item${active ? ' is-active' : ''} ${className}`} onClick={onClick} style={style}>
      {children}
      {active && <EditorIcon name="check" size={15} className="tb-menu-check" />}
    </button>
  )
}

function Swatches({ colors, current, onPick, onReset, resetLabel, kind }) {
  return (
    <div className="tb-swatch-panel">
      <button type="button" className="tb-swatch-reset" onClick={onReset}>
        <span className={`tb-swatch tb-swatch--none tb-swatch--${kind}`} aria-hidden="true" />
        {resetLabel}
      </button>
      <div className="tb-swatch-grid">
        {colors.map(c => (
          <button
            key={c.name}
            type="button"
            className={`tb-swatch tb-swatch--${kind}${current === c.value ? ' is-active' : ''}`}
            style={{ '--swatch': c.value }}
            onClick={() => onPick(c.value)}
            title={c.name}
            aria-label={c.name}
            aria-pressed={current === c.value}
          />
        ))}
      </div>
    </div>
  )
}

function Divider({ className = '' }) {
  return <span className={`tb-divider ${className}`} aria-hidden="true" />
}

export default function NoteEditorToolbar({ editor, onInsertNodeRef, onInsertImages, canInsertImages, linkOpen, onLinkOpenChange }) {
  const imageInputRef = useRef(null)
  const state = useEditorState({
    editor,
    selector: ctx => {
      const ed = ctx.editor
      if (!ed) return null
      const textStyle = ed.getAttributes('textStyle')
      const heading = [1, 2, 3].find(level => ed.isActive('heading', { level })) || 0
      return {
        editable: ed.isEditable,
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        strike: ed.isActive('strike'),
        code: ed.isActive('code'),
        link: ed.isActive('link'),
        nodeRef: ed.isActive('nodeRef'),
        heading,
        bulletList: ed.isActive('bulletList'),
        orderedList: ed.isActive('orderedList'),
        taskList: ed.isActive('taskList'),
        blockquote: ed.isActive('blockquote'),
        codeBlock: ed.isActive('codeBlock'),
        align: ALIGNMENTS.find(a => ed.isActive({ textAlign: a.id }))?.id || 'left',
        color: textStyle.color || null,
        fontFamily: textStyle.fontFamily || null,
        fontSize: textStyle.fontSize || null,
        highlight: ed.isActive('highlight') ? (ed.getAttributes('highlight').color || 'var(--note-hl-yellow)') : null,
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo(),
        canIndent: ed.can().sinkListItem('listItem') || ed.can().sinkListItem('taskItem'),
        canOutdent: ed.can().liftListItem('listItem') || ed.can().liftListItem('taskItem'),
        hasSelection: !ed.state.selection.empty,
      }
    },
  })

  if (!editor || !state) return null

  const run = fn => () => fn(editor.chain().focus()).run()
  const off = !state.editable

  const blockStyle = state.heading ? `h${state.heading}` : 'paragraph'
  const blockLabel = BLOCK_STYLES.find(s => s.id === blockStyle)?.label || 'Normal text'
  const font = FONTS.find(f => f.value === state.fontFamily) || FONTS[0]
  const effectiveSize = state.fontSize ? parseInt(state.fontSize, 10) : (HEADING_SIZES[state.heading] || BASE_FONT_SIZE)
  const defaultSize = HEADING_SIZES[state.heading] || BASE_FONT_SIZE

  function setSize(size) {
    const chain = editor.chain().focus()
    if (size === defaultSize) chain.unsetFontSize().run()
    else chain.setFontSize(`${size}px`).run()
  }
  function stepSize(direction) {
    const next = direction > 0
      ? FONT_SIZES.find(s => s > effectiveSize) ?? FONT_SIZES[FONT_SIZES.length - 1]
      : [...FONT_SIZES].reverse().find(s => s < effectiveSize) ?? FONT_SIZES[0]
    setSize(next)
  }

  function setBlockStyle(style) {
    const chain = editor.chain().focus()
    if (style.level) chain.setHeading({ level: style.level }).run()
    else chain.setParagraph().run()
  }

  const alignment = ALIGNMENTS.find(a => a.id === state.align) || ALIGNMENTS[0]

  function setFont(f) {
    const chain = editor.chain().focus()
    if (f.value) chain.setFontFamily(f.value).run()
    else chain.unsetFontFamily().run()
  }
  const pickImages = () => imageInputRef.current?.click()
  const outdent = () => editor.chain().focus().liftListItem(editor.can().liftListItem('taskItem') ? 'taskItem' : 'listItem').run()
  const indent = () => editor.chain().focus().sinkListItem(editor.can().sinkListItem('taskItem') ? 'taskItem' : 'listItem').run()

  // Tools are grouped into tiers that fold into the ⋯ menu as the bar gets narrower
  // (see the container queries in NoteEditor.css): tier 1 goes first, tier 3 last.
  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Formatting">
      <div className="tb-group tb-tier-4">
        <ToolbarButton title={`Undo (${MOD}+Z)`} disabled={off || !state.canUndo} onClick={run(c => c.undo())}>
          <EditorIcon name="undo" />
        </ToolbarButton>
        <ToolbarButton title={`Redo (${MOD}+Y)`} disabled={off || !state.canRedo} onClick={run(c => c.redo())}>
          <EditorIcon name="redo" />
        </ToolbarButton>
      </div>

      <Divider className="tb-tier-4" />

      <div className="tb-group">
        <Dropdown
          title="Paragraph style"
          className="tb-btn--text tb-style-trigger"
          disabled={off}
          trigger={<span className="tb-trigger-label">{blockLabel}</span>}
        >
          {close => BLOCK_STYLES.map(s => (
            <MenuItem
              key={s.id}
              active={s.id === blockStyle}
              className={`tb-style-item tb-style-item--${s.id}`}
              onClick={() => { setBlockStyle(s); close() }}
            >
              <span>{s.label}</span>
              <kbd className="tb-kbd">{s.level ? `${MOD}+Alt+${s.level}` : `${MOD}+Alt+0`}</kbd>
            </MenuItem>
          ))}
        </Dropdown>

        <div className="tb-tier-2">
          <Dropdown
            title="Font"
            className="tb-btn--text tb-font-trigger"
            disabled={off}
            trigger={<span className="tb-trigger-label" style={{ fontFamily: font.css }}>{font.label}</span>}
          >
            {close => FONTS.map(f => (
              <MenuItem
                key={f.id}
                active={f.id === font.id}
                style={{ fontFamily: f.css }}
                onClick={() => { setFont(f); close() }}
              >
                {f.label}
              </MenuItem>
            ))}
          </Dropdown>
        </div>
      </div>

      <Divider />

      <div className="tb-group tb-size" role="group" aria-label="Font size">
        <ToolbarButton title="Decrease font size" disabled={off || effectiveSize <= FONT_SIZES[0]} onClick={() => stepSize(-1)} className="tb-tier-4">
          <EditorIcon name="minus" size={16} />
        </ToolbarButton>
        <Dropdown
          title={`Font size: ${effectiveSize}`}
          className="tb-size-trigger"
          menuClassName="tb-menu--sizes"
          disabled={off}
          trigger={<span className="tb-size-value">{effectiveSize}</span>}
        >
          {close => FONT_SIZES.map(size => (
            <MenuItem key={size} active={size === effectiveSize} onClick={() => { setSize(size); close() }}>
              {size}
            </MenuItem>
          ))}
        </Dropdown>
        <ToolbarButton title="Increase font size" disabled={off || effectiveSize >= FONT_SIZES[FONT_SIZES.length - 1]} onClick={() => stepSize(1)} className="tb-tier-4">
          <EditorIcon name="plus" size={16} />
        </ToolbarButton>
      </div>

      <Divider />

      <div className="tb-group">
        <ToolbarButton title={`Bold (${MOD}+B)`} active={state.bold} disabled={off} onClick={run(c => c.toggleBold())}>
          <EditorIcon name="bold" />
        </ToolbarButton>
        <ToolbarButton title={`Italic (${MOD}+I)`} active={state.italic} disabled={off} onClick={run(c => c.toggleItalic())}>
          <EditorIcon name="italic" />
        </ToolbarButton>
        <ToolbarButton title={`Underline (${MOD}+U)`} active={state.underline} disabled={off} onClick={run(c => c.toggleUnderline())}>
          <EditorIcon name="underline" />
        </ToolbarButton>
        <ToolbarButton title={`Strikethrough (${MOD}+Shift+S)`} active={state.strike} disabled={off} onClick={run(c => c.toggleStrike())} className="tb-tier-3">
          <EditorIcon name="strike" />
        </ToolbarButton>
        <ToolbarButton title={`Inline code (${MOD}+E)`} active={state.code} disabled={off} onClick={run(c => c.toggleCode())} className="tb-tier-2">
          <EditorIcon name="code" />
        </ToolbarButton>

        <Dropdown
          title="Text color"
          className="tb-color-trigger"
          disabled={off}
          trigger={<span className="tb-color-icon" style={{ '--swatch': state.color || 'currentColor' }}><EditorIcon name="textColor" /></span>}
        >
          {close => (
            <Swatches
              kind="text"
              colors={TEXT_COLORS}
              current={state.color}
              resetLabel="Default color"
              onReset={() => { editor.chain().focus().unsetColor().run(); close() }}
              onPick={value => { editor.chain().focus().setColor(value).run(); close() }}
            />
          )}
        </Dropdown>

        <Dropdown
          title={`Highlight (${MOD}+Shift+H)`}
          className="tb-color-trigger"
          disabled={off}
          trigger={<span className="tb-color-icon" style={{ '--swatch': state.highlight || 'var(--border-strong)' }}><EditorIcon name="highlight" /></span>}
        >
          {close => (
            <Swatches
              kind="highlight"
              colors={HIGHLIGHT_COLORS}
              current={state.highlight}
              resetLabel="No highlight"
              onReset={() => { editor.chain().focus().unsetHighlight().run(); close() }}
              onPick={value => { editor.chain().focus().setHighlight({ color: value }).run(); close() }}
            />
          )}
        </Dropdown>
      </div>

      <Divider />

      <div className="tb-group">
        <Dropdown
          title={`Link (${MOD}+K)`}
          className={`tb-link-trigger${state.link ? ' is-active' : ''}`}
          menuClassName="tb-menu--link"
          disabled={off}
          open={linkOpen}
          onOpenChange={onLinkOpenChange}
          trigger={<EditorIcon name="link" />}
        >
          {close => <LinkForm editor={editor} onDone={close} />}
        </Dropdown>
        <ToolbarButton
          title={state.nodeRef ? 'Remove link to note' : 'Link selected text to another note'}
          active={state.nodeRef}
          disabled={off || (!state.hasSelection && !state.nodeRef)}
          onClick={e => onInsertNodeRef?.(e.currentTarget.getBoundingClientRect())}
          className="tb-tier-3"
        >
          <EditorIcon name="noteLink" />
        </ToolbarButton>
        <ToolbarButton
          title={canInsertImages ? 'Insert image (or paste / drop one)' : 'Create the note before adding images'}
          disabled={!canInsertImages}
          onClick={pickImages}
          className="tb-tier-3"
        >
          <EditorIcon name="image" />
        </ToolbarButton>
        <input
          ref={imageInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          multiple
          hidden
          onChange={e => {
            // Copy first: clearing the value empties the live FileList. Clearing lets the
            // same file be picked again.
            const files = Array.from(e.target.files || [])
            e.target.value = ''
            if (files.length > 0) onInsertImages?.(files)
          }}
        />
      </div>

      <Divider />

      <div className="tb-group">
        <div className="tb-tier-3">
          <Dropdown
            title={`Align: ${alignment.label}`}
            menuClassName="tb-menu--row"
            disabled={off}
            trigger={<EditorIcon name={alignment.icon} />}
          >
            {close => ALIGNMENTS.map(a => (
              <ToolbarButton
                key={a.id}
                title={`${a.label} (${a.keys})`}
                active={a.id === state.align}
                onClick={() => { editor.chain().focus().setTextAlign(a.id).run(); close() }}
              >
                <EditorIcon name={a.icon} />
              </ToolbarButton>
            ))}
          </Dropdown>
        </div>
        <ToolbarButton title={`Checklist (${MOD}+Shift+9)`} active={state.taskList} disabled={off} onClick={run(c => c.toggleTaskList())}>
          <EditorIcon name="taskList" />
        </ToolbarButton>
        <ToolbarButton title={`Bulleted list (${MOD}+Shift+8)`} active={state.bulletList} disabled={off} onClick={run(c => c.toggleBulletList())}>
          <EditorIcon name="bulletList" />
        </ToolbarButton>
        <ToolbarButton title={`Numbered list (${MOD}+Shift+7)`} active={state.orderedList} disabled={off} onClick={run(c => c.toggleOrderedList())}>
          <EditorIcon name="orderedList" />
        </ToolbarButton>
        <ToolbarButton title="Decrease indent (Shift+Tab)" disabled={off || !state.canOutdent} className="tb-tier-2" onClick={outdent}>
          <EditorIcon name="outdent" />
        </ToolbarButton>
        <ToolbarButton title="Increase indent (Tab)" disabled={off || !state.canIndent} className="tb-tier-2" onClick={indent}>
          <EditorIcon name="indent" />
        </ToolbarButton>
      </div>

      <Divider />

      <div className="tb-group tb-tier-1">
        <ToolbarButton title="Quote" active={state.blockquote} disabled={off} onClick={run(c => c.toggleBlockquote())}>
          <EditorIcon name="quote" />
        </ToolbarButton>
        <ToolbarButton title="Code block" active={state.codeBlock} disabled={off} onClick={run(c => c.toggleCodeBlock())}>
          <EditorIcon name="codeBlock" />
        </ToolbarButton>
        <ToolbarButton title="Divider line" disabled={off} onClick={run(c => c.setHorizontalRule())}>
          <EditorIcon name="divider" />
        </ToolbarButton>
        <ToolbarButton title={`Clear formatting (${MOD}+\\)`} disabled={off} onClick={run(c => c.unsetAllMarks().clearNodes())}>
          <EditorIcon name="clear" />
        </ToolbarButton>
      </div>

      {/* Whatever the bar has no room for. Each item shows only while its tier is folded away. */}
      <div className="tb-group tb-overflow">
        <Dropdown title="More formatting" disabled={off} menuClassName="tb-menu--more" trigger={<EditorIcon name="more" />}>
          {close => {
            const act = fn => () => { fn(); close() }
            return (
              <>
                <MenuItem className="tb-more-4" onClick={act(() => editor.chain().focus().undo().run())}>
                  <EditorIcon name="undo" size={16} /> Undo
                </MenuItem>
                <MenuItem className="tb-more-4" onClick={act(() => editor.chain().focus().redo().run())}>
                  <EditorIcon name="redo" size={16} /> Redo
                </MenuItem>
                <div className="tb-menu-sep tb-more-4" />
                <MenuItem className="tb-more-3" active={state.strike} onClick={act(() => editor.chain().focus().toggleStrike().run())}>
                  <EditorIcon name="strike" size={16} /> Strikethrough
                </MenuItem>
                <MenuItem className="tb-more-3" active={state.nodeRef} onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); close(); onInsertNodeRef?.(rect) }}>
                  <EditorIcon name="noteLink" size={16} /> {state.nodeRef ? 'Remove link to note' : 'Link to another note'}
                </MenuItem>
                {canInsertImages && (
                  <MenuItem className="tb-more-3" onClick={act(pickImages)}>
                    <EditorIcon name="image" size={16} /> Insert image
                  </MenuItem>
                )}
                {ALIGNMENTS.map(a => (
                  <MenuItem key={a.id} className="tb-more-3" active={a.id === state.align} onClick={act(() => editor.chain().focus().setTextAlign(a.id).run())}>
                    <EditorIcon name={a.icon} size={16} /> Align {a.label.toLowerCase()}
                  </MenuItem>
                ))}
                <div className="tb-menu-sep tb-more-3" />
                {FONTS.map(f => (
                  <MenuItem key={f.id} className="tb-more-2" active={f.id === font.id} style={{ fontFamily: f.css }} onClick={act(() => setFont(f))}>
                    <span className="tb-menu-font-swatch">Aa</span> {f.label} font
                  </MenuItem>
                ))}
                <MenuItem className="tb-more-2" active={state.code} onClick={act(() => editor.chain().focus().toggleCode().run())}>
                  <EditorIcon name="code" size={16} /> Inline code
                </MenuItem>
                {state.canOutdent && (
                  <MenuItem className="tb-more-2" onClick={act(outdent)}>
                    <EditorIcon name="outdent" size={16} /> Decrease indent
                  </MenuItem>
                )}
                {state.canIndent && (
                  <MenuItem className="tb-more-2" onClick={act(indent)}>
                    <EditorIcon name="indent" size={16} /> Increase indent
                  </MenuItem>
                )}
                <div className="tb-menu-sep tb-more-2" />
                <MenuItem active={state.blockquote} onClick={act(() => editor.chain().focus().toggleBlockquote().run())}>
                  <EditorIcon name="quote" size={16} /> Quote
                </MenuItem>
                <MenuItem active={state.codeBlock} onClick={act(() => editor.chain().focus().toggleCodeBlock().run())}>
                  <EditorIcon name="codeBlock" size={16} /> Code block
                </MenuItem>
                <MenuItem onClick={act(() => editor.chain().focus().setHorizontalRule().run())}>
                  <EditorIcon name="divider" size={16} /> Divider line
                </MenuItem>
                <MenuItem onClick={act(() => editor.chain().focus().unsetAllMarks().clearNodes().run())}>
                  <EditorIcon name="clear" size={16} /> Clear formatting
                </MenuItem>
              </>
            )
          }}
        </Dropdown>
      </div>
    </div>
  )
}
