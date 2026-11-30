import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import EditorIcon from './editorIcons'
import { LinkForm, MOD, ToolbarButton } from './NoteEditorToolbar'

// Small formatting bar that floats above selected text, so the common actions are
// right where the cursor is instead of up in the toolbar.
export default function NoteSelectionMenu({ editor, onInsertNodeRef }) {
  const [mode, setMode] = useState('format') // 'format' | 'link'
  const modeRef = useRef(mode)
  modeRef.current = mode

  // Clicking back into the note abandons a half-typed link.
  useEffect(() => {
    if (!editor) return
    const reset = () => { modeRef.current = 'format'; setMode('format') }
    editor.on('focus', reset)
    return () => { editor.off('focus', reset) }
  }, [editor])

  const state = useEditorState({
    editor,
    selector: ctx => {
      const ed = ctx.editor
      if (!ed) return null
      return {
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        strike: ed.isActive('strike'),
        highlight: ed.isActive('highlight'),
        link: ed.isActive('link'),
        nodeRef: ed.isActive('nodeRef'),
      }
    },
  })

  const shouldShow = useCallback(({ editor: ed, view, state: editorState }) => {
    if (!ed.isEditable) return false
    if (modeRef.current === 'link') return true
    const { selection } = editorState
    if (selection.empty || selection.node) return false // nothing selected, or an image
    if (ed.isActive('codeBlock')) return false
    return view.hasFocus()
  }, [])

  // Stable, so the menu plugin isn't reconfigured on every render.
  const options = useMemo(
    () => ({ placement: 'top', offset: 8, flip: true, shift: { padding: 8 }, onHide: () => setMode('format') }),
    [],
  )

  if (!editor || !state) return null

  const run = fn => () => fn(editor.chain().focus()).run()

  return (
    <BubbleMenu
      editor={editor}
      shouldShow={shouldShow}
      options={options}
      className="selection-menu"
    >
      {mode === 'link' ? (
        <LinkForm editor={editor} onDone={() => setMode('format')} />
      ) : (
        <div className="selection-menu-row" role="toolbar" aria-label="Format selection">
          <ToolbarButton title={`Bold (${MOD}+B)`} active={state.bold} onClick={run(c => c.toggleBold())}>
            <EditorIcon name="bold" size={17} />
          </ToolbarButton>
          <ToolbarButton title={`Italic (${MOD}+I)`} active={state.italic} onClick={run(c => c.toggleItalic())}>
            <EditorIcon name="italic" size={17} />
          </ToolbarButton>
          <ToolbarButton title={`Underline (${MOD}+U)`} active={state.underline} onClick={run(c => c.toggleUnderline())}>
            <EditorIcon name="underline" size={17} />
          </ToolbarButton>
          <ToolbarButton title="Strikethrough" active={state.strike} onClick={run(c => c.toggleStrike())}>
            <EditorIcon name="strike" size={17} />
          </ToolbarButton>
          <span className="tb-divider" aria-hidden="true" />
          <ToolbarButton
            title="Highlight"
            active={state.highlight}
            onClick={run(c => (state.highlight ? c.unsetHighlight() : c.setHighlight({ color: 'var(--note-hl-yellow)' })))}
          >
            <span className="tb-color-icon" style={{ '--swatch': 'var(--note-hl-yellow)' }}><EditorIcon name="highlight" size={17} /></span>
          </ToolbarButton>
          <ToolbarButton title={`Link (${MOD}+K)`} active={state.link} onClick={() => setMode('link')}>
            <EditorIcon name="link" size={17} />
          </ToolbarButton>
          <ToolbarButton
            title={state.nodeRef ? 'Remove link to note' : 'Link to another note'}
            active={state.nodeRef}
            onClick={e => onInsertNodeRef?.(e.currentTarget.getBoundingClientRect())}
          >
            <EditorIcon name="noteLink" size={17} />
          </ToolbarButton>
        </div>
      )}
    </BubbleMenu>
  )
}
