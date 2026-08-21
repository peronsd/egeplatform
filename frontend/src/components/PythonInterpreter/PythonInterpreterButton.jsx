import React from 'react';
import PythonInterpreterModal from './PythonInterpreterModal';
import { usePersistentState } from '../../hooks/usePersistentState';

export default function PythonInterpreterButton() {
  const [isOpen, setIsOpen] = usePersistentState(
    'pyodideModalOpen',
    false
  );

  return (
    <>
      {/* Кнопка‑плывучка */}
      <button
        className="fixed right-5 bottom-5 w-12 h-12 bg-gradient-to-r from-primary-600 to-primary-700 text-white rounded-full shadow-lg hover:shadow-2xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 focus:ring-offset-dark-bg transition-transform duration-200 z-50 flex items-center justify-center"
        onClick={() => setIsOpen(true)}
        aria-label="Открыть Python интерпретатор"
        title="Python интерпретатор"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none"
             xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                stroke="white" strokeWidth="2"/>
        </svg>
      </button>

      {/* Модальное окно – боковая панель справа */}
      <PythonInterpreterModal open={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
