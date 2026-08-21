import React, { useRef, useEffect, useCallback, useState } from 'react';
import { usePyodide } from '../../hooks/usePyodide';
import { usePersistentState } from '../../hooks/usePersistentState';
import CodeEditor from '../CodeEditor';

export default function PythonInterpreterModal({ open, onClose }) {
  const outputRef = useRef(null);
  const [output, setOutput] = usePersistentState('pyodideModalOutput', '');
  const [editorValue, setEditorValue] = usePersistentState('pyodideModalEditorValue', '# Введите ваш код на Python здесь\nprint("Привет, мир!")\n');
  const [isInitialized, setIsInitialized] = useState(false);
  const [initError, setInitError] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isTerminalCollapsed, setIsTerminalCollapsed] = useState(false);
  const [showLintEnabled, setShowLintEnabled] = useState(true);
  const [showHelp, setShowHelp] = useState(false);

  const { pyodide, ready, error, init } = usePyodide(null);

  // Auto-scroll output terminal to the bottom when output changes
  useEffect(() => {
    if (outputRef.current) {
      requestAnimationFrame(() => {
        if (outputRef.current) {
          outputRef.current.scrollTop = outputRef.current.scrollHeight;
        }
      });
    }
  }, [output]);

  // Initialize Pyodide when modal opens and not yet initialized
  useEffect(() => {
    if (open && !isInitialized && !initError) {
      init()
        .then(() => setIsInitialized(true))
        .catch(err => {
          console.error('Failed to init Pyodide:', err);
          setInitError(err);
        });
    }
  }, [open, isInitialized, initError, init]);

  // Expose fetch_file, save_server_file, and read_task_file
  useEffect(() => {
    if (!pyodide) return;
    
    pyodide.globals.set(
      'fetch_file',
      async (urlIn) => {
        let url = urlIn;
        try {
          if (urlIn && typeof urlIn.toJs === 'function') {
            url = urlIn.toJs();
          } else if (urlIn && typeof urlIn === 'object' && typeof urlIn.toString === 'function') {
            url = urlIn.toString();
          }
        } catch (e) {
          url = String(urlIn);
        }

        const resp = await fetch(url, { credentials: 'include' });
        if (!resp.ok) {
          throw new Error(`Не удалось загрузить "${url}": ${resp.status}`);
        }
        const buffer = await resp.arrayBuffer();
        return pyodide.toPy(new Uint8Array(buffer));
      }
    );

    pyodide.globals.set(
      'save_server_file',
      async (urlIn, filenameIn) => {
        let url = urlIn;
        try {
          if (urlIn && typeof urlIn.toJs === 'function') url = urlIn.toJs();
          else if (urlIn && typeof urlIn === 'object' && typeof urlIn.toString === 'function') url = urlIn.toString();
        } catch (e) { url = String(urlIn); }

        let filename = filenameIn;
        try {
          if (filenameIn && typeof filenameIn.toJs === 'function') filename = filenameIn.toJs();
          else if (filenameIn && typeof filenameIn === 'object' && typeof filenameIn.toString === 'function') filename = filenameIn.toString();
        } catch (e) { filename = filenameIn ? String(filenameIn) : null; }

        if (!filename) {
          filename = url.split('/').pop() || 'file.dat';
        }

        const resp = await fetch(url, { credentials: 'include' });
        if (!resp.ok) {
          throw new Error(`Не удалось загрузить "${url}": ${resp.status}`);
        }
        const buffer = await resp.arrayBuffer();
        const data = new Uint8Array(buffer);
        pyodide.FS.writeFile(filename, data);
        return filename;
      }
    );

    pyodide.globals.set(
      'read_task_file',
      async (filename) => {
        let name = filename;
        try {
          if (filename && typeof filename.toJs === 'function') {
            name = filename.toJs();
          } else if (filename && typeof filename === 'object' && typeof filename.toString === 'function') {
            name = filename.toString();
          }
        } catch (e) {
          name = String(filename);
        }
        throw new Error(
          `Доступ к файлам задачи не настроен. Используйте fetch_file('${name}') или save_server_file('${name}') для загрузки.`
        );
      }
    );
  }, [pyodide]);

  const runCode = useCallback(async () => {
    if (!pyodide || !ready) {
      if (!isInitialized) {
        setOutput('Pyodide не инициализирован. Пожалуйста, подождите...\n');
        return;
      } else {
        setOutput('Pyodide не готов. Пожалуйста, подождите...\n');
        return;
      }
    }
    setIsRunning(true);
    setOutput((o) => o + (o ? '\n\n' : '') + '>>> Запуск выполнения...\n');
    
    try {
      const stdoutLines = [];
      const stderrLines = [];

      pyodide.setStdout({
        batched: (text) => {
          stdoutLines.push(text + '\n');
        }
      });
      pyodide.setStderr({
        batched: (text) => {
          stderrLines.push(text + '\n');
        }
      });

      let timeoutId;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          try {
            if (typeof pyodide.interruptExecution === 'function') {
              pyodide.interruptExecution();
            }
          } catch (err) {
            console.error('Interrupt error:', err);
          }
          reject(new Error('Превышено время выполнения (10 секунд). Процесс прерван из-за возможного бесконечного цикла.'));
        }, 10000);
      });

      try {
        await Promise.race([
          pyodide.runPythonAsync(editorValue),
          timeoutPromise
        ]);
      } finally {
        clearTimeout(timeoutId);
      }

      pyodide.setStdout({ batched: () => {} });
      pyodide.setStderr({ batched: () => {} });

      const outputText = stdoutLines.join('') + stderrLines.join('');
      setOutput((o) => o + (outputText ? outputText : '[Выполнено успешно, без вывода]\n'));
    } catch (e) {
      try {
        pyodide.setStdout({ batched: () => {} });
        pyodide.setStderr({ batched: () => {} });
      } catch (_) {}
      setOutput((o) => o + '\n❌ Ошибка:\n' + (e.message || String(e)) + '\n');
    } finally {
      setIsRunning(false);
    }
  }, [pyodide, ready, editorValue, isInitialized]);

  const clearOutput = () => setOutput('');

  if (!open) return null;

  return (
    <>
      <style>{`
        .pyodide-panel {
          position: fixed;
          right: 0;
          top: 0;
          bottom: 0;
          width: 540px;
          max-width: 100vw;
          background: #121214;
          color: #f3f4f6;
          box-shadow: -8px 0 24px rgba(0, 0, 0, 0.5);
          z-index: 9999;
          transform: translateX(100%);
          transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
          display: flex;
          flex-direction: column;
          border-left: 1px solid rgba(255, 255, 255, 0.08);
        }
        .pyodide-panel-open {
          transform: translateX(0);
        }
        .pyodide-panel-content {
          display: flex;
          flex-direction: column;
          height: 100%;
          overflow: hidden;
        }
        .pyodide-output::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .pyodide-output::-webkit-scrollbar-track {
          background: #18181b;
        }
        .pyodide-output::-webkit-scrollbar-thumb {
          background: #3f3f46;
          border-radius: 3px;
        }
        .pyodide-output::-webkit-scrollbar-thumb:hover {
          background: #52525b;
        }
      `}</style>

      {initError ? (
        <div className="pyodide-panel pyodide-panel-open">
          <div className="pyodide-panel-content">
            <div className="flex items-center justify-between px-5 py-4 bg-[#18181b] border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-red-500"></span>
                <span className="text-white font-medium text-sm">Ошибка инициализации Pyodide</span>
              </div>
              <button className="text-zinc-400 hover:text-white transition-colors p-1" onClick={onClose}>✕</button>
            </div>
            <div className="p-6 text-red-400 text-sm">
              {initError instanceof Error ? initError.message : String(initError)}
            </div>
            <div className="p-4 bg-[#18181b] border-t border-zinc-800 mt-auto">
              <button className="w-full px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg text-sm font-medium transition-colors"
                      onClick={onClose}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      ) : !isInitialized ? (
        <div className="pyodide-panel pyodide-panel-open">
          <div className="pyodide-panel-content">
            <div className="flex items-center justify-between px-5 py-4 bg-[#18181b] border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-yellow-500 animate-pulse"></span>
                <span className="text-white font-medium text-sm">Python интерпретатор</span>
              </div>
              <button className="text-zinc-400 hover:text-white transition-colors p-1" onClick={onClose}>✕</button>
            </div>
            <div className="flex flex-col items-center justify-center flex-1 p-8 text-center">
              <div className="w-10 h-10 border-4 border-primary-500/20 border-t-primary-500 rounded-full animate-spin mb-4" />
              <p className="text-sm font-medium text-white">Загрузка Pyodide (Python в WebAssembly)...</p>
              <p className="text-xs text-zinc-400 mt-1">Это займет всего пару секунд при первом открытии</p>
            </div>
          </div>
        </div>
      ) : (
        <div className={`pyodide-panel ${open ? 'pyodide-panel-open' : ''}`}>
          <div className="pyodide-panel-content relative">
            {/* Шапка окна */}
            <div className="flex items-center justify-between px-3 sm:px-5 py-3 bg-[#18181b] border-b border-zinc-800 gap-1.5 flex-wrap sm:flex-nowrap">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-primary-600/20 text-primary-400 flex items-center justify-center font-bold text-xs border border-primary-500/30 flex-shrink-0">
                  PY
                </div>
                <div className="min-w-0">
                  <span className="text-white font-semibold text-xs sm:text-sm block truncate">Python Interpreter</span>
                  <span className="text-[10px] sm:text-[11px] text-emerald-400 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse flex-shrink-0"></span> Готов
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0 ml-auto sm:ml-0">
                <button
                  onClick={() => setShowHelp(true)}
                  className="px-2 sm:px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors border border-zinc-700/50 flex items-center gap-1"
                  title="Файлы"
                >
                  <span>📄</span>
                  <span className="hidden sm:inline">Файлы</span>
                </button>
                <button
                  onClick={runCode}
                  disabled={isRunning}
                  className="flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-md shadow-primary-900/30 transition-all"
                >
                  <span>{isRunning ? '...' : 'Запустить'}</span>
                  {!isRunning && <span className="text-xs">▶</span>}
                </button>
                <button
                  onClick={clearOutput}
                  className="px-2 sm:px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors border border-zinc-700/50"
                  title="Очистить"
                >
                  <span className="sm:hidden">🗑</span>
                  <span className="hidden sm:inline">Очистить</span>
                </button>
                <button
                  onClick={onClose}
                  className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors ml-0.5"
                  title="Закрыть"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Редактор кода */}
            <div className="flex-1 p-3 sm:p-4 bg-[#121214] flex flex-col min-h-0">
              <div className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Редактор кода</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowLintEnabled(!showLintEnabled)}
                    className={`text-[10px] px-2 py-0.5 rounded transition-colors border ${showLintEnabled ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white' : 'bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:text-zinc-300'}`}
                    title="Включить/выключить проверку синтаксиса"
                  >
                    {showLintEnabled ? '⚠️ Ошибки: вкл' : '⚠️ Ошибки: выкл'}
                  </button>
                  <span className="text-[10px] px-1.5 sm:px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded text-zinc-400 font-mono">
                    <span className="hidden xs:inline">python </span>3.11
                  </span>
                </div>
              </div>
              <div className="flex-1 rounded-xl overflow-hidden border border-zinc-800/80 bg-[#18181b] shadow-inner flex flex-col min-h-0">
                <CodeEditor
                  value={editorValue}
                  onChange={setEditorValue}
                  placeholder="# Введите ваш код здесь\n"
                  rows={20}
                  showLint={showLintEnabled}
                  className="w-full h-full font-mono text-white bg-transparent"
                />
              </div>
            </div>

            {/* Вывод (Терминал) */}
            <div className={`${isTerminalCollapsed ? 'h-10' : 'h-48 sm:h-64'} flex-shrink-0 flex flex-col bg-[#09090b] border-t border-zinc-800 transition-all duration-200`}>
              <div className="flex items-center justify-between px-4 py-2 bg-[#18181b]/50 border-b border-zinc-800 text-xs select-none">
                <div className="text-zinc-400 font-mono flex items-center gap-1.5 flex-1">
                  <span className="text-primary-400">❯</span> Вывод терминала
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-zinc-400 font-mono hidden sm:inline">stdout / stderr</span>
                  <button
                    onClick={() => setIsTerminalCollapsed(!isTerminalCollapsed)}
                    className="p-1 text-zinc-400 hover:text-white transition-colors text-xs px-2 rounded hover:bg-zinc-800"
                    title={isTerminalCollapsed ? "Развернуть терминал" : "Свернуть терминал"}
                  >
                    {isTerminalCollapsed ? '▲ Развернуть' : '▼ Свернуть'}
                  </button>
                </div>
              </div>
              {!isTerminalCollapsed && (
                <div className="flex-1 p-3 pb-6 overflow-auto pyodide-output min-h-0" ref={outputRef}>
                  <pre className="font-mono text-xs text-zinc-200 whitespace-pre-wrap break-all leading-relaxed pb-6">
                    {output || '// Результат выполнения кода появится здесь...'}
                  </pre>
                </div>
              )}
            </div>

            {/* Модальное окно справки по файлам */}
            {showHelp && (
              <div className="absolute inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6 animate-fadeIn">
                <div className="bg-[#18181b] border border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
                  <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-[#121214]">
                    <div className="flex items-center gap-2">
                      <span className="text-primary-400">📄</span>
                      <span className="text-white font-semibold text-sm">Использование open() и файлов с сервера</span>
                    </div>
                    <button className="text-zinc-400 hover:text-white transition-colors p-1" onClick={() => setShowHelp(false)}>✕</button>
                  </div>
                  <div className="p-5 overflow-auto space-y-4 text-xs text-zinc-300">
                    <p className="leading-relaxed">
                      Так как сетевые запросы в браузере асинхронны, для использования стандартного <code className="text-primary-400 font-mono">open()</code> сначала скачайте файл в файловую систему Pyodide с помощью функции <code className="text-primary-400 font-mono">save_server_file(url)</code>.
                    </p>
                    
                    <div className="space-y-1">
                      <p className="font-semibold text-white">1. Использование open() с Excel (.xlsx / .xls):</p>
                      <pre className="p-3 bg-[#09090b] rounded-lg border border-zinc-800 font-mono text-[11px] text-zinc-200 overflow-x-auto">
{`import pandas as pd

# Сохраняем файл с сервера в виртуальную файловую систему
filename = await save_server_file("/uploads/documents/example.xlsx")

# Теперь работает стандартный open()!
with open(filename, "rb") as f:
    df = pd.read_excel(f)
print(df.head())`}
                      </pre>
                    </div>

                    <div className="space-y-1">
                      <p className="font-semibold text-white">2. Чтение текстовых файлов через open():</p>
                      <pre className="p-3 bg-[#09090b] rounded-lg border border-zinc-800 font-mono text-[11px] text-zinc-200 overflow-x-auto">
{`filename = await save_server_file("/uploads/documents/notes.txt")

with open(filename, "r", encoding="utf-8") as f:
    print(f.read())`}
                      </pre>
                    </div>

                    <div className="space-y-1">
                      <p className="font-semibold text-white">3. Прямое чтение в bytes через fetch_file():</p>
                      <pre className="p-3 bg-[#09090b] rounded-lg border border-zinc-800 font-mono text-[11px] text-zinc-200 overflow-x-auto">
{`import io
import pandas as pd

content = await fetch_file("/uploads/documents/data.csv")
df = pd.read_csv(io.BytesIO(content))
print(df.describe())`}
                      </pre>
                    </div>
                  </div>
                  <div className="px-5 py-3 border-t border-zinc-800 bg-[#121214] flex justify-end">
                    <button
                      onClick={() => setShowHelp(false)}
                      className="px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg text-xs font-semibold transition-colors"
                    >
                      Понятно
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
