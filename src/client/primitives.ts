/**
 * Safe adapter over DSH native `@deepseek-ai/dsh-client-ui-primitives`.
 *
 * Inside DSH Web/Desktop (`>=0.2.2`, `0.2.3` & `0.3.x`), loads the host's native React
 * primitives directly so buttons, switches, tags, inputs, modals, and diffs
 * feel 100% native to DSH. In stripped profiles or unit tests where the host
 * primitive module isn't mounted, falls back cleanly to accessible semantic HTML.
 */
import React from 'react'

declare function require(id: string): any

function loadHostPrimitives(): Record<string, any> | null {
  try {
    return require('@deepseek-ai/dsh-client-ui-primitives')
  } catch {
    return null
  }
}

const HOST = loadHostPrimitives()

export const hasHostPrimitives = Boolean(HOST)

export function NativeButton(props: {
  children?: React.ReactNode
  onClick?: (e: any) => void
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  disabled?: boolean
  title?: string
  className?: string
  type?: 'button' | 'submit'
}) {
  const { children, onClick, variant = 'secondary', size = 'sm', disabled, title, className = '', type = 'button' } = props
  if (HOST?.Button) {
    const mapped = variant === 'primary' ? 'primary' : variant === 'ghost' ? 'ghost' : 'secondary'
    return React.createElement(
      HOST.Button,
      { onClick, variant: mapped, disabled, title, className: `dsr-btn dsr-btn-${variant} dsr-btn-${size} ${className}`.trim(), type },
      children,
    )
  }
  return React.createElement(
    'button',
    {
      type,
      onClick,
      disabled,
      title,
      className: `dsr-btn dsr-btn-${variant} dsr-btn-${size} ${className}`.trim(),
    },
    children,
  )
}

export function NativeInput(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  type?: string
  autoFocus?: boolean
  ariaLabel?: string
}) {
  const { value, onChange, placeholder, className = '', type = 'text', autoFocus, ariaLabel } = props
  return React.createElement('input', {
    type,
    value,
    autoFocus,
    placeholder,
    'aria-label': ariaLabel ?? placeholder,
    className: `dsr-input ${className}`.trim(),
    onChange: (e: any) => onChange(e?.target?.value ?? ''),
  })
}

export function NativeSwitch(props: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}) {
  const { checked, onChange, label, disabled } = props
  if (HOST?.Switch) {
    return React.createElement(HOST.Switch, {
      checked,
      onCheckedChange: onChange,
      onChange: (v: any) => onChange(typeof v === 'boolean' ? v : Boolean(v?.target?.checked)),
      disabled,
      'aria-label': label,
    })
  }
  return React.createElement(
    'button',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': checked,
      'aria-label': label,
      disabled,
      className: `dsr-switch ${checked ? 'is-on' : ''}`,
      onClick: () => !disabled && onChange(!checked),
    },
    React.createElement('span', { className: 'dsr-switch-thumb' }),
  )
}

export function NativeTag(props: {
  children?: React.ReactNode
  tone?: 'neutral' | 'brand' | 'success' | 'warn' | 'danger' | 'info'
  title?: string
  className?: string
}) {
  const { children, tone = 'neutral', title, className = '' } = props
  return React.createElement(
    'span',
    { className: `dsr-tag dsr-tag-${tone} ${className}`.trim(), title },
    children,
  )
}

export function copyToClipboard(text: string): Promise<boolean> {
  if (typeof HOST?.writeClipboard === 'function') {
    return Promise.resolve(HOST.writeClipboard(text)).then(() => true).catch(() => false)
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false)
  }
  return Promise.resolve(false)
}
