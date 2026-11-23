/**
 * Duration input used by every relative-time field: `[number input][unit select]`.
 *
 * The canonical stored value is always integer milliseconds; the unit is a pure
 * view concern, so switching the unit converts only the displayed number and
 * never changes the stored value.
 *
 * @module dsh-trigger/client/tasks/DurationInput
 */

import { useEffect, useRef, useState } from 'react'

import { Input, Select } from '../shared/ui.jsx'
import { DELAY_UNITS, delayPartsFromMs } from './config-dialog-model.js'

/** Stable locale label for the unit select (used as its accessible name). */
const UNIT_ARIA_LABEL = 'config.delayUnit'

/**
 * @param {{
 *   id?: string,
 *   value?: string | number | null | undefined,
 *   onChange?: (value: string) => void,
 *   min?: number,
 *   disabled?: boolean,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 * }} props
 */
export function DurationInput({
  id = undefined,
  value = '',
  onChange = undefined,
  min = 0,
  disabled = false,
  t,
}) {
  // Start with the largest exact unit for the incoming value (60000 → "60 s"
  // instead of "60000 ms"); switching the unit afterwards is explicit user
  // intent and is no longer overridden.
  const [unit, setUnit] = useState(() => delayPartsFromMs(value).unit)
  const unitTouchedRef = useRef(false)
  const previousValueRef = useRef(value)
  useEffect(() => {
    const previous = previousValueRef.current
    previousValueRef.current = value
    if (unitTouchedRef.current) return
    const wasEmpty = previous === '' || previous === null || previous === undefined
    const nowFilled = value !== '' && value !== null && value !== undefined
    // The async detail load fills the value after mount; pick the unit then.
    if (wasEmpty && nowFilled) setUnit(delayPartsFromMs(value).unit)
  }, [value])
  const factor = DELAY_UNITS.find((candidate) => candidate.value === unit)?.ms ?? 1
  const ms = value === '' || value === null || value === undefined ? null : Number(value)
  const display = ms === null || !Number.isFinite(ms) ? '' : String(ms / factor)
  const unitOptions = DELAY_UNITS.map((candidate) => ({
    value: candidate.value,
    label: t(candidate.labelKey),
  }))

  function changeValue(event) {
    const raw = event.target.value
    if (raw === '') {
      onChange?.('')
      return
    }
    const amount = Number(raw)
    if (!Number.isFinite(amount) || amount < 0) {
      onChange?.('')
      return
    }
    onChange?.(String(Math.round(amount * factor)))
  }

  return (
    <div className="dsh-trigger-duration">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        className="dsh-trigger-duration-value"
        min={min / factor}
        step="any"
        value={display}
        disabled={disabled}
        onChange={changeValue}
      />
      <Select
        className="dsh-trigger-duration-unit"
        aria-label={t(UNIT_ARIA_LABEL)}
        value={unit}
        options={unitOptions}
        disabled={disabled}
        onChange={(event) => {
          unitTouchedRef.current = true
          setUnit(event.target.value)
        }}
      />
    </div>
  )
}
