import { useEffect } from 'react'
import { useResizable } from '../hooks/useResizable'

// onWidthChange reports the panel's width as it's resized, for layouts that make room for it.
export default function SidePanel({ title, onClose, defaultWidth = 300, isOpen, headerActions, className = '', onWidthChange, children }) {
  const { width, onMouseDown } = useResizable(defaultWidth)
  useEffect(() => { onWidthChange?.(width) }, [width]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`side-panel${isOpen ? ' open' : ''}${className ? ` ${className}` : ''}`} style={{ width }}>
      <div className="side-panel-resize-handle" onMouseDown={onMouseDown} />
      <div className="side-panel-header">
        <span className="side-panel-title">{title}</span>
        <div className="side-panel-header-actions">
          {headerActions}
          <button className="btn-ghost btn-icon-sm" onClick={onClose} title="Close" aria-label={`Close ${title}`}>
            <span className="app-icon icon-close" />
          </button>
        </div>
      </div>
      <div className="side-panel-body">
        {children}
      </div>
    </div>
  )
}
