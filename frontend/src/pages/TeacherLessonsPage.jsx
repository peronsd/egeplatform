import { useState, useMemo, useRef, useEffect } from 'react'
import { DateTimeInput } from '../utils/dateUtils'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonsApi, statisticsApi, teacherPresetsApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import {
  Calendar, Plus, Users, Clock, CheckCircle, Trash2,
  ChevronDown, ChevronUp, X, Send, Paperclip, FileText,
  Upload, StickyNote, Edit3, BookOpen
} from 'lucide-react'
import MarkdownRenderer from '../components/MarkdownRenderer'
import ConfirmDialog from '../components/ConfirmDialog'
import toast from 'react-hot-toast'

const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const WEEKDAYS_FULL = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота']

function getDayOfWeek(dateStr) {
  const d = new Date(dateStr)
  return { short: WEEKDAYS_SHORT[d.getDay()], full: WEEKDAYS_FULL[d.getDay()] }
}

function LessonForm({ initialData, onClose }) {
  const queryClient = useQueryClient()
  const isEdit = !!initialData
  const [title, setTitle] = useState(initialData?.title || '')
  const [description, setDescription] = useState(initialData?.description || '')
  const [scheduledAt, setScheduledAt] = useState(
    initialData?.scheduled_at || ''
  )
  const [selectedStudents, setSelectedStudents] = useState(initialData?.students?.map(s => s.id) || [])

  // Файлы занятия (из пресета / загруженные вручную / уже прикреплённые)
  const [formFiles, setFormFiles] = useState(
    (initialData?.attachments || []).map(a => ({ filename: a.filename, path: a.file_path, source: 'existing' }))
  )
  const [presetsCollapsed, setPresetsCollapsed] = useState(true)
  const [uploadingFiles, setUploadingFiles] = useState(false)
  const fileInputRef = useRef(null)

  // Пресеты занятий
  const { data: lessonPresets } = useQuery({
    queryKey: ['lessonPresets'],
    queryFn: () => teacherPresetsApi.getLessonPresets().then(res => res.data),
  })

  const { data: dashboard } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })
  const students = dashboard?.students || []

  // Удаление оригинала вручную загруженного файла с сервера
  const deleteUploadedFile = async (path) => {
    try {
      const relPath = path.replace(/^\/uploads\//, '')
      await fetch(`/api/uploads/delete/${relPath}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
      })
    } catch { /* ignore delete errors */ }
  }

  const cleanupUploadedOriginals = () => {
    formFiles.filter(f => f.source === 'upload').forEach(f => deleteUploadedFile(f.path))
  }

  const createMutation = useMutation({
    mutationFn: async (data) => isEdit ? lessonsApi.update(initialData.id, data) : lessonsApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherLessons']); toast.success(isEdit ? 'Занятие обновлено' : 'Занятие создано'); onClose()
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка'),
  })

  const toggleStudent = (id) => setSelectedStudents(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

  const handlePresetSelect = (preset) => {
    setTitle(preset.name)
    setDescription(preset.description || '')
    setFormFiles((preset.files || []).map(f => ({ filename: f.filename, path: f.path, source: 'preset' })))
    setPresetsCollapsed(true)
    toast.success(`Пресет «${preset.name}» применён`)
  }

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    setUploadingFiles(true)
    try {
      const formData = new FormData()
      files.forEach(f => formData.append('files', f))
      const res = await fetch('/api/uploads/upload/multiple', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
        body: formData,
      })
      if (!res.ok) throw new Error('Upload failed')
      const data = await res.json()
      const uploaded = (data.files || []).filter(f => !f.error).map(f => ({ filename: f.filename, path: f.path, source: 'upload' }))
      setFormFiles(prev => [...prev, ...uploaded])
      toast.success(`Загружено файлов: ${uploaded.length}`)
    } catch {
      toast.error('Ошибка загрузки файлов')
    } finally {
      setUploadingFiles(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const removeFile = (index) => {
    const f = formFiles[index]
    setFormFiles(prev => prev.filter((_, i) => i !== index))
    if (f?.source === 'upload') deleteUploadedFile(f.path)
  }

  const handleCancel = () => {
    cleanupUploadedOriginals()
    onClose()
  }

  const handleSubmit = () => {
    if (!title.trim()) { toast.error('Введите тему занятия'); return }
    if (!scheduledAt) { toast.error('Укажите дату и время'); return }
    if (selectedStudents.length === 0) { toast.error('Выберите хотя бы одного ученика'); return }
    createMutation.mutate({
      title: title.trim(),
      description: description.trim() || null,
      scheduled_at: scheduledAt,
      student_ids: selectedStudents,
      files: formFiles.map(({ filename, path }) => ({ filename, path })),
    })
  }

  return (
    <div className="card border-primary-500/30">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">{isEdit ? 'Редактировать занятие' : 'Новое занятие'}</h3>
        <button onClick={handleCancel} className="text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
      </div>

      {/* Пресеты занятий */}
      {lessonPresets && lessonPresets.length > 0 && !isEdit && (
        <div className="mb-4 bg-dark-surface rounded-lg border border-dark-border p-3">
          <div className="flex items-center justify-between cursor-pointer" onClick={() => setPresetsCollapsed(!presetsCollapsed)}>
            <h4 className="text-sm font-medium text-gray-300 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary-400" />
              Готовые занятия ({lessonPresets.length})
            </h4>
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${presetsCollapsed ? '' : 'rotate-180'}`} />
          </div>
          {!presetsCollapsed && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-3">
              {lessonPresets.map(preset => (
                <div key={preset.id}
                  className="p-3 bg-dark-bg rounded-lg border border-dark-border/50 hover:border-primary-500/50 transition-colors cursor-pointer"
                  onClick={() => handlePresetSelect(preset)}>
                  <h4 className="text-white font-medium text-sm flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-primary-400" />
                    {preset.name}
                  </h4>
                  {preset.description && <p className="text-gray-400 text-xs mt-1 line-clamp-2">{preset.description}</p>}
                  <span className="text-xs text-gray-500 mt-1 inline-block">
                    <Paperclip className="w-3 h-3 inline mr-1" />{preset.files?.length || 0} файлов
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-1">Тема *</label>
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Системы счисления" className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
      </div>
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-1">Описание</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} placeholder="Подробное описание (Markdown)..." className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
        {description && <div className="mt-2 p-3 bg-dark-bg rounded-lg border border-dark-border/50"><p className="text-xs text-gray-500 mb-1">Предпросмотр:</p><MarkdownRenderer content={description} /></div>}
      </div>

      {/* Файлы занятия */}
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-2">
          <Paperclip className="w-3.5 h-3.5 inline mr-1" /> Файлы ({formFiles.length})
        </label>
        {formFiles.length > 0 && (
          <div className="space-y-1 mb-2">
            {formFiles.map((f, i) => (
              <div key={i} className="flex items-center gap-2 p-2 bg-dark-bg rounded-lg text-sm">
                <FileText className="w-4 h-4 text-primary-400 flex-shrink-0" />
                <span className="text-gray-300 flex-1 truncate">{f.filename}</span>
                {f.source === 'preset' && <span className="text-[10px] px-1.5 py-0.5 bg-primary-500/20 text-primary-400 rounded flex-shrink-0">пресет</span>}
                <a href={f.path} target="_blank" rel="noopener noreferrer" className="p-1 text-gray-500 hover:text-primary-400 flex-shrink-0" title="Открыть">
                  <FileText className="w-3 h-3" />
                </a>
                <button onClick={() => removeFile(i)} className="p-1 text-gray-500 hover:text-red-400 flex-shrink-0" title="Убрать">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div>
          <input ref={fileInputRef} type="file" multiple onChange={handleFileUpload} className="hidden" />
          <button onClick={() => fileInputRef.current?.click()} disabled={uploadingFiles}
            className="flex items-center gap-2 px-3 py-2 bg-dark-bg border border-dashed border-dark-border rounded-lg text-sm text-gray-400 hover:text-white hover:border-primary-500/50 transition-colors w-full">
            {uploadingFiles ? (
              <div className="w-4 h-4 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {uploadingFiles ? 'Загрузка...' : 'Прикрепить файлы'}
          </button>
        </div>
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-1">Дата и время *</label>
        <DateTimeInput value={scheduledAt} onChange={setScheduledAt} className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary-500" />
        {scheduledAt && <p className="text-xs text-primary-400 mt-1">{getDayOfWeek(scheduledAt).full}</p>}
      </div>
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-2">Ученики * ({selectedStudents.length} выбрано)</label>
        <div className="max-h-64 overflow-y-auto space-y-1 bg-dark-bg rounded-lg p-2">
          {students.length === 0 ? <p className="text-gray-500 text-sm p-2">Нет учеников</p> : students.map(student => (
            <label key={student.id} className={`flex items-center gap-2 p-2 rounded cursor-pointer transition-colors ${selectedStudents.includes(student.id) ? 'bg-primary-500/20 text-primary-400' : 'hover:bg-dark-surface text-gray-300'}`}>
              <input type="checkbox" checked={selectedStudents.includes(student.id)} onChange={() => toggleStudent(student.id)} className="rounded" />
              <span className="text-sm">{student.full_name}</span>
              <span className="text-xs text-gray-500">#{student.id}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="flex gap-3">
        <button onClick={handleCancel} className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">Отмена</button>
        <button onClick={handleSubmit} disabled={createMutation.isPending} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
          <Send className="w-4 h-4" /> {createMutation.isPending ? 'Сохранение...' : isEdit ? 'Обновить' : 'Создать'}
        </button>
      </div>
    </div>
  )
}

function LessonDetail({ lessonId, onClose }) {
  const queryClient = useQueryClient()
  const [noteText, setNoteText] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editScheduledAt, setEditScheduledAt] = useState('')
  const [editStudents, setEditStudents] = useState([])
  const [editFiles, setEditFiles] = useState([])
  const [uploadingFiles, setUploadingFiles] = useState(false)
  const fileInputRef = useRef(null)
  const [confirmDeleteNote, setConfirmDeleteNote] = useState(null)

  const { data: lesson, isLoading } = useQuery({
    queryKey: ['teacherLessonDetail', lessonId],
    queryFn: () => lessonsApi.getDetail(lessonId).then(res => res.data),
    enabled: !!lessonId,
  })

  const { data: dashboard } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })
  const allStudents = dashboard?.students || []

  const addNoteMutation = useMutation({
    mutationFn: (text) => lessonsApi.addNote(lessonId, { text }),
    onSuccess: () => { queryClient.invalidateQueries(['teacherLessonDetail', lessonId]); queryClient.invalidateQueries(['teacherLessons']); setNoteText(''); toast.success('Заметка добавлена') },
  })

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId) => lessonsApi.deleteNote(lessonId, noteId),
    onSuccess: () => { queryClient.invalidateQueries(['teacherLessonDetail', lessonId]); queryClient.invalidateQueries(['teacherLessons']); toast.success('Заметка удалена') },
  })

  const saveEditMutation = useMutation({
    mutationFn: (data) => lessonsApi.update(lessonId, data),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherLessonDetail', lessonId])
      queryClient.invalidateQueries(['teacherLessons'])
      toast.success('Занятие обновлено')
      setIsEditing(false)
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка'),
  })

  const deleteUploadedFile = async (path) => {
    try {
      const relPath = path.replace(/^\/uploads\//, '')
      await fetch(`/api/uploads/delete/${relPath}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
      })
    } catch { /* ignore delete errors */ }
  }

  const cleanupUploadOriginals = () => {
    editFiles.filter(f => f.source === 'upload').forEach(f => deleteUploadedFile(f.path))
  }

  const startEdit = () => {
    setEditTitle(lesson.title)
    setEditDesc(lesson.description || '')
    setEditScheduledAt(lesson.scheduled_at)
    setEditStudents(lesson.students?.map(s => s.id) || [])
    setEditFiles((lesson.attachments || []).map(a => ({ filename: a.filename, path: a.file_path, source: 'existing' })))
    setIsEditing(true)
  }

  const cancelEdit = () => {
    cleanupUploadOriginals()
    setIsEditing(false)
  }

  const toggleEditStudent = (id) => setEditStudents(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

  const handleEditFileUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    setUploadingFiles(true)
    try {
      const formData = new FormData()
      files.forEach(f => formData.append('files', f))
      const res = await fetch('/api/uploads/upload/multiple', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
        body: formData,
      })
      if (!res.ok) throw new Error('Upload failed')
      const data = await res.json()
      const uploaded = (data.files || []).filter(f => !f.error).map(f => ({ filename: f.filename, path: f.path, source: 'upload' }))
      setEditFiles(prev => [...prev, ...uploaded])
      toast.success(`Загружено файлов: ${uploaded.length}`)
    } catch {
      toast.error('Ошибка загрузки файлов')
    } finally {
      setUploadingFiles(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const removeEditFile = (index) => {
    const f = editFiles[index]
    setEditFiles(prev => prev.filter((_, i) => i !== index))
    if (f?.source === 'upload') deleteUploadedFile(f.path)
  }

  const handleSaveEdit = () => {
    if (!editTitle.trim()) { toast.error('Введите тему занятия'); return }
    if (!editScheduledAt) { toast.error('Укажите дату и время'); return }
    saveEditMutation.mutate({
      title: editTitle.trim(),
      description: editDesc.trim() || null,
      scheduled_at: editScheduledAt,
      student_ids: editStudents,
      files: editFiles.map(({ filename, path }) => ({ filename, path })),
    })
  }

  if (isLoading || !lesson) return (
    <div className="border-t border-dark-border pt-4">
      <div className="flex items-center justify-center py-8">
        <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    </div>
  )

  const dayInfo = getDayOfWeek(lesson.scheduled_at)

  return (
    <div className="border-t border-dark-border pt-4">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <Calendar className="w-5 h-5 text-primary-400" /> {isEditing ? 'Редактирование занятия' : lesson.title}
        </h3>
        <div className="flex items-center gap-2">
          {!isEditing && (
            <button onClick={startEdit} className="flex items-center gap-1.5 px-3 py-1.5 bg-dark-surface hover:bg-dark-bg text-gray-300 rounded-lg text-sm border border-dark-border transition-colors">
              <Edit3 className="w-4 h-4" /> Редактировать
            </button>
          )}
          <button onClick={onClose} className="text-gray-400 hover:text-white" title="Закрыть"><X className="w-5 h-5" /></button>
        </div>
      </div>

      {isEditing ? (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Тема *</label>
            <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Тема занятия" className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Описание</label>
            <textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} rows={4} placeholder="Описание (Markdown)..." className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
            {editDesc && <div className="mt-2 p-3 bg-dark-bg rounded-lg border border-dark-border/50"><p className="text-xs text-gray-500 mb-1">Предпросмотр:</p><MarkdownRenderer content={editDesc} /></div>}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-2"><Paperclip className="w-3.5 h-3.5 inline mr-1" /> Файлы ({editFiles.length})</label>
            {editFiles.length > 0 && (
              <div className="space-y-1 mb-2">
                {editFiles.map((f, i) => (
                  <div key={i} className="flex items-center gap-2 p-2 bg-dark-bg rounded-lg text-sm">
                    <FileText className="w-4 h-4 text-primary-400 flex-shrink-0" />
                    <span className="text-gray-300 flex-1 truncate">{f.filename}</span>
                    <a href={f.path} target="_blank" rel="noopener noreferrer" className="p-1 text-gray-500 hover:text-primary-400 flex-shrink-0" title="Открыть"><FileText className="w-3 h-3" /></a>
                    <button onClick={() => removeEditFile(i)} className="p-1 text-gray-500 hover:text-red-400 flex-shrink-0" title="Убрать"><Trash2 className="w-3 h-3" /></button>
                  </div>
                ))}
              </div>
            )}
            <div>
              <input ref={fileInputRef} type="file" multiple onChange={handleEditFileUpload} className="hidden" />
              <button onClick={() => fileInputRef.current?.click()} disabled={uploadingFiles}
                className="flex items-center gap-2 px-3 py-2 bg-dark-bg border border-dashed border-dark-border rounded-lg text-sm text-gray-400 hover:text-white hover:border-primary-500/50 transition-colors w-full">
                {uploadingFiles ? (
                  <><div className="w-4 h-4 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" /> Загрузка...</>
                ) : (
                  <><Upload className="w-4 h-4" /> Прикрепить файлы</>
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Дата и время *</label>
            <DateTimeInput value={editScheduledAt} onChange={setEditScheduledAt} className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary-500" />
            {editScheduledAt && <p className="text-xs text-primary-400 mt-1">{getDayOfWeek(editScheduledAt).full}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-2">Ученики * ({editStudents.length} выбрано)</label>
            <div className="max-h-48 overflow-y-auto space-y-1 bg-dark-bg rounded-lg p-2">
              {allStudents.length === 0 ? <p className="text-gray-500 text-sm p-2">Нет учеников</p> : allStudents.map(student => (
                <label key={student.id} className={`flex items-center gap-2 p-2 rounded cursor-pointer transition-colors ${editStudents.includes(student.id) ? 'bg-primary-500/20 text-primary-400' : 'hover:bg-dark-surface text-gray-300'}`}>
                  <input type="checkbox" checked={editStudents.includes(student.id)} onChange={() => toggleEditStudent(student.id)} className="rounded" />
                  <span className="text-sm">{student.full_name}</span>
                  <span className="text-xs text-gray-500">#{student.id}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <button onClick={cancelEdit} className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">Отмена</button>
            <button onClick={handleSaveEdit} disabled={saveEditMutation.isPending} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
              <Send className="w-4 h-4" /> {saveEditMutation.isPending ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className="p-2 bg-dark-bg rounded">
              <p className="text-gray-500 text-xs">Дата и время</p>
              <p className="font-medium text-sm">
                {new Date(lesson.scheduled_at).toLocaleDateString('ru-RU')}{' '}
                {new Date(lesson.scheduled_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} МСК
              </p>
              <p className="text-xs text-primary-400 mt-0.5">{dayInfo.full}</p>
            </div>
            <div className="p-2 bg-dark-bg rounded">
              <p className="text-gray-500 text-xs">Статус</p>
              <p className={`font-medium text-sm ${lesson.status === 'past' ? 'text-gray-400' : 'text-green-400'}`}>
                {lesson.status === 'past' ? 'Прошедшее' : 'Предстоящее'}
              </p>
            </div>
          </div>

          {lesson.description && <div className="mb-4 p-3 bg-dark-bg rounded-lg border border-dark-border/50"><MarkdownRenderer content={lesson.description} /></div>}

          <div className="mb-4">
            <h4 className="text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><Users className="w-4 h-4" /> Ученики ({lesson.students?.length || 0})</h4>
            <div className="space-y-1">
              {lesson.students?.length === 0 && <p className="text-gray-500 text-xs">Нет учеников</p>}
              {lesson.students?.map(s => (
                <div key={s.id} className="flex items-center gap-2 p-2 bg-dark-bg rounded">
                  <div className="w-6 h-6 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center text-white text-xs font-bold">{s.full_name?.[0] || '?'}</div>
                  <span className="text-sm text-white">{s.full_name}</span>
                  <span className="text-xs text-gray-500">#{s.id}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mb-4">
            <h4 className="text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><Paperclip className="w-4 h-4" /> Файлы</h4>
            {lesson.attachments?.length === 0 && <p className="text-gray-500 text-xs mb-2">Нет файлов</p>}
            <div className="space-y-1">
              {lesson.attachments?.map(att => (
                <div key={att.id} className="flex items-center gap-2 p-2 bg-dark-bg rounded">
                  <FileText className="w-4 h-4 text-primary-400 flex-shrink-0" />
                  <a href={att.file_path} target="_blank" rel="noopener noreferrer" className="text-sm text-primary-400 hover:text-primary-300 flex-1 truncate">{att.filename}</a>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-600 mt-2">Добавить или удалить файлы можно в режиме редактирования</p>
          </div>

          <div>
            <h4 className="text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><StickyNote className="w-4 h-4" /> Заметки</h4>
            <div className="space-y-2 mb-3">
              {lesson.notes?.length === 0 && <p className="text-gray-500 text-xs">Пока нет заметок</p>}
              {lesson.notes?.map(note => (
                <div key={note.id} className="p-3 bg-dark-bg rounded-lg border border-dark-border/50">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs px-1.5 py-0.5 rounded ${note.author_role === 'teacher' ? 'bg-primary-500/20 text-primary-400' : 'bg-green-500/20 text-green-400'}`}>{note.author_role === 'teacher' ? 'Преподаватель' : 'Ученик'}</span>
                      <span className="text-xs text-gray-500">{note.author_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-600">{new Date(note.created_at).toLocaleString('ru-RU')} МСК</span>
                      {note.author_id === lesson.teacher_id && <button onClick={() => setConfirmDeleteNote(note.id)} className="text-gray-400 hover:text-red-400" title="Удалить"><Trash2 className="w-3 h-3" /></button>}
                    </div>
                  </div>
                  <MarkdownRenderer content={note.text} />
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={2} placeholder="Добавить заметку..." className="flex-1 bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
              <button onClick={() => { if (!noteText.trim()) return; addNoteMutation.mutate(noteText.trim()) }} disabled={!noteText.trim() || addNoteMutation.isPending} className="self-end px-3 py-2 bg-primary-500/20 text-primary-400 rounded-lg text-sm hover:bg-primary-500/30 disabled:opacity-50"><Send className="w-4 h-4" /></button>
            </div>
          </div>
        </>
      )}

      {confirmDeleteNote && (
        <ConfirmDialog
          title="Удалить заметку?"
          message="Заметка будет удалена безвозвратно."
          confirmText="Удалить"
          onConfirm={() => deleteNoteMutation.mutate(confirmDeleteNote)}
          onClose={() => setConfirmDeleteNote(null)}
        />
      )}
    </div>
  )
}

export default function TeacherLessonsPage() {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [detailLessonId, setDetailLessonId] = useState(null)
  const [filter, setFilter] = useState('all')
  const [studentFilter, setStudentFilter] = useState('all')
  const [confirmDeleteLesson, setConfirmDeleteLesson] = useState(null)

  const { data: lessons, isLoading } = useQuery({
    queryKey: ['teacherLessons'],
    queryFn: () => lessonsApi.getAll().then(res => res.data),
  })

  const { data: dashboard } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })
  const students = dashboard?.students || []

  const deleteMutation = useMutation({
    mutationFn: (id) => lessonsApi.delete(id),
    onSuccess: () => { queryClient.invalidateQueries(['teacherLessons']); toast.success('Занятие удалено'); setDetailLessonId(null) },
  })

  const filteredLessons = useMemo(() => {
    let result = lessons || []
    if (filter !== 'all') {
      result = result.filter(l => l.status === filter)
    }
    if (studentFilter !== 'all') {
      result = result.filter(l => l.students?.some(s => s.id === studentFilter))
    }
    return result
  }, [lessons, filter, studentFilter])

  const hasStudentComments = (lesson) => {
    return lesson.notes?.some(n => n.author_role === 'student') || false
  }

  const [displayLimit, setDisplayLimit] = useState(20)
  const observerTarget = useRef(null)

  const visibleLessons = filteredLessons.slice(0, displayLimit)

  const totalLessons = filteredLessons.length
  const hasMore = displayLimit < totalLessons

  useEffect(() => {
    setDisplayLimit(20)
  }, [filter])

  useEffect(() => {
    const target = observerTarget.current
    if (!target) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore) {
          setDisplayLimit(prev => prev + 20)
        }
      },
      { rootMargin: '300px' }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [hasMore])

  if (isLoading) return <div className="flex items-center justify-center min-h-[60vh]"><div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" /></div>

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Занятия</h1>
          <p className="text-gray-400 text-sm">Создавайте и планируйте занятия с учениками</p>
        </div>
        <button onClick={() => setShowForm(true)} className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm transition-colors">
          <Plus className="w-4 h-4" /> Новое занятие
        </button>
      </div>

      {showForm && <LessonForm initialData={null} onClose={() => setShowForm(false)} />}

      <div className="flex gap-2 items-center">
        {[{ key: 'all', label: 'Все' }, { key: 'upcoming', label: 'Предстоящие', icon: Clock }, { key: 'past', label: 'Прошедшие', icon: CheckCircle }].map(item => (
          <button key={item.key} onClick={() => setFilter(item.key)} className={`flex items-center gap-1 px-3 py-1 rounded text-xs transition-colors ${filter === item.key ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'}`}>
            {item.icon && <item.icon className="w-3 h-3" />} {item.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <span className="text-xs text-gray-500">Ученик:</span>
        <select value={studentFilter} onChange={(e) => setStudentFilter(e.target.value)} className="bg-dark-bg border border-dark-border rounded-lg px-3 py-1.5 text-white text-xs focus:outline-none focus:border-primary-500">
          <option value="all">Все ученики</option>
          {students.map(s => (
            <option key={s.id} value={s.id}>{s.full_name}</option>
          ))}
        </select>
      </div>

      {filteredLessons.length === 0 ? (
        <div className="card text-center py-8">
          <Calendar className="w-12 h-12 text-gray-500 mx-auto mb-3" />
          <p className="text-gray-400">{filter === 'all' ? 'Пока нет занятий' : `Нет ${filter === 'upcoming' ? 'предстоящих' : 'прошедших'} занятий`}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleLessons.map(lesson => {
            const isDetail = detailLessonId === lesson.id
            const dayInfo = getDayOfWeek(lesson.scheduled_at)
            return (
              <div key={lesson.id} className={`bg-dark-surface rounded-2xl border transition-all ${isDetail ? 'border-primary-500/50 shadow-md' : 'border-dark-border/60 hover:border-primary-500/30'}`}>
                <div className="p-4 sm:p-5 flex items-start gap-4 cursor-pointer" onClick={() => setDetailLessonId(isDetail ? null : lesson.id)}>
                  <div className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center flex-shrink-0 shadow-inner ${lesson.status === 'past' ? 'bg-gray-500/10 border border-gray-500/20 text-gray-400' : 'bg-gradient-to-br from-primary-500/20 to-primary-700/20 border border-primary-500/30 text-primary-400'}`}>
                    <span className="text-[10px] uppercase font-semibold text-gray-400 leading-none">{dayInfo.short}</span>
                    <span className="text-xl font-bold leading-tight my-0.5">{new Date(lesson.scheduled_at).getDate()}</span>
                    <span className="text-[10px] uppercase text-gray-400 leading-none">{new Date(lesson.scheduled_at).toLocaleDateString('ru-RU', { month: 'short' })}</span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <h3 className="text-white font-semibold text-base sm:text-lg break-words">{lesson.title}</h3>
                      <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${lesson.status === 'past' ? 'bg-gray-500/10 text-gray-400 border border-gray-500/20' : 'bg-green-500/10 text-green-400 border border-green-500/20'}`}>
                        {lesson.status === 'past' ? 'Прошедшее' : 'Предстоящее'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-gray-300 mt-2">
                      <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                        <Clock className="w-3.5 h-3.5 text-primary-400" />
                        {new Date(lesson.scheduled_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} МСК ({dayInfo.full})
                      </span>
                      <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40 truncate max-w-xs">
                        <Users className="w-3.5 h-3.5 text-primary-400" />
                        Ученики: {lesson.students?.length ? lesson.students.slice(0, 2).map(s => s.full_name).join(', ') + (lesson.students.length > 2 ? ` +${lesson.students.length - 2}` : '') : 'Нет учеников'}
                      </span>
                      <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                        <StickyNote className="w-3.5 h-3.5 text-primary-400" />
                        {lesson.notes?.length || 0} заметок
                        {hasStudentComments(lesson) && <span className="w-2 h-2 bg-green-400 rounded-full ml-0.5" title="Есть комментарий от ученика" />}
                      </span>
                      {lesson.attachments?.length > 0 && (
                        <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                          <Paperclip className="w-3.5 h-3.5 text-primary-400" />
                          {lesson.attachments.length} файлов
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0 self-center">
                    <button onClick={(e) => { e.stopPropagation(); setConfirmDeleteLesson(lesson.id) }} className="w-8 h-8 rounded-full bg-dark-bg border border-dark-border flex items-center justify-center text-gray-400 hover:text-red-400 hover:border-red-500/30 transition-colors" title="Удалить"><Trash2 className="w-4 h-4" /></button>
                    <div className={`w-8 h-8 rounded-full bg-dark-bg border border-dark-border flex items-center justify-center text-gray-400 transition-transform ${isDetail ? 'rotate-180 bg-primary-500/20 text-primary-400 border-primary-500/30' : ''}`}>
                      <ChevronDown className="w-4 h-4" />
                    </div>
                  </div>
                </div>
                {isDetail && <div className="border-t border-dark-border/60 p-4 sm:p-5 bg-dark-bg/20"><LessonDetail lessonId={lesson.id} onClose={() => setDetailLessonId(null)} /></div>}
              </div>
            )
          })}

          {/* Bottom sentinel and loading indicator */}
          <div ref={observerTarget} className="text-center py-6 min-h-[50px] flex items-center justify-center">
            {hasMore ? (
              <button
                type="button"
                onClick={() => setDisplayLimit(prev => prev + 20)}
                className="text-sm text-primary-400 hover:text-primary-300 transition-colors py-2 px-4 rounded-lg bg-dark-surface hover:bg-dark-hover"
              >
                Загрузить ещё
              </button>
            ) : totalLessons > 0 ? (
              <span className="text-gray-500 text-sm">Все занятия загружены</span>
            ) : null}
          </div>
        </div>
      )}

      {confirmDeleteLesson && (
        <ConfirmDialog
          title="Удалить занятие?"
          message="Занятие будет удалено безвозвратно. Файлы, на которые не ссылаются другие занятия, также будут удалены."
          confirmText="Удалить"
          onConfirm={() => deleteMutation.mutate(confirmDeleteLesson)}
          onClose={() => setConfirmDeleteLesson(null)}
        />
      )}
    </div>
  )
}
