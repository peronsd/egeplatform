import { AlertTriangle, X } from 'lucide-react'

/**
 * Диалог подтверждения в стиле страниц (тёмная тема).
 * Используется для всех удалений и опасных действий вместо нативного confirm().
 */
export default function ConfirmDialog({ title, message, confirmText = 'Удалить', danger = true, onConfirm, onClose }) {
  return (
    <div className="fixed inset-0 !mt-0 bg-black/60 flex items-center justify-center z-[100] p-4" onClick={onClose}>
      <div className="card border-red-500/30 w-full max-w-md !p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold text-white flex items-center gap-2">
            {danger && <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" />}
            {title}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-gray-400 text-sm leading-relaxed whitespace-pre-line">{message}</p>
        <div className="flex gap-2 justify-end mt-6">
          <button onClick={onClose}
            className="px-4 py-2 text-gray-400 hover:text-white text-sm transition-colors">
            Отмена
          </button>
          <button
            onClick={() => { onConfirm(); onClose() }}
            className={`px-4 py-2 rounded-lg text-sm text-white transition-colors ${
              danger ? 'bg-red-500 hover:bg-red-600' : 'bg-primary-500 hover:bg-primary-600'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}
