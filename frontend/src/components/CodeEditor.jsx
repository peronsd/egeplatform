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
  const textareaRef = useRef(null)

  const highlight = useCallback((code) => {
    return Prism.highlight(code, Prism.languages.python, 'python')
  }, [])

  const errorLineSet = useMemo(() => {
    const set = new Set()
    lintErrors.forEach(e => set.add(e.line))
    return set
  }, [lintErrors])

  const lineCount = (value || '').split('\n').length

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
    const linesArr = (value || '').split('\n')
    let pos = 0
    for (let i = 0; i < line - 1 && i < linesArr.length; i++) {
      pos += linesArr[i].length + 1
    }
    textarea.focus()
    textarea.setSelectionRange(pos, pos + 1)
    textarea.scrollTop = Math.max(0, (line - 3) * 19.5)
  }

  // Ловим textarea через ref редактора
  const handleEditorRef = (ref) => {
    if (ref) {
      const textarea = ref.querySelector('textarea')
      if (textarea) textareaRef.current = textarea
    }
  }

  return (
    <div className="rounded-lg border border-dark-border overflow-hidden bg-dark-bg">
      <style>{`
        .ce-wrap textarea {
          outline: none !important;
          min-height: ${rows * 1.5}em;
          tab-size: 4;
          caret-color: white;
          padding-left: 12px !important;
          padding-right: 12px !important;
        }
        .ce-wrap pre {
          outline: none !important;
          min-height: ${rows * 1.5}em;
          padding-left: 12px !important;
          padding-right: 12px !important;
        }
        .ce-wrap code {
          font-family: 'Consolas', 'Monaco', 'Courier New', monospace !important;
          font-size: 13px !important;
          line-height: 1.5 !important;
        }
      `}</style>

      <div className="flex" style={{ maxHeight: `${rows * 1.5}em` }}>
        {/* Номера строк */}
        <div className="flex-shrink-0 overflow-hidden bg-dark-surface border-r border-dark-border select-none"
          style={{ width: '32px', paddingTop: '12px' }}>
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}
              className={`flex items-center justify-center text-[13px] font-mono ${
                errorLineSet.has(i + 1) ? 'text-red-400 font-bold' : 'text-gray-600'
              }`}
              style={{ height: '19.5px', lineHeight: '19.5px' }}>
              {i + 1}
            </div>
          ))}
        </div>

        {/* Редактор */}
        <div className="flex-1 ce-wrap" ref={handleEditorRef}>
          <Editor
            value={value}
            onValueChange={onChange}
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
              maxHeight: `${rows * 1.5}em`,
            }}
          />
        </div>
      </div>

      {showLint && <LintPanel errors={lintErrors} onErrorClick={handleErrorClick} />}
    </div>
  )
}
