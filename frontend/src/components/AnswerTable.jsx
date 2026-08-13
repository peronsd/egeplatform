import { useCallback, useRef } from 'react'

/**
 * AnswerTable — таблица для ввода ответов с двумя колонками и N строками.
 * Поддерживает вставку из консоли Python (2 значения на строку).
 *
 * Props:
 *   rows        — количество строк
 *   values      — 2D массив [[col1, col2], ...] (опционально)
 *   onChange    — callback(новый 2D массив)
 *   readOnly    — флаг только для чтения
 *   showCorrect — показать правильные ответы (альтернативный стиль)
 */
export default function AnswerTable({ rows = 1, values, onChange, readOnly = false, showCorrect = false }) {
  const tableRef = useRef(null)

  // Нормализуем values в 2D массив
  const tableData = Array.from({ length: rows }, (_, r) => {
    const row = Array.isArray(values) && Array.isArray(values[r]) ? values[r] : ['', '']
    return [row[0] ?? '', row[1] ?? '']
  })

  const updateCell = useCallback((row, col, val) => {
    if (!onChange || readOnly) return
    const newData = tableData.map((r) => [...r])
    newData[row][col] = val
    onChange(newData)
  }, [rows, values, onChange, readOnly, tableData])

  const handlePaste = useCallback((e) => {
    if (readOnly || !onChange) return

    const pasted = (e.clipboardData || window.clipboardData).getData('text')
    if (!pasted.trim()) return

    // Разбираем вставленный текст
    const lines = pasted.trim().split('\n').map(l => l.trim()).filter(l => l)
    if (lines.length === 0) return

    // Пытаемся распарсить: каждая строка = 1 или 2 значения
    const newData = []
    for (const line of lines) {
      const parts = line.split(/\s+/).filter(p => p)
      if (parts.length === 0) continue
      // Берём первые 2 значения на строку
      newData.push([parts[0] || '', parts[1] || ''])
    }

    if (newData.length > 0) {
      e.preventDefault()
      // Заполняем таблицу, ограничиваясь rows
      const filled = Array.from({ length: rows }, (_, r) => {
        if (r < newData.length) {
          return [newData[r][0] ?? '', newData[r][1] ?? '']
        }
        return ['', '']
      })
      onChange(filled)
    }
  }, [rows, readOnly, onChange])

  if (rows === 0) return null

  return (
    <div className="overflow-x-auto" ref={tableRef}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-dark-border">
            <th className="text-xs text-gray-500 font-medium px-3 py-1.5 text-left w-8">#</th>
            <th className="text-xs text-gray-500 font-medium px-3 py-1.5 text-left">Значение 1</th>
            <th className="text-xs text-gray-500 font-medium px-3 py-1.5 text-left">Значение 2</th>
          </tr>
        </thead>
        <tbody>
          {tableData.map((row, r) => (
            <tr key={r} className="border-b border-dark-border/50">
              <td className="px-3 py-1.5 text-xs text-gray-500 font-mono align-middle">{r + 1}</td>
              {[0, 1].map((c) => (
                <td key={c} className="px-3 py-1.5">
                  {readOnly || showCorrect ? (
                    <span className={`text-sm font-mono ${showCorrect ? 'text-green-400' : 'text-white'}`}>
                      {row[c] || '—'}
                    </span>
                  ) : (
                    <input
                      type="text"
                      value={row[c]}
                      onChange={(e) => updateCell(r, c, e.target.value)}
                      onPaste={c === 0 ? handlePaste : undefined}
                      placeholder={c === 0 ? '...' : ''}
                      className="w-full bg-dark-bg border border-dark-border rounded px-2 py-1 text-white text-sm font-mono placeholder-gray-600 focus:outline-none focus:border-primary-500"
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
