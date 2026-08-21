import { useState, useCallback, useRef } from 'react';

/**
 * Хук для ленивой инициализации Pyodide через динамическую загрузку скрипта.
 * @param {string} baseFileUrl - Базовый URL для доступа к файлам (например "/api/file/123/").
 *        Если пустая строка или null, файлы не будут смонтированы (будет доступна только функция fetch_file).
 * @returns {{pyodide:object|null, ready:boolean, error:any, init:()=>Promise<void>}}
 */
export function usePyodide(baseFileUrl) {
  const [pyodide, setPyodide] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const initPromiseRef = useRef(null); // промис инициализации

  const init = useCallback(async () => {
    // Если уже есть успешный инициализированный экземпляр – просто возвращаем
    if (pyodide && ready) return;

    // Если уже есть инициализация в процессе – ждём её
    if (initPromiseRef.current) {
      await initPromiseRef.current;
      return;
    }

    // Создаём промис инициализации
    initPromiseRef.current = (async () => {
      try {
        // 1️⃣ Загружаем скрипт Pyodide, если ещё не загружен
        if (typeof window.loadPyodide !== 'function') {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/pyodide.js';
                            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Failed to load pyodide.js'));
            document.head.appendChild(script);
          });
        }

        // 2️⃣ Инициализируем Pyodide
        const pyodideInstance = await window.loadPyodide({
          indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/'
        });
        
        // Загружаем micropip для возможности установки других пакетов (pandas, numpy, openpyxl и др.)
        try {
          await pyodideInstance.loadPackage('micropip');
        } catch (micropipErr) {
          console.warn('[Pyodide] Failed to load micropip automatically:', micropipErr);
        }

        setPyodide(pyodideInstance);

        // 3️⃣ Если передан baseFileUrl, монтируем read‑only XHRFS в /user_files
        if (baseFileUrl) {
          try {
            await pyodideInstance.FS.mount(
              pyodideInstance.XHRFS,
              {
                readonly: true,
                urls: { '/user_files': baseFileUrl }
              }
            );
            pyodideInstance.FS.syncfs(true, false);
          } catch (mountErr) {
            console.warn('[Pyodide] XHRFS mount failed:', mountErr);
            // Не прерываем инициализацию – пользователь всё ещё может использовать fetch_file
          }
        }

        // 4️⃣ Экспортируем удобные функции для Python
        // a) read_task_file(name)
        pyodideInstance.globals.set(
          'read_task_file',
          async (filename) => {
            const name = pyodideInstance.toJs(filename);
            if (!baseFileUrl) {
              throw new Error(
                'Файловая система не смонтирована. Используйте fetch_file(url) для загрузки файлов.'
              );
            }
            const url = `${baseFileUrl}${encodeURIComponent(name)}`;
            const resp = await fetch(url, {
              credentials: 'include'
            });
            if (!resp.ok) {
              throw new Error(`Не удалось загрузить файл "${name}": ${resp.status}`);
            }
            return await resp.text();
          }
        );

        // b) fetch_file(url)
        pyodideInstance.globals.set(
          'fetch_file',
          async (urlIn) => {
            const url = pyodideInstance.toJs(urlIn);
            const resp = await fetch(url, {
              credentials: 'include'
            });
            if (!resp.ok) {
              throw new Error(`Не удалось загрузить "${url}": ${resp.status}`);
            }
            const buffer = await resp.arrayBuffer();
            return pyodideInstance.toPy(new Uint8Array(buffer));
          }
        );

        setReady(true);
      } catch (e) {
        console.error('[Pyodide] init error:', e);
        setError(e);
        throw e;
      }
    })();

    // Ждём завершения инициализации
    await initPromiseRef.current;
  }, [baseFileUrl, pyodide, ready]);

  return { pyodide, ready, error, init };
}
