import { useState, useEffect, useCallback } from 'react';

/**
 * Хук для сохранения состояния в localStorage.
 * @param {string} key - Ключ в localStorage
 * @param {*} defaultValue - Значение по умолчанию
 * @returns {[any, function]} - [value, setValue]
 */
export function usePersistentState(key, defaultValue) {
  const [state, setState] = useState(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item !== null ? JSON.parse(item) : defaultValue;
    } catch (e) {
      console.warn(`usePersistentState: failed to parse ${key}`, e);
      return defaultValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch (e) {
      console.warn(`usePersistentState: unable to write ${key}`, e);
    }
  }, [key, state]);

  const setStateWrapper = useCallback(
    (value) => {
      setState((prev) =>
        typeof value === 'function' ? value(prev) : value
      );
    },
    []
  );

  return [state, setStateWrapper];
}
