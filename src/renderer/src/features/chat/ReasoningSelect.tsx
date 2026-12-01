import React from 'react'
import { DropdownSelect } from '../../components/ui/DropdownSelect'
import { REASONING_EFFORT_LABELS, type ReasoningSetting } from '../../constants'

export const ReasoningSelect: React.FC<{
  compact?: boolean; disabled?: boolean; shortLabel?: boolean;
  value: ReasoningSetting; options: ReasoningSetting[]; onChange: (value: ReasoningSetting) => void
}> = ({ value, options, onChange, compact, disabled, shortLabel }) => <DropdownSelect compact={compact} disabled={disabled} value={value} label="思考强度" options={options.map(value => ({ value, label: shortLabel ? REASONING_EFFORT_LABELS[value] : `思考 · ${REASONING_EFFORT_LABELS[value]}` }))} onChange={value => onChange(value as ReasoningSetting)} />
