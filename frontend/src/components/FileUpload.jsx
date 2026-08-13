import { useState, useRef } from 'react'
import { uploadsApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import { Upload, X, FileText, Image, Download, Copy } from 'lucide-react'
import toast from 'react-hot-toast'

export default function FileUpload({ files = [], onChange, disabled = false, accept = '*', maxFiles = 5 }) {
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef(null)

  const handleUpload = async (e) => {
    const selectedFiles = Array.from(e.target.files)
    if (!selectedFiles.length) return

    if (files.length + selectedFiles.length > maxFiles) {
      toast.error(`Максимум ${maxFiles} файлов`)
      return
    }

    setUploading(true)
    try {
      const newFiles = []
      for (const file of selectedFiles) {
        const formData = new FormData()
        formData.append('file', file)
        const res = await fetch('/api/uploads/upload/submission', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
          body: formData,
        })
        if (!res.ok) throw new Error('Upload failed')
        const data = await res.json()
        newFiles.push({ filename: data.filename, path: data.path, size: data.size })
      }
      onChange([...files, ...newFiles])
      toast.success(`Загружено ${newFiles.length} файл(ов)`)
    } catch {
      toast.error('Ошибка загрузки файла')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const handleRemove = (index) => {
    onChange(files.filter((_, i) => i !== index))
  }

  const copyPath = (file) => {
    // Копируем готовый для JSON фрагмент: путь с кавычками (картинка) или объект {filename, path, size} (документ)
    const ext = (file.filename || '').split('.').pop().toLowerCase()
    const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)
    let text
    if (isImage) {
      text = JSON.stringify(file.path)
    } else {
      const obj = { filename: file.filename, path: file.path }
      if (file.size) obj.size = file.size
      text = JSON.stringify(obj)
    }
    navigator.clipboard.writeText(text)
      .then(() => toast.success('Скопировано с кавычками — можно вставить в JSON'))
      .catch(() => toast.error('Не удалось скопировать'))
  }

  const formatSize = (bytes) => {
    if (bytes < 1024) return `${bytes} Б`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
    return `${(bytes / 1024 / 1024).toFixed(1)} МБ`
  }

  const getFileIcon = (filename) => {
    const ext = filename.split('.').pop().toLowerCase()
    if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return <Image className="w-4 h-4 text-purple-400" />
    return <FileText className="w-4 h-4 text-primary-400" />
  }

  return (
    <div className="space-y-2">
      {/* Список файлов */}
      {files.map((file, i) => (
        <div key={i} className="p-2 bg-dark-bg rounded-lg border border-dark-border/50 space-y-1">
          <div className="flex items-center gap-2">
            {getFileIcon(file.filename)}
            <a href={file.path} target="_blank" rel="noopener noreferrer"
              className="text-sm text-primary-400 hover:text-primary-300 flex-1 truncate">
              {file.filename}
            </a>
            {file.size && <span className="text-xs text-gray-500">{formatSize(file.size)}</span>}
            {!disabled && (
              <button onClick={() => handleRemove(i)} className="p-1 text-gray-400 hover:text-red-400">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {file.path && (
            <div className="flex items-center gap-1.5 pl-6">
              <code className="text-[11px] text-gray-500 font-mono flex-1 truncate">{file.path}</code>
              <button onClick={() => copyPath(file)} className="p-0.5 text-gray-500 hover:text-primary-400" title="Копировать с кавычками (для вставки в JSON)">
                <Copy className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      ))}

      {/* Кнопка загрузки */}
      {!disabled && files.length < maxFiles && (
        <div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={accept}
            onChange={handleUpload}
            className="hidden"
          />
          <button
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="flex items-center gap-2 px-3 py-2 bg-dark-bg border border-dashed border-dark-border rounded-lg text-sm text-gray-400 hover:text-white hover:border-primary-500/50 transition-colors w-full"
          >
            {uploading ? (
              <div className="w-4 h-4 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {uploading ? 'Загрузка...' : 'Прикрепить файл'}
          </button>
        </div>
      )}
    </div>
  )
}
