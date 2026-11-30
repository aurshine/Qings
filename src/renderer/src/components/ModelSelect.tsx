import React from 'react'
import { DropdownSelect, type SelectOption } from './ui/DropdownSelect'

interface ModelSelectOption extends Omit<SelectOption, 'group'> { provider: string }

export const ModelSelect: React.FC<{
  value: string; options: ModelSelectOption[]; onChange: (value: string) => void
  disabled?: boolean; compact?: boolean; placeholder?: string; title?: string; add?: boolean
}> = ({ options, title, ...props }) => <DropdownSelect {...props} label={title} options={options.map(option => ({ ...option, group: option.provider }))} />
