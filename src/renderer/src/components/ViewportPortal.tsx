import React from 'react'
import { createPortal } from 'react-dom'

interface ViewportPortalProps {
  children: React.ReactNode
}

/**
 * Mount viewport-level overlays directly under document.body so component-local
 * stacking contexts (for example the sidebar and editor panes) cannot cover them.
 */
const ViewportPortal: React.FC<ViewportPortalProps> = ({ children }) => {
  if (typeof document === 'undefined') return null
  return createPortal(children, document.body)
}

export default ViewportPortal
