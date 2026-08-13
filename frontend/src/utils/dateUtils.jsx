import { useState, useEffect, useRef, useCallback } from 'react'

/**
 * Парсинг дат от бэкенда.
 * Бэкенд отдаёт наивные даты (без таймзоны) в московском времени,
 * например "2026-08-08T23:20". Трактуем их как МСК (UTC+3),
 * строки с таймзоной (Z / ±HH:MM) парсим как есть.
 */
export function parseApiDate(dateStr) {
  if (!dateStr) return null
  const s = String(dateStr).trim()
  // Уже содержит таймзону
  if (/[zZ]$/.test(s) || /[+-]\d{2}:?\d{2}$/.test(s)) return new Date(s)
  // Наивная строка — считаем московским временем
  const normalized = s.includes('T') ? s : s + 'T00:00'
  return new Date(normalized + '+03:00')
}

/**
 * DateTimeInput — поле ввода даты DD.MM.YYYY HH:MM
 *
 * Логика:
 * 1. Пользователь вводит только цифры
 * 2. Разделители . . : пробел вставляются автоматически
 * 3. Backspace стирает последнюю цифру, игнорируя разделители
 * 4. onChange вызывается ТОЛЬКО при полном валидном вводе (8 или 12 цифр)
 */
export function DateTimeInput({ value, onChange, className = '' }) {
  const [digits, setDigits] = useState('')
  const typingRef = useRef(false)

  function isoToDigits(iso) {
    if (!iso) return ''
    // Форматы из бекенда: 2026-08-10T20:59:00+00:00, 2026-08-10T20:59:00Z, 2026-08-10T20:59:00, 2026-08-10T20:59, 2026-08-10
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:[Zz]|[+-]\d{2}:?\d{2})?$/)
    if (m) return `${m[3]}${m[2]}${m[1]}${m[4]}${m[5]}`
    const m3 = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (m3) return `${m3[3]}${m3[2]}${m3[1]}`
    const m2 = iso.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})$/)
    if (m2) return `${m2[1]}${m2[2]}${m2[3]}${m2[4]}${m2[5]}`
    return ''
  }

  function formatDigits(raw) {
    let formatted = ''
    for (let i = 0; i < raw.length; i++) {
      formatted += raw[i]
      if (i === 1) formatted += '.'
      if (i === 3) formatted += '.'
      if (i === 7) formatted += ' '
      if (i === 9) formatted += ':'
    }
    return formatted
  }

  // Синхронизация с пропсами только когда пользователь НЕ печатает
  useEffect(() => {
    if (!typingRef.current) {
      setDigits(isoToDigits(value))
    }
  }, [value])

  function emitChange(raw) {
    if (raw.length === 8) {
      const d = raw.slice(0, 2)
      const m = raw.slice(2, 4)
      const y = raw.slice(4, 8)
      const month = parseInt(m)
      const day = parseInt(d)
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        onChange(`${y}-${m}-${d}`)
        return
      }
      // Невалидная дата — не вызываем onChange, оставляем как есть
      return
    }

    if (raw.length === 12) {
      const d = raw.slice(0, 2)
      const m = raw.slice(2, 4)
      const y = raw.slice(4, 8)
      const hh = raw.slice(8, 10)
      const mm = raw.slice(10, 12)
      const month = parseInt(m)
      const day = parseInt(d)
      const hour = parseInt(hh)
      const min = parseInt(mm)
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && min <= 59) {
        onChange(`${y}-${m}-${d}T${hh}:${mm}`)
        return
      }
      // Невалидная — не вызываем onChange
      return
    }

    // Промежуточное состояние — НЕ вызываем onChange чтобы не сбрасывать родителя
  }

  function handleKeyDown(e) {
    if (e.key === 'Backspace') {
      e.preventDefault()
      typingRef.current = true
      const next = digits.slice(0, -1)
      setDigits(next)
      if (next.length === 0) {
        onChange(null)
      } else {
        emitChange(next)
      }
      setTimeout(() => { typingRef.current = false }, 0)
    }
  }

  function handleInput(e) {
    const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 12)
    typingRef.current = true
    setDigits(raw)
    emitChange(raw)
    setTimeout(() => { typingRef.current = false }, 0)
  }

  return (
    <div className="relative">
      <input
        type="text"
        value={formatDigits(digits)}
        onChange={handleInput}
        onKeyDown={handleKeyDown}
        className={`${className} pr-12`}
        placeholder="ДД.ММ.ГГГГ ЧЧ:мм"
        maxLength={16}
        inputMode="numeric"
        autoComplete="off"
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">МСК</span>
    </div>
  )
}
