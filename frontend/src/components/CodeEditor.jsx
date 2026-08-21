import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import Editor from 'react-simple-code-editor'
import Prism from 'prismjs'
import 'prismjs/components/prism-python'
import 'prismjs/themes/prism-tomorrow.css'
import { lintApi } from '../api/api'
import { AlertCircle, AlertTriangle } from 'lucide-react'

function LintPanel({ errors, onErrorClick }) {
  if (!errors || errors.length === 0) return null
  const errorCount = errors.filter(e => e.severity === 'error').length
  const warningCount = errors.filter(e => e.severity === 'warning').length

  return (
    <div className="border-t border-dark-border bg-dark-surface">
      <div className="px-3 py-1.5 flex items-center gap-3 text-xs border-b border-dark-border/50">
        {errorCount > 0 && <span className="flex items-center gap-1 text-red-400"><AlertCircle className="w-3 h-3" />{errorCount} ошиб.</span>}
        {warningCount > 0 && <span className="flex items-center gap-1 text-yellow-400"><AlertTriangle className="w-3 h-3" />{warningCount} пред.</span>}
      </div>
      <div className="max-h-28 overflow-y-auto">
        {errors.map((err, i) => (
          <div key={i} onClick={() => onErrorClick(err.line)}
            className="flex items-center gap-2 px-3 py-1 text-xs cursor-pointer hover:bg-dark-bg transition-colors">
            {err.severity === 'error' ? <AlertCircle className="w-3 h-3 text-red-400 flex-shrink-0" /> : <AlertTriangle className="w-3 h-3 text-yellow-400 flex-shrink-0" />}
            <span className="text-gray-500 font-mono w-14 flex-shrink-0">{err.line}:{err.col}</span>
            <span className="text-gray-400 font-mono w-10 flex-shrink-0">{err.code}</span>
            <span className="text-gray-300 flex-1 truncate">{err.message}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function CodeEditor({ value, onChange, placeholder = '', rows = 12, showLint = false }) {
  const [lintErrors, setLintErrors] = useState([])
  const [lineHeights, setLineHeights] = useState([])
  const textareaRef = useRef(null)
  const measureContainerRef = useRef(null)

  const lines = useMemo(() => (value || '').split('\n'), [value])

  const highlight = useCallback((code) => {
    return Prism.highlight(code, Prism.languages.python, 'python')
  }, [])

  const errorLineSet = useMemo(() => {
    const set = new Set()
    lintErrors.forEach(e => set.add(e.line))
    return set
  }, [lintErrors])

  // Измеряем реальную высоту каждой логической строки с учетом переносов
  useEffect(() => {
    if (!measureContainerRef.current) return
    const children = measureContainerRef.current.children
    const heights = []
    for (let i = 0; i < children.length; i++) {
      heights.push(children[i].getBoundingClientRect().height || 19.5)
    }
    setLineHeights(heights)
  }, [value])

  const checkLint = useCallback(async () => {
    if (!value || !showLint) return
    try {
      const response = await lintApi.check(value)
      setLintErrors(response.data.errors || [])
    } catch {
      setLintErrors([])
    }
  }, [value, showLint])

  useEffect(() => {
    if (!showLint || !value) { setLintErrors([]); return }
    const timer = setTimeout(checkLint, 1500)
    return () => clearTimeout(timer)
  }, [value, showLint, checkLint])

  const handleErrorClick = (line) => {
    const textarea = textareaRef.current
    if (!textarea) return
    let pos = 0
    for (let i = 0; i < line - 1 && i < lines.length; i++) {
      pos += lines[i].length + 1
    }
    textarea.focus()
    textarea.setSelectionRange(pos, pos + 1)
  }

  const handleKeyDown = (e) => {
    const textarea = textareaRef.current
    if (!textarea) return
    
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const key = e.key

    const pairs = {
      '(': ')',
      '[': ']',
      '{': '}',
      "'": "'",
      '"': '"',
      '`': '`'
    }

    const closingChars = new Set([')', ']', '}', "'", '"', '`'])
    if (closingChars.has(key) && start === end && value[start] === key) {
      e.preventDefault()
      textarea.setSelectionRange(start + 1, start + 1)
      return
    }

    if (pairs[key]) {
      const closeChar = pairs[key]
      e.preventDefault()

      if (start !== end) {
        const selectedText = value.substring(start, end)
        const newValue = value.substring(0, start) + key + selectedText + closeChar + value.substring(end)
        onChange(newValue)
        setTimeout(() => {
          textarea.setSelectionRange(start + 1, end + 1)
        }, 0)
      } else {
        const newValue = value.substring(0, start) + key + closeChar + value.substring(end)
        onChange(newValue)
        setTimeout(() => {
          textarea.setSelectionRange(start + 1, start + 1)
        }, 0)
      }
      return
    }

    if (e.key === 'Backspace' && start === end && start > 0) {
      const prevChar = value[start - 1]
      const nextChar = value[start]
      const matchingPairs = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"', '`': '`' }
      if (matchingPairs[prevChar] === nextChar) {
        e.preventDefault()
        const newValue = value.substring(0, start - 1) + value.substring(start + 1)
        onChange(newValue)
        setTimeout(() => {
          textarea.setSelectionRange(start - 1, start - 1)
        }, 0)
        return
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault()

      const textBefore = value.substring(0, start)
      const linesBefore = textBefore.split('\n')
      const currentLine = linesBefore[linesBefore.length - 1]

      const match = currentLine.match(/^(\s*)/)
      const currentIndent = match ? match[1] : ''

      const trimmed = currentLine.trim()
      const needsExtraIndent = trimmed.endsWith(':')
      const extraIndent = needsExtraIndent ? '    ' : ''

      let remaining = value.substring(end)
      if (value[start] === '\n') {
        remaining = value.substring(start + 1)
      }

      const newValue = value.substring(0, start) + '\n' + currentIndent + extraIndent + (remaining ? '\n' + remaining : '')
      const newPos = start + 1 + currentIndent.length + extraIndent.length

      onChange(newValue)

      setTimeout(() => {
        textarea.setSelectionRange(newPos, newPos)
      }, 0)
      return
    }
  }

  const handleScrollableClick = (e) => {
    const textarea = textareaRef.current
    if (!textarea) return
    const rect = textarea.getBoundingClientRect()
    if (e.clientY > rect.bottom) {
      textarea.focus()
      const len = (value || '').length
      textarea.setSelectionRange(len, len)
    }
  }

  const handleEditorRef = (ref) => {
    if (ref) {
      const textarea = ref.querySelector('textarea')
      if (textarea) textareaRef.current = textarea
    }
  }

  return (
    <div className="rounded-lg border border-dark-border overflow-hidden bg-dark-bg flex flex-col h-full relative">
      <style>{`
        .ce-wrap textarea {
          outline: none !important;
          min-height: 100%;
          tab-size: 4;
          caret-color: white;
          padding-left: 12px !important;
          padding-right: 12px !important;
          white-space: pre-wrap !important;
          word-break: break-all !important;
        }
        .ce-wrap pre {
          outline: none !important;
          min-height: 100%;
          padding-left: 12px !important;
          padding-right: 12px !important;
          white-space: pre-wrap !important;
          word-break: break-all !important;
        }
        .ce-wrap code {
          font-family: 'Consolas', 'Monaco', 'Courier New', monospace !important;
          font-size: 13px !important;
          line-height: 1.5 !important;
        }
      `}</style>

      {/* Скрытый контейнер для точного измерения высоты строк с учетом переносов */}
      <div
        ref={measureContainerRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          visibility: 'hidden',
          height: 0,
          overflow: 'hidden',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
          fontFamily: '"Consolas", "Monaco", "Courier New", monospace',
          fontSize: '13px',
          lineHeight: '1.5',
          paddingLeft: '12px',
          paddingRight: '12px',
          width: 'calc(100% - 32px)',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      >
        {lines.map((line, i) => (
          <div key={i}>{line === '' ? ' ' : line}</div>
        ))}
      </div>

      {/* Единый скроллируемый контейнер */}
      <div className="flex-1 overflow-y-auto cursor-text" style={{ maxHeight: '100%' }} onClick={handleScrollableClick}>
        <div className="flex min-h-full pointer-events-auto">
          {/* Номера строк */}
          <div className="flex-shrink-0 bg-dark-surface border-r border-dark-border select-none"
            style={{ width: '32px', paddingTop: '12px', minHeight: '100%' }}
            onClick={(e) => {
              const textarea = textareaRef.current
              if (!textarea) return
              textarea.focus()
              const len = (value || '').length
              textarea.setSelectionRange(len, len)
            }}>
            {lines.map((_, i) => (
              <div key={i}
                className={`flex items-start justify-center text-[13px] font-mono ${
                  errorLineSet.has(i + 1) ? 'text-red-400 font-bold' : 'text-gray-600'
                }`}
                style={{ height: `${lineHeights[i] || 19.5}px`, lineHeight: '19.5px' }}>
                {i + 1}
              </div>
            ))}
          </div>

          {/* Редактор */}
          <div className="flex-1 ce-wrap" ref={handleEditorRef}>
            <Editor
              value={value}
              onValueChange={onChange}
              onKeyDown={handleKeyDown}
              highlight={highlight}
              padding={12}
              placeholder={placeholder}
              className="bg-dark-bg text-gray-200"
              textareaClassName="bg-transparent text-gray-200"
              preClassName="bg-transparent"
              style={{
                fontFamily: '"Consolas", "Monaco", "Courier New", monospace',
                fontSize: 13,
                lineHeight: '1.5',
              }}
            />
          </div>
        </div>
      </div>

      {showLint && <LintPanel errors={lintErrors} onErrorClick={handleErrorClick} />}
    </div>
  )
}
