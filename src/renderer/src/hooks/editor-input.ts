const inputs = new Set<() => Promise<void>>()

/** Settle native input before any operation locks, replaces or releases documents. */
export function registerEditorInput(settle: () => Promise<void>) {
  inputs.add(settle)
  return () => { inputs.delete(settle) }
}

export async function settleEditorInputs() {
  for (const settle of [...inputs]) await settle()
}
