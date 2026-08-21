import { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { teacherPresetsApi, teacherTasksApi, statisticsApi, homeworkApi, authApiExtended, uploadsApi } from '../api/api'
import {
  Plus, Edit, Trash2, Save, X, Search, BookOpen,
  ChevronDown, ChevronUp, Copy, FileText, Check, Upload,
  ClipboardList, Target, ArrowRight, Code, Paperclip, Image, Table, Calendar, UserPlus, Eye, Shield, ShieldOff, Users
} from 'lucide-react'
import { useAuthStore } from '../store/useStore'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import MarkdownRenderer from '../components/MarkdownRenderer'
import FileUpload from '../components/FileUpload'
import AnswerTable from '../components/AnswerTable'
import ConfirmDialog from '../components/ConfirmDialog'
import toast from 'react-hot-toast'

// Стандартные темы заданий ЕГЭ по информатике (номер → тема)
const TASK_TOPICS = {
  1: 'Анализ информационных моделей',
  2: 'Таблицы истинности логических выражений',
  3: 'Поиск и сортировка в базах данных',
  4: 'Кодирование и декодирование данных. Условие Фано',
  5: 'Анализ алгоритмов для исполнителей',
  6: 'Циклические алгоритмы для Исполнителя',
  7: 'Кодирование графической и звуковой информации',
  8: 'Комбинаторика',
  9: 'Обработка числовой информации в электронных таблицах',
  10: 'Поиск слова в текстовом документе',
  11: 'Вычисление количества информации',
  12: 'Машина Тьюринга',
  13: 'IP адреса и маски',
  14: 'Позиционные системы счисления',
  15: 'Истинность логического выражения',
  16: 'Вычисление значения рекурсивной функции',
  17: 'Обработка целочисленных данных. Проверка делимости',
  18: 'Динамическое программирование в электронных таблицах',
  19: 'Теория игр',
  20: 'Теория игр',
  21: 'Теория игр',
  22: 'Многопоточные вычисления',
  23: 'Динамическое программирование (количество программ)',
  24: 'Обработка символьных строк',
  25: 'Обработка целочисленных данных. Поиск делителей',
  26: 'Обработка данных с помощью сортировки',
  27: 'Анализ данных',
}

// Форма создания/редактирования задания (inline)
function InlineTaskForm({ task, onSave, onCancel }) {
  const [form, setForm] = useState(task
    ? { ...task, images: task.images || [], attachments: task.attachments || [] }
    : {
        number: 1, title: '', description: '', task_type: 'short_answer',
        difficulty: 'easy', topic: '', max_score: 1, correct_answers: [''],
        is_code_task: false, is_file_task: false, images: [], attachments: [], answer_table_rows: 0
      })
  const [showDescPreview, setShowDescPreview] = useState(false)
  const [uploadingImages, setUploadingImages] = useState(false)

  // Смена номера: если тема пустая — подставить стандартную по номеру
  const handleNumberChange = (e) => {
    const n = parseInt(e.target.value) || 1
    setForm(prev => {
      const topic = (prev.topic || '').trim() ? prev.topic : (TASK_TOPICS[n] || '')
      return { ...prev, number: n, topic }
    })
  }

  // Загрузка изображений на сервер
  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploadingImages(true)
    try {
      const urls = []
      for (const f of files) {
        const res = await uploadsApi.uploadImage(f)
        urls.push(res.data.url || res.data.path)
      }
      setForm(prev => ({ ...prev, images: [...(prev.images || []), ...urls] }))
      toast.success(`Загружено изображений: ${urls.length}`)
    } catch {
      toast.error('Ошибка загрузки изображения')
    } finally {
      setUploadingImages(false)
      e.target.value = ''
    }
  }

  const removeImage = (i) => {
    setForm(prev => ({ ...prev, images: (prev.images || []).filter((_, idx) => idx !== i) }))
  }

  const handleSubmit = () => {
    if (!form.title || !form.description) {
      toast.error('Заполните название и описание')
      return
    }
    const answers = form.answer_table_rows > 0
      ? form.correct_answers
      : form.correct_answers.filter(a => a.trim())
    onSave({
      ...form,
      correct_answers: answers,
    })
  }

  return (
    <div className="bg-dark-surface rounded-xl border border-primary-500/30 p-4 space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1">№ варианта</label>
          <input type="number" value={form.number} min={1} max={27}
            onChange={handleNumberChange}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Баллы</label>
          <input type="number" value={form.max_score} min={1} max={5}
            onChange={(e) => setForm({...form, max_score: parseInt(e.target.value) || 1})}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Тип</label>
          <select value={form.task_type} onChange={(e) => setForm({...form, task_type: e.target.value})}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm">
            <option value="short_answer">Один ответ</option>
            <option value="multiple_answers">Несколько ответов</option>
            <option value="code">Код</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs text-gray-400 mb-1">Название</label>
        <input value={form.title} onChange={(e) => setForm({...form, title: e.target.value})}
          className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs text-gray-400">Описание / условие (Markdown + LaTeX)</label>
          <button type="button" onClick={() => setShowDescPreview(!showDescPreview)}
            className="text-xs text-primary-400 hover:text-primary-300">
            {showDescPreview ? 'Редактировать' : 'Предпросмотр'}
          </button>
        </div>
        {showDescPreview ? (
          <div className="bg-dark-bg border border-dark-border rounded-lg px-4 py-3 min-h-[80px]">
            <MarkdownRenderer content={form.description} />
          </div>
        ) : (
          <textarea value={form.description} onChange={(e) => setForm({...form, description: e.target.value})}
            rows={4} className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm font-mono"
            placeholder="Текст задания... Markdown + LaTeX" />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1">Тема</label>
          <div className="flex gap-2">
            <input value={form.topic} onChange={(e) => setForm({...form, topic: e.target.value})}
              className="flex-1 bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
            <button type="button"
              onClick={() => setForm(prev => ({ ...prev, topic: TASK_TOPICS[prev.number] || prev.topic }))}
              title="Подставить стандартную тему по номеру"
              className="px-2 py-1 bg-primary-500/20 text-primary-400 border border-primary-500/30 rounded-lg text-xs hover:bg-primary-500/30 shrink-0">
              по №
            </button>
          </div>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Кол-во строк таблицы ответов (0 = обычный ввод)</label>
          <input type="number" value={form.answer_table_rows || 0} min={0} max={20}
            onChange={(e) => {
              const rows = parseInt(e.target.value) || 0
              const newAnswers = rows > 0
                ? Array.from({ length: rows * 2 }, (_, i) => form.correct_answers[i] || '')
                : form.correct_answers.filter(a => a.trim())
              setForm({...form, answer_table_rows: rows, correct_answers: newAnswers})
            }}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1">Правильные ответы{form.answer_table_rows > 0 ? ' (таблица)' : ' (через запятую)'}</label>
          {form.answer_table_rows > 0 ? (
            <AnswerTable
              rows={form.answer_table_rows}
              values={(() => {
                const flat = form.correct_answers
                return Array.from({ length: form.answer_table_rows }, (_, r) => [flat[r * 2] || '', flat[r * 2 + 1] || ''])
              })()}
              onChange={(data) => setForm({...form, correct_answers: data.flat()})}
            />
          ) : (
            <input value={form.correct_answers.join(', ')}
              onChange={(e) => setForm({...form, correct_answers: e.target.value.split(',').map(s => s.trim())})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          )}
        </div>
      </div>

      <div className="flex gap-4">
        <label className="flex items-center gap-2 text-sm text-gray-400">
          <input type="checkbox" checked={form.is_code_task}
            onChange={(e) => setForm({...form, is_code_task: e.target.checked})}
            className="rounded" />
          Код
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-400">
          <input type="checkbox" checked={form.is_file_task}
            onChange={(e) => setForm({...form, is_file_task: e.target.checked})}
            className="rounded" />
          Файл
        </label>
      </div>

      <div>
        <label className="block text-xs text-gray-400 mb-1">
          <Image className="w-3 h-3 inline mr-1" /> Изображения
        </label>
        {(form.images || []).length > 0 && (
          <div className="flex gap-2 flex-wrap mb-2">
            {form.images.map((img, i) => (
              <div key={i} className="relative group">
                <img src={img} alt="" className="h-20 w-auto rounded-lg border border-dark-border" />
                <button type="button" onClick={() => removeImage(i)}
                  className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-dark-bg border border-dark-border rounded-lg text-xs text-gray-300 hover:border-primary-500/50 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          {uploadingImages ? 'Загрузка...' : 'Загрузить изображения'}
          <input type="file" accept="image/*" multiple hidden onChange={handleImageUpload} disabled={uploadingImages} />
        </label>
      </div>

      <div>
        <label className="block text-xs text-gray-400 mb-1">
          <Paperclip className="w-3 h-3 inline mr-1" /> Приложенные файлы
        </label>
        <FileUpload
          files={form.attachments || []}
          onChange={(files) => setForm({...form, attachments: files})}
          maxFiles={5}
        />
      </div>

      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="px-4 py-2 text-gray-400 hover:text-white text-sm">Отмена</button>
        <button onClick={handleSubmit} className="px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm flex items-center gap-1">
          <Save className="w-4 h-4" /> Добавить
        </button>
      </div>
    </div>
  )
}

// Карточка задания в составе ДЗ/варианта
function TaskCard({ task, index, total, onEdit, onRemove, onMoveUp, onMoveDown, isCustom, onToggleCode, onToggleFile }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className={`rounded-lg border transition-all ${isCustom ? 'border-primary-500/30 bg-primary-500/5' : 'border-dark-border/50 bg-dark-bg'}`}>
      <div className="flex items-center gap-2 p-3 cursor-pointer" onClick={() => setExpanded(!expanded)}>
        <button onClick={(e) => { e.stopPropagation(); onMoveUp(index) }} disabled={index === 0}
          className="p-1 text-gray-500 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed">
          <ChevronUp className="w-4 h-4" />
        </button>
        <button onClick={(e) => { e.stopPropagation(); onMoveDown(index) }} disabled={index === total - 1}
          className="p-1 text-gray-500 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed">
          <ChevronDown className="w-4 h-4" />
        </button>
        <span className="text-xs text-gray-500 font-mono w-6 text-center">{index + 1}</span>
        {!isCustom && <span className="px-1.5 py-0.5 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{task.id}</span>}
        <span className="px-2 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">№{task.number >= 19 && task.number <= 21 ? '19-21' : task.number}</span>
        {task.answer_table_rows > 0 && (
          <span className="px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs rounded flex items-center gap-1">
            <Table className="w-3 h-3" /> {task.answer_table_rows}×2
          </span>
        )}
        <span className="text-sm text-white flex-1 truncate">{task.title}</span>
        {task.is_code_task ? (
          <button onClick={(e) => { e.stopPropagation(); onToggleCode?.(index) }}
            title="Ученик прикладывает код"
            className="px-1.5 py-0.5 rounded text-xs flex items-center gap-0.5 bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors">
            <Code className="w-3 h-3" />Код
          </button>
        ) : (
          <button onClick={(e) => { e.stopPropagation(); onToggleCode?.(index) }}
            title="Включить: ученик прикладывает код"
            className="px-1.5 py-0.5 rounded text-xs flex items-center gap-0.5 bg-dark-bg text-gray-500 hover:text-gray-300 hover:border-primary-500/40 border border-transparent transition-colors">
            <Code className="w-3 h-3" />Код
          </button>
        )}
        {task.is_file_task ? (
          <button onClick={(e) => { e.stopPropagation(); onToggleFile?.(index) }}
            title="Ученик прикладывает свой файл"
            className="px-1.5 py-0.5 rounded text-xs flex items-center gap-0.5 bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 transition-colors">
            <Paperclip className="w-3 h-3" />Файл
          </button>
        ) : (
          <button onClick={(e) => { e.stopPropagation(); onToggleFile?.(index) }}
            title="Включить: ученик прикладывает свой файл"
            className="px-1.5 py-0.5 rounded text-xs flex items-center gap-0.5 bg-dark-bg text-gray-500 hover:text-gray-300 hover:border-primary-500/40 border border-transparent transition-colors">
            <Paperclip className="w-3 h-3" />Файл
          </button>
        )}
        {isCustom && <span className="px-2 py-0.5 bg-yellow-500/20 text-yellow-400 text-xs rounded">Своё</span>}
        <button onClick={(e) => { e.stopPropagation(); onEdit(index) }} className="p-1 text-gray-400 hover:text-white">
          <Edit className="w-4 h-4" />
        </button>
        <button onClick={(e) => { e.stopPropagation(); onRemove(index) }} className="p-1 text-gray-400 hover:text-red-400">
          <Trash2 className="w-4 h-4" />
        </button>
        {expanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
      </div>

      {expanded && task.description && (
        <div className="px-3 pb-3 border-t border-dark-border/50 pt-2">
          <div className="prose prose-invert prose-sm max-w-none text-gray-300 max-h-64 overflow-y-auto">
            <MarkdownRenderer content={task.description} />
          </div>
        </div>
      )}
    </div>
  )
}

// Базовый компонент для создания/редактирования пресета
// taskOrder — единый массив порядка: [{type:'catalog', id:N}, {type:'custom', data:{...}}]
function PresetEditor({ type, preset, onSave, onCancel }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(preset?.name || '')
  const [description, setDescription] = useState(preset?.description || '')
  const [showTaskPicker, setShowTaskPicker] = useState(false)
  const [showInlineForm, setShowInlineForm] = useState(false)
  const [editingIndex, setEditingIndex] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterNumber, setFilterNumber] = useState(null)
  const [tempSelected, setTempSelected] = useState([])
  const [insertAt, setInsertAt] = useState(null)
  // Домашки приватны по умолчанию, варианты — публичны
  const [isPrivate, setIsPrivate] = useState(preset?.is_private ?? type === 'homework')

  // Инициализируем единый порядок из пресета
  const initTaskOrder = () => {
    if (!preset) return []
    const order = []
    const ct = preset.custom_tasks || []
    const ctIds = preset.custom_task_ids || [] // Для вариантов: ID кастомных заданий
    const orderData = preset.task_order // Для домашек: чередующийся порядок

    if (orderData && orderData.length > 0) {
      // Домашки: task_order содержит положительные (каталог) и отрицательные (кастом)
      orderData.forEach(id => {
        if (id > 0) {
          order.push({ type: 'catalog', id })
        } else {
          const ci = -id - 1
          if (ct[ci]) order.push({ type: 'custom', data: ct[ci] })
        }
      })
    } else {
      // Варианты: task_ids содержит все ID (каталог+кастом) в порядке
      const ids = preset.task_ids || []
      ids.forEach(id => {
        if (ctIds.includes(id)) {
          // Это кастомное задание — найти данные
          const customData = ct.find((_, i) => {
            // Находим по позиции среди кастомных
            const idxInCustoms = ctIds.indexOf(id)
            return idxInCustoms >= 0
          })
          // Находим данные кастомного задания по индексу
          const idxInCustoms = ctIds.indexOf(id)
          if (idxInCustoms >= 0 && ct[idxInCustoms]) {
            order.push({ type: 'custom', data: ct[idxInCustoms] })
          } else {
            order.push({ type: 'catalog', id })
          }
        } else {
          order.push({ type: 'catalog', id })
        }
      })
    }
    return order
  }
  const [taskOrder, setTaskOrder] = useState(initTaskOrder)

  // Загружаем задания из каталога
  const { data: catalogTasks } = useQuery({
    queryKey: ['teacherCatalogTasks'],
    queryFn: () => teacherTasksApi.getAll({ limit: 200 }).then(res => res.data),
  })

  const allTasks = catalogTasks || []
  const filteredCatalog = allTasks.filter(t => {
    if (filterNumber && t.number !== filterNumber) return false
    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      if (!t.title.toLowerCase().includes(q) && !t.topic.toLowerCase().includes(q)) return false
    }
    return true
  }).sort((a, b) => a.id - b.id)

  // Отображаемые задания с полными данными из каталога
  const displayTasks = taskOrder.map((item, i) => {
    if (item.type === 'catalog') {
      const t = allTasks.find(x => x.id === item.id)
      return t ? { ...t, _isCustom: false, _index: i } : null
    } else {
      return { ...item.data, id: `custom_${i}`, _isCustom: true, _index: i }
    }
  }).filter(Boolean)

  // IDs каталога которые уже добавлены
  const addedCatalogIds = taskOrder.filter(i => i.type === 'catalog').map(i => i.id)

  // Переключение выбора в пикере
  const toggleTempSelect = (taskId) => {
    setTempSelected(prev =>
      prev.includes(taskId) ? prev.filter(id => id !== taskId) : [...prev, taskId]
    )
  }

  const selectAllVisible = () => {
    const visibleIds = filteredCatalog.map(t => t.id).filter(id => !addedCatalogIds.includes(id))
    setTempSelected(visibleIds)
  }

  // Добавить выбранные из каталога в конец
  const addSelected = () => {
    const newItems = tempSelected.filter(id => !addedCatalogIds.includes(id)).map(id => ({ type: 'catalog', id }))
    if (newItems.length > 0) {
      setTaskOrder(prev => [...prev, ...newItems])
      toast.success(`Добавлено ${newItems.length} заданий`)
    }
    setTempSelected([])
  }

  // Перемещение задания
  const moveTask = (fromIndex, toIndex) => {
    setTaskOrder(prev => {
      const newOrder = [...prev]
      const [moved] = newOrder.splice(fromIndex, 1)
      newOrder.splice(toIndex, 0, moved)
      return newOrder
    })
  }

  const handleAddInline = (taskData) => {
    const cleanData = {
      number: taskData.number || 1,
      title: taskData.title || '',
      description: taskData.description || '',
      task_type: taskData.task_type || 'short_answer',
      difficulty: taskData.difficulty || 'easy',
      topic: taskData.topic || '',
      max_score: taskData.max_score || 1,
      correct_answers: taskData.correct_answers || [],
      is_code_task: taskData.is_code_task || false,
      is_file_task: taskData.is_file_task || false,
      images: taskData.images || [],
      attachments: taskData.attachments || [],
      answer_table_rows: taskData.answer_table_rows || 0,
    }

    if (editingIndex !== null) {
      // Редактируем существующее задание
      setTaskOrder(prev => {
        const updated = [...prev]
        updated[editingIndex] = { type: 'custom', data: cleanData }
        return updated
      })
    } else {
      // Добавляем новое
      const pos = insertAt !== null ? insertAt : taskOrder.length
      setTaskOrder(prev => {
        const updated = [...prev]
        updated.splice(pos, 0, { type: 'custom', data: cleanData })
        return updated
      })
    }
    setShowInlineForm(false)
    setEditingIndex(null)
    setInsertAt(null)
  }

  const handleRemove = (index) => {
    setTaskOrder(prev => prev.filter((_, i) => i !== index))
  }

  const handleEdit = (index) => {
    if (taskOrder[index]?.type === 'catalog') {
      toast.info('Для редактирования задания из каталога перейдите в управление заданиями')
      return
    }
    setEditingIndex(index)
    setShowInlineForm(true)
  }

  // Быстрые переключатели «ученик прикладывает код / файл»
  const toggleTaskFlag = (index, flag) => {
    const item = taskOrder[index]
    if (!item) return
    if (item.type === 'catalog') {
      const t = allTasks.find(x => x.id === item.id)
      if (!t) return
      const patch = { [flag]: !t[flag] }
      teacherTasksApi.update(item.id, patch)
        .then(() => { queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success('Настройка обновлена в базе заданий') })
        .catch(() => toast.error('Ошибка обновления — задание может принадлежать другому преподавателю'))
    } else {
      setTaskOrder(prev => {
        const updated = [...prev]
        updated[index] = { ...item, data: { ...item.data, [flag]: !item.data[flag] } }
        return updated
      })
    }
  }
  const toggleCode = (index) => toggleTaskFlag(index, 'is_code_task')
  const toggleFile = (index) => toggleTaskFlag(index, 'is_file_task')

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Введите название')
      return
    }
    if (taskOrder.length === 0) {
      toast.error('Добавьте хотя бы одно задание')
      return
    }

    // Единый порядок: положительные = catalog ID, отрицательные = -(index+1) для custom
    const taskOrderIds = taskOrder.map(i => {
      if (i.type === 'catalog') return i.id
      // custom: находим индекс этого custom в массиве customs
      const customIdx = taskOrder.filter(x => x.type === 'custom').indexOf(i)
      return -(customIdx + 1)
    })
    const customs = taskOrder.filter(i => i.type === 'custom').map(i => i.data)

    const data = {
      name: name.trim(),
      description: description.trim() || null,
      task_ids: taskOrderIds,
      task_order: taskOrderIds,
      custom_tasks: customs.length > 0 ? customs : null,
      is_private: isPrivate,
    }

    try {
      if (preset?.id) {
        if (type === 'homework') {
          await teacherPresetsApi.updateHomeworkPreset(preset.id, data)
        } else {
          await teacherPresetsApi.updateVariantPreset(preset.id, data)
        }
        toast.success('Пресет обновлён')
      } else {
        if (type === 'homework') {
          await teacherPresetsApi.createHomeworkPreset(data)
        } else {
          await teacherPresetsApi.createVariantPreset(data)
        }
        toast.success('Пресет создан')
      }
      queryClient.invalidateQueries([type === 'homework' ? 'homeworkPresets' : 'variantPresets'])
      onSave?.()
    } catch {
      toast.error('Ошибка сохранения')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">
          {preset ? 'Редактирование' : 'Новый'} {type === 'homework' ? 'домашки' : 'варианта'}
        </h3>
        <button onClick={onCancel} className="text-gray-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Название и описание */}
      <div className="space-y-3">
        <div>
          <label className="block text-sm font-medium text-gray-400 mb-1">Название *</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)}
            placeholder={type === 'homework' ? 'Домашняя работа №1' : 'Вариант ЕГЭ №1'}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-400 mb-1">Описание</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="Описание задания..."
            rows={2}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={isPrivate}
            disabled={
              (type === 'homework' && !!preset?.id && preset.is_private === false) ||
              (type === 'variant' && !!preset?.id && !preset.is_owner)
            }
            onChange={(e) => setIsPrivate(e.target.checked)}
            className="rounded" />
          <span className="text-sm text-gray-400">
            {type === 'homework' ? 'Приватная (только я могу выдавать)' : 'Приватный (виден только мне)'}
          </span>
          {type === 'homework' && !!preset?.id && preset.is_private === false && (
            <span className="text-xs text-gray-500">— публичный пресет нельзя сделать приватным</span>
          )}
          {type === 'variant' && !!preset?.id && !preset.is_owner && (
            <span className="text-xs text-gray-500">— приватность может менять только владелец</span>
          )}
        </label>
      </div>

      {/* Список заданий */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <label className="text-sm font-medium text-gray-400">
            Состав ({taskOrder.length} заданий)
          </label>
          <div className="flex gap-2">
            <button onClick={() => { setShowTaskPicker(!showTaskPicker); setShowInlineForm(false) }}
              className="flex items-center gap-1 px-3 py-1.5 bg-primary-500/20 text-primary-400 rounded-lg text-xs hover:bg-primary-500/30">
              <BookOpen className="w-3 h-3" /> Из каталога
            </button>
            <button onClick={() => { setShowInlineForm(!showInlineForm); setShowTaskPicker(false); setEditingIndex(null) }}
              className="flex items-center gap-1 px-3 py-1.5 bg-dark-bg text-gray-400 rounded-lg text-xs hover:text-white">
              <Plus className="w-3 h-3" /> Своё задание
            </button>
          </div>
        </div>

        {/* Форма добавления из каталога */}
        {showTaskPicker && (
          <div className="mb-4 p-4 bg-dark-surface rounded-xl border border-dark-border/50">
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-gray-400" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по названию или теме..."
                className="flex-1 bg-dark-bg border border-dark-border rounded-lg px-3 py-1.5 text-white text-sm placeholder-gray-500" />
              <select value={filterNumber || ''} onChange={(e) => setFilterNumber(e.target.value ? parseInt(e.target.value) : null)}
                className="bg-dark-bg border border-dark-border rounded-lg px-3 py-1.5 text-white text-sm">
                <option value="">Все №</option>
                                {(() => {
                  const nums = []
                  for (let i = 1; i <= 27; i++) {
                    if (i >= 19 && i <= 21) {
                      if (i === 19) nums.push({value: 19, label: '19-21'})
                      continue
                    }
                    nums.push({value: i, label: String(i)})
                  }
                  return nums.map(n => (
                    <option key={n.value} value={n.value}>{n.label}</option>
                  ))
                })()}
              </select>
            </div>

            {/* Кнопки действий */}
            <div className="flex items-center justify-between mb-2">
              <div className="flex gap-2">
                <button onClick={selectAllVisible} className="text-xs text-primary-400 hover:text-primary-300">
                  Выбрать все видимые
                </button>
                {tempSelected.length > 0 && (
                  <button onClick={() => setTempSelected([])} className="text-xs text-gray-500 hover:text-gray-400">
                    Снять выделение
                  </button>
                )}
              </div>
              {tempSelected.length > 0 && (
                <button onClick={addSelected}
                  className="flex items-center gap-1 px-3 py-1.5 bg-primary-500 text-white rounded-lg text-xs hover:bg-primary-600">
                  <Plus className="w-3 h-3" /> Добавить ({tempSelected.length})
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1">
              {filteredCatalog.map(task => {
                const isAlreadyAdded = addedCatalogIds.includes(task.id)
                const isSelected = tempSelected.includes(task.id)
                return (
                  <div key={task.id}
                    onClick={() => !isAlreadyAdded && toggleTempSelect(task.id)}
                    className={`flex items-center gap-2 p-2 rounded cursor-pointer transition-colors ${
                      isAlreadyAdded
                        ? 'bg-green-500/10 text-green-400 opacity-60'
                        : isSelected
                          ? 'bg-primary-500/20 text-primary-400 border border-primary-500/30'
                          : 'hover:bg-dark-bg text-gray-300 border border-transparent'
                    }`}>
                    <input type="checkbox" checked={isSelected || isAlreadyAdded}
                      onChange={() => !isAlreadyAdded && toggleTempSelect(task.id)}
                      disabled={isAlreadyAdded}
                      className="rounded" />
                    <span className="text-xs text-gray-500 font-mono w-8">#{task.id}</span>
                    <span className="px-1.5 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">№{task.number >= 19 && task.number <= 21 ? '19-21' : task.number}</span>
                    <span className="text-sm flex-1 truncate">{task.title}</span>
                    {isAlreadyAdded && <Check className="w-4 h-4 text-green-500" />}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Форма добавления своего задания */}
        {showInlineForm && (
          <div className="mb-4">
            {editingIndex === null && (
              <div className="mb-2">
                <label className="text-xs text-gray-400 mb-1 block">Вставить после:</label>
                <select value={insertAt ?? ''}
                  onChange={(e) => setInsertAt(e.target.value === '' ? null : parseInt(e.target.value))}
                  className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm">
                  <option value="">В конец</option>
                  {displayTasks.map((t, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}. {t._isCustom ? t.title : `#${t.id} ${t.title}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <InlineTaskForm
              task={editingIndex !== null && taskOrder[editingIndex]?.type === 'custom'
                ? taskOrder[editingIndex].data
                : null}
              onSave={handleAddInline}
              onCancel={() => { setShowInlineForm(false); setEditingIndex(null) }}
            />
          </div>
        )}

        {/* Список выбранных заданий */}
        {displayTasks.length === 0 ? (
          <div className="text-center py-8 text-gray-500 text-sm">
            Добавьте задания из каталога или создайте свои
          </div>
        ) : (
          <div className="space-y-2">
            {displayTasks.map((task, index) => (
              <TaskCard
                key={task.id || index}
                task={task}
                index={index}
                total={displayTasks.length}
                isCustom={task._isCustom}
                onEdit={handleEdit}
                onRemove={handleRemove}
                onMoveUp={(idx) => moveTask(idx, idx - 1)}
                onMoveDown={(idx) => moveTask(idx, idx + 1)}
                onToggleCode={toggleCode}
                onToggleFile={toggleFile}
              />
            ))}
          </div>
        )}
      </div>

      {/* Кнопки */}
      <div className="flex gap-3 pt-2">
        <button onClick={onCancel}
          className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">
          Отмена
        </button>
        <button onClick={handleSave}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors">
          <Save className="w-4 h-4" />
          {preset ? 'Сохранить' : 'Создать пресет'}
        </button>
      </div>
    </div>
  )
}

// Компонент импорта JSON
function JsonImportModal({ title, template, onImport, onClose, forcePrompt, flat }) {
  const isPrompt = forcePrompt !== undefined ? forcePrompt
    : (template.includes('{НОМЕР_ЗАДАНИЯ}') || template.includes('{НАЗВАНИЕ_ВАРИАНТА}') || template.includes('{ТЕМА_ИЛИ_НОМЕРА_ЗАДАНИЙ}'))
  const [json, setJson] = useState('')
  const [error, setError] = useState('')
  const [uploads, setUploads] = useState([])
  const [uploading, setUploading] = useState('')
  const [toCatalog, setToCatalog] = useState(false)

  // Промпт для нейросети (пользователь сам заменяет плейсхолдер на номер)
  const promptText = template

  const copyText = (text, msg) => {
    navigator.clipboard.writeText(text)
      .then(() => toast.success(msg || 'Скопировано'))
      .catch(() => toast.error('Не удалось скопировать'))
  }

  // Копируем готовый для JSON фрагмент: картинка — путь в кавычках, документ — объект {filename, path, size}
  const copyUploadPath = (u) => {
    if (!u.path) return
    if (u.kind === 'image') {
      copyText(JSON.stringify(u.path), 'Скопировано с кавычками — вставьте в images')
    } else {
      const obj = { filename: u.filename || 'file', path: u.path }
      if (u.size) obj.size = u.size
      copyText(JSON.stringify(obj), 'Скопирован объект — вставьте в attachments')
    }
  }

  const copyPrompt = () => {
    copyText(promptText, 'Промпт скопирован — вставьте его в нейросеть')
  }

  const handleUpload = async (e, kind) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(kind)
    try {
      const uploaded = []
      for (const file of files) {
        const res = kind === 'image' ? await uploadsApi.uploadImage(file) : await uploadsApi.uploadDocument(file)
        const data = res.data || {}
        uploaded.push({ filename: data.filename || file.name, path: data.path || data.url || '', kind, size: data.size })
      }
      setUploads(prev => [...prev, ...uploaded])
      toast.success(`Загружено файлов: ${uploaded.length} — пути можно вставлять в JSON`)
    } catch {
      toast.error('Ошибка загрузки файла')
    } finally {
      setUploading('')
      e.target.value = ''
    }
  }

  const handleImport = () => {
    try {
      const data = JSON.parse(json)
      let list
      if (Array.isArray(data)) {
        list = data
      } else if (data && typeof data === 'object') {
        // Нейросеть могла вернуть один объект — оборачиваем в массив
        list = [data]
      } else {
        throw new Error('JSON должен быть объектом или массивом объектов')
      }
      if (list.length === 0) {
        throw new Error('Массив пуст — добавьте хотя бы один объект')
      }
      if (toCatalog && !flat) {
        // Переносим задания из custom_tasks в tasks — они попадут и в пресет, и в общую базу
        list = list.map(p => ({
          ...p,
          tasks: [...(p.tasks || []), ...(p.custom_tasks || [])],
          custom_tasks: null,
          task_order: null,
        }))
      }
      if (flat) {
        // Импорт в базу заданий: берём либо плоский массив заданий, либо tasks из объекта-пресета
        list = list.flatMap(p => Array.isArray(p) ? p : ((p && p.tasks && p.tasks.length ? p.tasks : [p])))
      }
      onImport(list)
    } catch (e) {
      const msg = (e && e.message) || 'Неверный JSON'
      const hint = /string|token|Unexpected|number|quote/i.test(msg)
        ? ' Проверьте кавычки: пути в images/attachments должны быть в двойных кавычках, например "images": ["/uploads/images/..."]'
        : ''
      setError(msg + hint)
    }
  }

  return (
    <div className="card border-primary-500/30">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="space-y-3">
        {isPrompt ? (
          <>
            {/* Как это работает */}
            <div className="bg-dark-surface rounded-lg border border-dark-border p-3 text-xs text-gray-400 space-y-1">
              <p className="font-medium text-gray-300">Как это работает:</p>
              {flat ? (
                <ol className="list-decimal pl-4 space-y-0.5">
                  <li>Замените плейсхолдер в тексте промпта на то, что нужно (например «задания 25-27» или «тема: системы счисления»).</li>
                  <li>Нажмите «Копировать промпт» и отправьте его нейросети (ChatGPT, Claude и т.п.) — она сама определит баллы, типы ответов и решит задачи.</li>
                  <li>Нейросеть вернёт JSON-массив заданий — все они попадут <b className="text-gray-300">в общую базу заданий (каталог)</b>.</li>
                  <li>Вставьте полученный JSON в поле ниже и нажмите «Импортировать».</li>
                </ol>
              ) : (
                <ol className="list-decimal pl-4 space-y-0.5">
                  <li>Замените плейсхолдер в тексте промпта на нужный номер (например «Задание 8. Часть 1» или «Вариант 15»).</li>
                  <li>Нажмите «Копировать промпт» и отправьте его нейросети (ChatGPT, Claude и т.п.) — она сама определит баллы, типы ответов, форматы таблиц и решит задачи.</li>
                  <li>Задания можно класть в две секции: <b className="text-gray-300">tasks</b> — попадут и в пресет, и в общую базу заданий; <b className="text-gray-300">custom_tasks</b> — только в пресет.</li>
                  <li>Вставьте полученный от нейросети JSON в поле ниже и нажмите «Импортировать».</li>
                </ol>
              )}
            </div>

            {/* Промпт */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm text-gray-400">Промпт для нейросети (замените плейсхолдер):</p>
                <button onClick={copyPrompt}
                  className="text-xs px-2 py-1 bg-primary-500/20 text-primary-400 border border-primary-500/30 rounded-lg hover:bg-primary-500/30 transition-colors">
                  Копировать промпт
                </button>
              </div>
              <pre className="text-xs text-gray-400 bg-dark-bg rounded-lg p-3 overflow-x-auto max-h-64 border border-dark-border whitespace-pre-wrap">
                {promptText}
              </pre>
            </div>
          </>
        ) : (
          <div>
            <p className="text-sm text-gray-400 mb-2">Шаблон JSON:</p>
            <pre className="text-xs text-gray-500 bg-dark-bg rounded-lg p-3 overflow-x-auto max-h-48 border border-dark-border">
              {template}
            </pre>
          </div>
        )}

        {/* Загрузка файлов — пути можно вставлять в JSON */}
        <div className="bg-dark-surface rounded-lg border border-dark-border p-3 space-y-2">
          <p className="text-xs font-medium text-gray-300 flex items-center gap-1">
            <Upload className="w-3.5 h-3.5" /> Файлы для вставки в JSON
          </p>
          <div className="flex gap-2 flex-wrap">
            <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 bg-dark-bg border border-dark-border rounded-lg text-xs cursor-pointer hover:border-primary-500/50 transition-colors ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
              <Image className="w-3.5 h-3.5 text-purple-400" />
              {uploading === 'image' ? 'Загрузка...' : 'Загрузить изображения'}
              <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUpload(e, 'image')} />
            </label>
            <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 bg-dark-bg border border-dark-border rounded-lg text-xs cursor-pointer hover:border-primary-500/50 transition-colors ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
              <Paperclip className="w-3.5 h-3.5 text-primary-400" />
              {uploading === 'document' ? 'Загрузка...' : 'Загрузить документы'}
              <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.xlsm,.xlsb,.ppt,.pptx,.ods,.odt,.csv,.txt,.rtf,.zip,.rar,.7z" multiple hidden onChange={(e) => handleUpload(e, 'document')} />
            </label>
          </div>
          {uploads.length > 0 && (
            <div className="space-y-1">
              {uploads.map((u, i) => (
                <div key={i} className="flex items-center gap-2 text-[11px] font-mono text-gray-400 bg-dark-bg rounded px-2 py-1 border border-dark-border/50">
                  <span className="text-gray-500 flex-shrink-0">{u.kind === 'image' ? '🖼' : '📄'}</span>
                  <code className="flex-1 truncate">{u.path}</code>
                  <button onClick={() => copyUploadPath(u)} className="p-0.5 text-gray-500 hover:text-primary-400" title="Копировать с кавычками (для вставки в JSON)">
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-gray-500 leading-relaxed">
            Кнопка «Копировать» сразу добавляет кавычки — вставляйте без изменений: картинка — <code className="text-gray-400">"images": ["/uploads/images/..."]</code>, документ — <code className="text-gray-400">"attachments": [{"{"}"filename": "...", "path": "/uploads/documents/..."{"}"}]</code>
          </p>
        </div>

        {/* JSON от нейросети / вставка */}
        <div>
          <p className="text-sm text-gray-400 mb-1">{isPrompt ? 'JSON от нейросети:' : 'Вставьте JSON:'}</p>
          <textarea value={json} onChange={(e) => { setJson(e.target.value); setError('') }}
            rows={10} placeholder={flat ? '[{ "number": 25, "title": "Задание 25", "description": "...", "is_code_task": false }]' : '{ "name": "Задание 8. Часть 1", "tasks": [...], "custom_tasks": [...] }'}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white font-mono text-xs" />
        </div>

        {!flat && (
          <label className="flex items-center gap-2 cursor-pointer text-xs text-gray-400">
            <input type="checkbox" checked={toCatalog} onChange={(e) => setToCatalog(e.target.checked)} className="rounded" />
            Также создать задания в общей базе заданий (каталог)
            {toCatalog && <span className="text-gray-500">— задания из custom_tasks будут перемещены в tasks</span>}
          </label>
        )}

        {error && <p className="text-red-400 text-sm">{error}</p>}

        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className="px-4 py-2 text-gray-400 hover:text-white text-sm">Отмена</button>
          <button onClick={handleImport} className="px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm">
            Импортировать
          </button>
        </div>
      </div>
    </div>
  )
}

// Вкладка "База заданий"
function TaskBankTab() {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [editingTask, setEditingTask] = useState(null)
  const [showJsonImport, setShowJsonImport] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterNumber, setFilterNumber] = useState(null)
  const [filterTopic, setFilterTopic] = useState('')
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(null)

  const { data: tasks, isLoading } = useQuery({
    queryKey: ['teacherCatalogTasks'],
    queryFn: () => teacherTasksApi.getAll({ limit: 200 }).then(res => res.data),
  })

  const { data: topics } = useQuery({
    queryKey: ['topics'],
    queryFn: async () => {
      const res = await teacherTasksApi.getAll({ limit: 200 })
      const unique = [...new Set(res.data.map(t => t.topic))].sort()
      return unique
    },
  })

  const createMutation = useMutation({
    mutationFn: (data) => teacherTasksApi.create(data),
    onSuccess: () => { queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success('Задание создано'); setShowForm(false) },
    onError: () => toast.error('Ошибка создания'),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => teacherTasksApi.update(id, data),
    onSuccess: () => { queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success('Задание обновлено'); setShowForm(false); setEditingTask(null) },
    onError: () => toast.error('Ошибка обновления'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => teacherTasksApi.delete(id),
    onSuccess: () => { queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success('Задание удалено') },
    onError: () => toast.error('Ошибка удаления'),
  })

  const bulkCreateMutation = useMutation({
    mutationFn: (data) => teacherTasksApi.bulkCreate(data),
    onSuccess: (res) => { queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success(`Создано ${res.data.created} заданий`); setShowJsonImport(false) },
    onError: () => toast.error('Ошибка импорта'),
  })

  const catalogImportPrompt = `Ты — методист по информатике и эксперт ЕГЭ. Твоя задача — помочь пользователю составить задания для общей базы заданий (каталога) платформы.
Сначала запроси у пользователя условия задач, затем правильные ответы на них по порядку, затем список вопросов на которые должен ответить пользователь (он ответит либо для каждого задания, либо диапазонами):
Номер задания (число от 1 до 27, может различаться).
Тема (выбери из списка ниже или уточни у пользователя, если он хочет другую).
Title задания, если не предоставлен, сгенерируй сам (Формируй заголовок (title) задачи как краткую фразу, отражающую суть вопроса и содержащую ключевые числовые или текстовые параметры из условия (например, значения IP-адресов, маски, имена файлов, диапазоны чисел, строки и т.п.), чтобы по заголовку можно было мгновенно идентифицировать задачу без чтения полного описания.).
Сложность (easy, medium, hard) — если пользователь не укажет, предложи на основе номера (по контексту).
Полный текст условия (как в реальном ЕГЭ, с конкретными числами и данными). Если пользователь даёт готовые условия, используй их; если нет — составь сам, но предварительно уточни, какие параметры он хочет видеть.
Правильный ответ (или ответы) — в зависимости от типа задания (одиночный, таблица с несколькими числами, код и т.д.). Они будут предоставлены по порядку, если нет — реши задания сам или спроси.
Тип задания (short_answer, multiple_answers, code). Если это задание на программирование (is_code_task = true), уточни, нужен ли редактор кода.
Нужно ли прикреплять файлы ученику (is_file_task).
Есть ли изображения или вложения — если да, попроси указать пути к уже загруженным файлам.
После того как получишь все данные, сформируй JSON-массив строго по описанному ниже формату.
Не генерируй JSON до тех пор, пока не получишь ответы на все вопросы. Если пользователь пропускает какой-то пункт, уточни его повторно.
Формат JSON-объекта для одного задания:

json
{
  "number": 25,
  "title": "Задание 25",
  "description": "полный текст условия задачи",
  "task_type": "short_answer",
  "difficulty": "medium",
  "topic": "Обработка целочисленных данных. Поиск делителей",
  "max_score": 1,
  "correct_answers": ["12"],
  "answer_table_rows": 0,
  "is_code_task": false,
  "is_file_task": false,
  "images": [],
  "attachments": []
}
Обязательные правила:

Темы (укажи в topic; если не указано — подставлю автоматически по номеру):
1 — Анализ информационных моделей
2 — Таблицы истинности логических выражений
3 — Поиск и сортировка в базах данных
4 — Кодирование и декодирование данных. Условие Фано
5 — Анализ алгоритмов для исполнителей
6 — Циклические алгоритмы для Исполнителя
7 — Кодирование графической и звуковой информации
8 — Комбинаторика
9 — Обработка числовой информации в электронных таблицах
10 — Поиск слова в текстовом документе
11 — Вычисление количества информации
12 — Машина Тьюринга
13 — IP адреса и маски
14 — Позиционные системы счисления
15 — Истинность логического выражения
16 — Вычисление значения рекурсивной функции
17 — Обработка целочисленных данных. Проверка делимости
18 — Динамическое программирование в электронных таблицах
19-21 — Теория игр
22 — Многопоточные вычисления
23 — Динамическое программирование (количество программ)
24 — Обработка символьных строк
25 — Обработка целочисленных данных. Поиск делителей
26 — Обработка данных с помощью сортировки
27 — Анализ данных

Разбаловка и формат ответа (обязательно соблюдай при заполнении max_score, answer_table_rows и correct_answers):
Задания 1–18 и 22–25: max_score = 1, проверка «всё или ничего» — один ответ в correct_answers (массив из одного элемента). answer_table_rows = 0.
Задания 19–21: объедини в одну задачу с number = 19. В тексте условия сделай отбивки «Задание 19.», «Задание 20.», «Задание 21.». max_score = 3, таблица ответов из 3 строк (в 1-й и 3-й заполняется одна клетка, во 2-й — две). answer_table_rows = 3, correct_answers — массив из 6 элементов (по 2 на строку; пустые клетки — пустая строка).
Задание 26: max_score = 2, таблица 1 строка с двумя числами → answer_table_rows = 1, correct_answers = ["число1", "число2"].
Задание 27: max_score = 2, таблица 2 строки по два числа → answer_table_rows = 2, correct_answers = ["a1","a2","b1","b2"].
Задания 17, 18: одна строка с двумя столбцами → answer_table_rows = 1, correct_answers = ["первое", "второе"].
Для заданий 25: таблица до 10 строк по два столбца → answer_table_rows = 10 (заполняются не все строки), correct_answers — по 2 значения на строку, пустые клетки — пустая строка. Оценка: всё или ничего.
Тип задания (task_type):
short_answer — одиночный краткий ответ (число, слово).
multiple_answers — несколько чисел или таблица.
code — задание на программирование (поле is_code_task должно быть true).
Поля is_code_task и is_file_task: по умолчанию false. Если пользователь явно указал, что нужно писать код или прикреплять файл, установи в true.
Картинки и вложения: если нужны, укажи пути к уже загруженным файлам в images (массив строк-путей) и attachments (массив объектов {filename, path, size}). Если нет — оставь пустыми массивами.
Верни ТОЛЬКО валидный JSON-массив (без пояснений) после того, как получишь все ответы от пользователя.
Теперь начни диалог с пользователем. После получения всех данных сформируй итоговый JSON.`

  const filteredTasks = (tasks || []).filter(t => {
    if (filterNumber && t.number !== filterNumber) return false
    if (filterTopic && t.topic !== filterTopic) return false
    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      if (!t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q) && !t.topic.toLowerCase().includes(q)) return false
    }
    return true
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Банк заданий</h2>
          <p className="text-sm text-gray-400">{tasks?.length || 0} заданий в базе</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowJsonImport(true)}
            className="flex items-center gap-2 px-4 py-2 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg text-sm border border-dark-border">
            <FileText className="w-4 h-4" /> Импорт JSON
          </button>
          <button onClick={() => { setShowForm(true); setEditingTask(null) }}
            className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm">
            <Plus className="w-4 h-4" /> Добавить задание
          </button>
        </div>
      </div>

      {/* Фильтры */}
      <div className="card">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по названию, описанию или теме..."
                className="w-full bg-dark-bg border border-dark-border rounded-lg pl-9 pr-3 py-2 text-white text-sm placeholder-gray-500" />
            </div>
          </div>
          <div className="flex gap-2 flex-wrap sm:flex-nowrap">
            <select value={filterNumber || ''} onChange={(e) => setFilterNumber(e.target.value ? parseInt(e.target.value) : null)}
              className="bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm flex-1 sm:flex-none">
              <option value="">Все номера</option>
                            {(() => {
                  const nums = []
                  for (let i = 1; i <= 27; i++) {
                    if (i >= 19 && i <= 21) {
                      if (i === 19) nums.push({value: 19, label: '№19-21'})
                      continue
                    }
                    nums.push({value: i, label: '№' + i})
                  }
                  return nums.map(n => (
                    <option key={n.value} value={n.value}>{n.label}</option>
                  ))
                })()}
            </select>
            <select value={filterTopic} onChange={(e) => setFilterTopic(e.target.value)}
              className="bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm flex-1 sm:max-w-[260px] truncate">
              <option value="">Все темы</option>
              {topics?.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* JSON Import */}
      {showJsonImport && (
        <JsonImportModal
          title="Импорт заданий в базу"
          template={catalogImportPrompt}
          forcePrompt
          flat
          onImport={(data) => bulkCreateMutation.mutate(data)}
          onClose={() => setShowJsonImport(false)}
        />
      )}

      {/* Форма создания/редактирования */}
      {showForm && (
        <TaskForm
          task={editingTask}
          onSave={(data) => editingTask ? updateMutation.mutate({ id: editingTask.id, data }) : createMutation.mutate(data)}
          onCancel={() => { setShowForm(false); setEditingTask(null) }}
        />
      )}

      {/* Список заданий */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="card text-center py-12">
          <BookOpen className="w-12 h-12 text-gray-500 mx-auto mb-3" />
          <p className="text-gray-400">Заданий не найдено</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredTasks.map(task => (
            <div key={task.id} className="card">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
                  <span className="px-2 py-1 bg-primary-500/20 text-primary-400 text-xs rounded font-mono shrink-0">#{task.id}</span>
                  <span className="px-2 py-1 bg-dark-bg text-gray-400 text-xs rounded shrink-0">№{task.number >= 19 && task.number <= 21 ? '19-21' : task.number}</span>
                  {task.answer_table_rows > 0 && (
                    <span className="px-2 py-1 bg-blue-500/20 text-blue-400 text-xs rounded flex items-center gap-1 shrink-0">
                      <Table className="w-3 h-3" /> {task.answer_table_rows}×2
                    </span>
                  )}
                  <span className="text-white text-sm font-medium break-words">{task.title}</span>
                  {task.topic && <span className="text-xs text-gray-500">({task.topic})</span>}
                  {task.is_code_task && <Code className="w-4 h-4 text-green-400 shrink-0" title="Код" />}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50 w-full sm:w-auto">
                  <span className={`px-2 py-0.5 rounded text-xs ${
                    task.difficulty === 'easy' ? 'bg-green-500/20 text-green-400' :
                    task.difficulty === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                    'bg-red-500/20 text-red-400'
                  }`}>
                    {task.difficulty === 'easy' ? 'Легко' : task.difficulty === 'medium' ? 'Средне' : 'Сложно'}
                  </span>
                  <div className="flex gap-1">
                    <button onClick={() => { setEditingTask(task); setShowForm(true) }}
                      className="p-1.5 text-gray-400 hover:text-white rounded hover:bg-dark-bg" title="Редактировать">
                      <Edit className="w-4 h-4" />
                    </button>
                    <button onClick={() => setConfirmDeleteTask(task.id)}
                      className="p-1.5 text-gray-400 hover:text-red-400 rounded hover:bg-dark-bg" title="Удалить">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmDeleteTask && (
        <ConfirmDialog
          title="Удалить задание?"
          message="Задание будет удалено из каталога. Варианты, в которые оно входило, потеряют это задание."
          confirmText="Удалить"
          onConfirm={() => deleteMutation.mutate(confirmDeleteTask)}
          onClose={() => setConfirmDeleteTask(null)}
        />
      )}
    </div>
  )
}

// Форма создания/редактирования задания в базе
function TaskForm({ task, onSave, onCancel }) {
  const [form, setForm] = useState(task || {
    number: 1, title: '', description: '', task_type: 'short_answer',
    difficulty: 'easy', topic: '', max_score: 1, correct_answers: [''],
    is_code_task: false, is_file_task: false, test_cases: null, attachments: [], images: []
  })
  const [showPreview, setShowPreview] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const textareaRef = useRef(null)
  const imageInputRef = useRef(null)

  const handleInsertImage = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingImage(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const token = useAuthStore.getState().accessToken || useAuthStore.getState().token || ''
      const res = await fetch('/api/uploads/upload/image', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData,
      })
      if (!res.ok) throw new Error('Upload failed')
      const data = await res.json()

      // Вставляем markdown синтаксис в позицию курсора
      const textarea = textareaRef.current
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      const text = form.description
      const imageMarkdown = `\n![${file.name}](${data.path})\n`
      const newText = text.slice(0, start) + imageMarkdown + text.slice(end)
      setForm({...form, description: newText})

      toast.success('Изображение добавлено')
    } catch {
      toast.error('Ошибка загрузки изображения')
    } finally {
      setUploadingImage(false)
      if (imageInputRef.current) imageInputRef.current.value = ''
    }
  }

  const handleSubmit = () => {
    if (!form.title || !form.description) {
      toast.error('Заполните название и описание')
      return
    }
    const answers = form.answer_table_rows > 0
      ? form.correct_answers
      : form.correct_answers.filter(a => a.trim())
    onSave({
      ...form,
      correct_answers: answers,
    })
  }

  return (
    <div className="card border-primary-500/30">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">{task ? 'Редактирование' : 'Новое'} задание</h3>
        <button onClick={onCancel} className="text-gray-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">№ варианта</label>
            <input type="number" value={form.number} min={1} max={27}
              onChange={(e) => setForm({...form, number: parseInt(e.target.value) || 1})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Баллы</label>
            <input type="number" value={form.max_score} min={1} max={5}
              onChange={(e) => setForm({...form, max_score: parseInt(e.target.value) || 1})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Тип</label>
            <select value={form.task_type} onChange={(e) => setForm({...form, task_type: e.target.value})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm">
              <option value="short_answer">Один ответ</option>
              <option value="multiple_answers">Несколько ответов</option>
              <option value="code">Код</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Сложность</label>
            <select value={form.difficulty} onChange={(e) => setForm({...form, difficulty: e.target.value})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm">
              <option value="easy">Лёгкое</option>
              <option value="medium">Среднее</option>
              <option value="hard">Сложное</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1">Название</label>
          <input value={form.title} onChange={(e) => setForm({...form, title: e.target.value})}
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
        </div>

        {/* Описание с Markdown */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs text-gray-400">Описание / условие (Markdown + LaTeX)</label>
            <div className="flex items-center gap-2">
              <input ref={imageInputRef} type="file" accept="image/*" onChange={handleInsertImage} className="hidden" />
              <button type="button" onClick={() => imageInputRef.current?.click()} disabled={uploadingImage}
                className="text-xs text-gray-400 hover:text-white flex items-center gap-1">
                {uploadingImage ? (
                  <div className="w-3 h-3 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
                ) : (
                  <Image className="w-3 h-3" />
                )}
                {uploadingImage ? 'Загрузка...' : 'Вставить картинку'}
              </button>
              <button type="button" onClick={() => setShowPreview(!showPreview)}
                className="text-xs text-primary-400 hover:text-primary-300">
                {showPreview ? 'Редактировать' : 'Предпросмотр'}
              </button>
            </div>
          </div>
          {showPreview ? (
            <div className="bg-dark-bg border border-dark-border rounded-lg px-4 py-3 min-h-[120px]">
              <MarkdownRenderer content={form.description} />
            </div>
          ) : (
            <div className="space-y-2">
              <textarea ref={textareaRef} value={form.description} onChange={(e) => setForm({...form, description: e.target.value})}
                rows={6} className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm font-mono"
                placeholder="Текст задания...&#10;&#10;Поддерживается Markdown: **жирный**, *курсив*, `код`&#10;Таблицы | LaTeX: $x^2$ или $$\sum_{i=1}^{n} i$$" />
              <p className="text-xs text-gray-500">
                **жирный** · *курсив* · `код` · таблицы · LaTeX ($x^2$) · ![картинки](url)
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Тема</label>
            <input value={form.topic} onChange={(e) => setForm({...form, topic: e.target.value})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Кол-во строк таблицы ответов (0 = обычный ввод)</label>
            <input type="number" value={form.answer_table_rows || 0} min={0} max={20}
              onChange={(e) => {
                const rows = parseInt(e.target.value) || 0
                const newAnswers = rows > 0
                  ? Array.from({ length: rows * 2 }, (_, i) => form.correct_answers[i] || '')
                  : form.correct_answers.filter(a => a.trim())
                setForm({...form, answer_table_rows: rows, correct_answers: newAnswers})
              }}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-gray-400 mb-1">Правильные ответы{form.answer_table_rows > 0 ? ' (таблица)' : ' (через запятую)'}</label>
          {form.answer_table_rows > 0 ? (
            <AnswerTable
              rows={form.answer_table_rows}
              values={(() => {
                const flat = form.correct_answers
                return Array.from({ length: form.answer_table_rows }, (_, r) => [flat[r * 2] || '', flat[r * 2 + 1] || ''])
              })()}
              onChange={(data) => setForm({...form, correct_answers: data.flat()})}
            />
          ) : (
            <input value={form.correct_answers.join(', ')}
              onChange={(e) => setForm({...form, correct_answers: e.target.value.split(',').map(s => s.trim())})}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white text-sm" />
          )}
        </div>

        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-400">
            <input type="checkbox" checked={form.is_code_task}
              onChange={(e) => setForm({...form, is_code_task: e.target.checked})}
              className="rounded" />
            Задание с кодом
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-400">
            <input type="checkbox" checked={form.is_file_task}
              onChange={(e) => setForm({...form, is_file_task: e.target.checked})}
              className="rounded" />
            Требуется файл
          </label>
        </div>

        {/* Файлы задания */}
        <div>
          <label className="block text-xs text-gray-400 mb-1">
            <Paperclip className="w-3 h-3 inline mr-1" />
            Приложенные файлы (ходят с заданием)
          </label>
          <FileUpload
            files={form.attachments || []}
            onChange={(files) => setForm({...form, attachments: files})}
            maxFiles={10}
          />
        </div>

      </div>

      <div className="flex gap-2 justify-end mt-4">
        <button onClick={onCancel} className="px-4 py-2 text-gray-400 hover:text-white text-sm">Отмена</button>
        <button onClick={handleSubmit} className="px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm flex items-center gap-1">
          <Save className="w-4 h-4" /> {task ? 'Сохранить' : 'Создать'}
        </button>
      </div>
    </div>
  )
}

// Редактор пресета занятия (название + описание + файлы)
function LessonPresetEditor({ preset, onSave, onCancel }) {
  const isEdit = !!preset
  const queryClient = useQueryClient()
  const [name, setName] = useState(preset?.name || '')
  const [description, setDescription] = useState(preset?.description || '')
  const [isPrivate, setIsPrivate] = useState(preset?.is_private ?? true)
  const [files, setFiles] = useState(
    (preset?.files || []).map(f => ({ filename: f.filename, path: f.path, source: 'existing' }))
  )
  const [uploadingFiles, setUploadingFiles] = useState(false)
  const fileInputRef = useRef(null)

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        files: files.map(({ filename, path }) => ({ filename, path })),
        is_private: isPrivate,
      }
      return isEdit
        ? teacherPresetsApi.updateLessonPreset(preset.id, payload)
        : teacherPresetsApi.createLessonPreset(payload)
    },
    onSuccess: () => {
      // НЕ удаляем загруженные файлы — пресет ссылается на них напрямую
      // (файлы живут до удаления пресета через API)
      queryClient.invalidateQueries(['lessonPresets'])
      toast.success(isEdit ? 'Пресет обновлён' : 'Пресет создан')
      onSave()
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
    } catch { /* ignore */ }
  }

  const cleanupUploadedOriginals = () => {
    files.filter(f => f.source === 'upload').forEach(f => deleteUploadedFile(f.path))
  }

  const handleFileUpload = async (e) => {
    const fileList = Array.from(e.target.files || [])
    if (fileList.length === 0) return
    setUploadingFiles(true)
    try {
      const formData = new FormData()
      fileList.forEach(f => formData.append('files', f))
      const res = await fetch('/api/uploads/upload/multiple', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${useAuthStore.getState().accessToken || useAuthStore.getState().token || ''}` },
        body: formData,
      })
      if (!res.ok) throw new Error('Upload failed')
      const data = await res.json()
      const uploaded = (data.files || []).filter(f => !f.error).map(f => ({ filename: f.filename, path: f.path, source: 'upload' }))
      setFiles(prev => [...prev, ...uploaded])
      toast.success(`Загружено файлов: ${uploaded.length}`)
    } catch {
      toast.error('Ошибка загрузки файлов')
    } finally {
      setUploadingFiles(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const removeFile = (index) => {
    const f = files[index]
    setFiles(prev => prev.filter((_, i) => i !== index))
    if (f?.source === 'upload') deleteUploadedFile(f.path)
  }

  const handleCancel = () => {
    cleanupUploadedOriginals()
    onCancel()
  }

  const handleSubmit = () => {
    if (!name.trim()) { toast.error('Введите название пресета'); return }
    saveMutation.mutate()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">{isEdit ? 'Редактировать пресет занятия' : 'Новый пресет занятия'}</h3>
        <button onClick={handleCancel} className="text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
      </div>
      <p className="text-sm text-gray-500">Пресет занятия — готовый шаблон (название, описание и набор файлов), который можно применить при создании занятия на вкладке «Занятия».</p>
      <div>
        <label className="block text-sm font-medium text-gray-400 mb-1">Название *</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: Системы счисления" className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-400 mb-1">Описание</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Описание занятия (Markdown) — подставится при создании..." className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
      </div>

      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={isPrivate}
          disabled={isEdit && preset.is_private === false}
          onChange={(e) => setIsPrivate(e.target.checked)}
          className="rounded" />
        <span className="text-sm text-gray-400">Приватный (виден только мне)</span>
        {isEdit && preset.is_private === false && (
          <span className="text-xs text-gray-500">— публичный пресет нельзя сделать приватным</span>
        )}
      </label>

      {/* Файлы */}
      <div>
        <label className="block text-sm font-medium text-gray-400 mb-2"><Paperclip className="w-3.5 h-3.5 inline mr-1" /> Файлы ({files.length})</label>
        {files.length > 0 && (
          <div className="space-y-1 mb-2">
            {files.map((f, i) => (
              <div key={i} className="flex items-center gap-2 p-2 bg-dark-bg rounded-lg text-sm">
                <FileText className="w-4 h-4 text-primary-400 flex-shrink-0" />
                <span className="text-gray-300 flex-1 truncate">{f.filename}</span>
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
            {uploadingFiles ? 'Загрузка...' : 'Загрузить файлы'}
          </button>
        </div>
      </div>

      <div className="flex gap-3">
        <button onClick={handleCancel} className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">Отмена</button>
        <button onClick={handleSubmit} disabled={saveMutation.isPending} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
          <Save className="w-4 h-4" /> {saveMutation.isPending ? 'Сохранение...' : isEdit ? 'Сохранить' : 'Создать'}
        </button>
      </div>
    </div>
  )
}

// Вкладка «Преподаватели»: коды приглашений и список преподавателей (только первый преподаватель)
function TeachersTab() {
  const queryClient = useQueryClient()
  const [newCode, setNewCode] = useState(null)
  const [copied, setCopied] = useState(false)

  const { data: me } = useQuery({
    queryKey: ['authMe'],
    queryFn: () => authApiExtended.getMe().then(res => res.data),
  })

  const isRoot = !!me?.is_root_teacher

  const { data: invites } = useQuery({
    queryKey: ['teacherInvites'],
    queryFn: () => authApiExtended.getTeacherInvites().then(res => res.data),
    enabled: isRoot,
  })

  const { data: teachers } = useQuery({
    queryKey: ['teacherList'],
    queryFn: () => authApiExtended.listTeachers().then(res => res.data),
    enabled: isRoot,
  })

  const createInviteMutation = useMutation({
    mutationFn: () => authApiExtended.createTeacherInvite(),
    onSuccess: (res) => {
      setNewCode(res.data.code)
      queryClient.invalidateQueries(['teacherInvites'])
      toast.success('Код приглашения создан')
    },
    onError: () => toast.error('Ошибка создания кода'),
  })

  const revokeMutation = useMutation({
    mutationFn: (id) => authApiExtended.revokeTeacherInvite(id),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherInvites'])
      toast.success('Код отозван')
    },
    onError: () => toast.error('Ошибка отзыва кода'),
  })

  // ===== Управление преподавателями (root) =====
  const [selectedTeacher, setSelectedTeacher] = useState(null)
  const [confirmDeleteTeacher, setConfirmDeleteTeacher] = useState(null)
  const [confirmRootAction, setConfirmRootAction] = useState(null) // { teacher, action: 'make' | 'remove' }

  const { data: teacherDetail, isLoading: detailLoading } = useQuery({
    queryKey: ['teacherDetail', selectedTeacher?.id],
    queryFn: () => authApiExtended.getTeacherDetail(selectedTeacher.id).then(res => res.data),
    enabled: !!selectedTeacher,
  })

  const deleteTeacherMutation = useMutation({
    mutationFn: (id) => authApiExtended.deleteTeacher(id),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherList'])
      setConfirmDeleteTeacher(null)
      setSelectedTeacher(null)
      toast.success('Преподаватель удалён, его ученики и домашки перенесены вам')
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка удаления'),
  })

  const rootActionMutation = useMutation({
    mutationFn: ({ id, action }) => action === 'make'
      ? authApiExtended.makeTeacherRoot(id)
      : authApiExtended.removeTeacherRoot(id),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherList'])
      setConfirmRootAction(null)
      toast.success('Статус root обновлён')
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка'),
  })

  const copyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* eslint-disable-line no-empty */ }
  }

  if (me && !isRoot) {
    return (
      <div className="card text-center py-10">
        <UserPlus className="w-10 h-10 text-gray-500 mx-auto mb-3" />
        <p className="text-gray-400">Раздел доступен только первому преподавателю системы</p>
        <p className="text-sm text-gray-500 mt-1">
          Коды приглашений для новых преподавателей может выдавать только тот, кто зарегистрировался первым.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Приглашения */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Приглашение преподавателей</h2>
          <p className="text-sm text-gray-500 mt-1">
            Сгенерируйте одноразовый код — новый преподаватель введёт его при регистрации.
            Код действителен 7 дней и может быть использован только один раз.
          </p>
        </div>
        <button
          onClick={() => createInviteMutation.mutate()}
          disabled={createInviteMutation.isPending}
          className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm transition-colors disabled:opacity-50 shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          {createInviteMutation.isPending ? 'Генерация...' : 'Сгенерировать код'}
        </button>
      </div>

      {newCode && (
        <div className="card border-primary-500/40">
          <p className="text-sm text-gray-400 mb-2">Новый код приглашения:</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-xl font-bold tracking-widest text-primary-400 text-center select-all">
              {newCode}
            </code>
            <button
              onClick={() => copyCode(newCode)}
              className="p-2 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg border border-dark-border"
              title="Скопировать"
            >
              {copied ? <Check className="w-5 h-5 text-green-400" /> : <Copy className="w-5 h-5" />}
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            Передайте этот код новому преподавателю. После использования он перестанет действовать.
          </p>
        </div>
      )}

      <div className="card">
        <h3 className="text-sm font-medium text-white mb-3">
          Активные коды ({invites?.length || 0})
        </h3>
        {invites && invites.length > 0 ? (
          <div className="space-y-2">
            {invites.map(inv => (
              <div key={inv.id} className="flex items-center justify-between p-3 bg-dark-bg rounded-lg border border-dark-border/50">
                <div>
                  <code className="text-primary-400 font-mono font-bold">{inv.code}</code>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {inv.is_expired
                      ? 'Истёк'
                      : `Действителен до ${new Date(inv.expires_at).toLocaleDateString('ru-RU')}`}
                  </p>
                </div>
                <button
                  onClick={() => revokeMutation.mutate(inv.id)}
                  className="text-gray-400 hover:text-red-400 p-1"
                  title="Отозвать код"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">Активных кодов нет</p>
        )}
      </div>

      {/* Список преподавателей */}
      <div className="card">
        <h3 className="text-sm font-medium text-white mb-3">
          Все преподаватели ({teachers?.length || 0})
        </h3>
        {teachers && teachers.length > 0 ? (
          <div className="space-y-2">
            {teachers.map(t => (
              <div key={t.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-dark-bg rounded-lg border border-dark-border/55">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary-500/20 text-primary-400 flex items-center justify-center font-bold shrink-0">
                    {(t.full_name || '?')[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="text-white text-sm font-medium flex items-center gap-2 flex-wrap">
                      <span className="break-words">{t.full_name}</span>
                      {t.is_root_teacher && (
                        <span className="px-1.5 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded shrink-0">Root</span>
                      )}
                    </p>
                    {t.email && (
                      <p className="text-xs text-gray-500 truncate">{t.email}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/40 w-full sm:w-auto flex-wrap">
                  <div className="text-left sm:text-right mr-2">
                    <p className="text-[10px] text-gray-500">Регистрация</p>
                    <p className="text-xs text-gray-400">{new Date(t.created_at).toLocaleDateString('ru-RU')}</p>
                  </div>
                  <button
                    onClick={() => setSelectedTeacher(t)}
                    className="px-2.5 py-1.5 bg-dark-surface hover:bg-dark-bg text-gray-400 hover:text-white rounded text-xs border border-dark-border flex items-center gap-1"
                    title="Подробная информация и ученики"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Подробнее
                  </button>
                  {t.id !== me?.id && (
                    <>
                      {t.is_root_teacher ? (
                        <button
                          onClick={() => setConfirmRootAction({ teacher: t, action: 'remove' })}
                          className="px-2.5 py-1.5 bg-dark-surface hover:bg-dark-bg text-yellow-400 rounded text-xs border border-dark-border flex items-center gap-1"
                          title="Снять статус root"
                        >
                          <ShieldOff className="w-3.5 h-3.5" />
                          Снять root
                        </button>
                      ) : (
                        <button
                          onClick={() => setConfirmRootAction({ teacher: t, action: 'make' })}
                          className="px-2.5 py-1.5 bg-dark-surface hover:bg-dark-bg text-primary-400 rounded text-xs border border-dark-border flex items-center gap-1"
                          title="Наделить полными правами (root)"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          Сделать root
                        </button>
                      )}
                      <button
                        onClick={() => setConfirmDeleteTeacher(t)}
                        className="px-2.5 py-1.5 bg-dark-surface hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded text-xs border border-dark-border flex items-center gap-1"
                        title="Удалить учётку преподавателя"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">Загрузка...</p>
        )}
      </div>

      {/* Модалка: подробная информация о преподавателе */}
      {selectedTeacher && (
        <div className="fixed inset-0 !mt-0 z-[100] flex items-center justify-center p-4 bg-black/60" onClick={() => setSelectedTeacher(null)}>
          <div className="card max-w-2xl w-full max-h-[85vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-white">{selectedTeacher.full_name}</h3>
                <p className="text-sm text-gray-400 mt-0.5">{selectedTeacher.email || 'Email не указан'}</p>
                <div className="flex items-center gap-2 mt-1">
                  {selectedTeacher.is_root_teacher && (
                    <span className="px-1.5 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">Root</span>
                  )}
                  <span className="text-xs text-gray-500">
                    Регистрация: {new Date(selectedTeacher.created_at).toLocaleDateString('ru-RU')}
                  </span>
                </div>
              </div>
              <button onClick={() => setSelectedTeacher(null)} className="p-1.5 text-gray-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-gray-500 py-6 text-center">Загрузка...</p>
            ) : teacherDetail ? (
              <>
                {/* Счётчики */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {[
                    ['Учеников', teacherDetail.counts.students],
                    ['Кодов', teacherDetail.counts.codes_total],
                    ['Активных кодов', teacherDetail.counts.codes_active],
                    ['Домашек', teacherDetail.counts.homeworks],
                    ['Вариантов', teacherDetail.counts.variants],
                    ['Занятий', teacherDetail.counts.lessons],
                  ].map(([label, val]) => (
                    <div key={label} className="p-2 bg-dark-bg rounded text-center">
                      <p className="text-lg font-bold text-primary-400">{val}</p>
                      <p className="text-[11px] text-gray-500">{label}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-500">Последняя активность: {teacherDetail.last_active ? new Date(teacherDetail.last_active).toLocaleString('ru-RU') : '—'}</p>

                {/* Ученики */}
                <div>
                  <h4 className="text-sm font-medium text-white mb-2 flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary-400" />
                    Ученики ({teacherDetail.students.length})
                  </h4>
                  {teacherDetail.students.length > 0 ? (
                    <div className="overflow-auto max-h-64 rounded-lg border border-dark-border">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-dark-surface">
                          <tr>
                            <th className="text-left px-3 py-2 text-xs text-gray-400 border-b border-dark-border">Имя</th>
                            <th className="text-center px-3 py-2 text-xs text-gray-400 border-b border-dark-border">Решений</th>
                            <th className="text-center px-3 py-2 text-xs text-gray-400 border-b border-dark-border">Пробники</th>
                            <th className="text-center px-3 py-2 text-xs text-gray-400 border-b border-dark-border">ДЗ</th>
                            <th className="text-right px-3 py-2 text-xs text-gray-400 border-b border-dark-border">Активность</th>
                          </tr>
                        </thead>
                        <tbody>
                          {teacherDetail.students.map(st => (
                            <tr key={st.id} className="border-b border-dark-border/40">
                              <td className="px-3 py-2 text-gray-200">{st.full_name}</td>
                              <td className="px-3 py-2 text-center text-gray-400">{st.total_submissions}</td>
                              <td className="px-3 py-2 text-center text-gray-400">{st.completed_attempts}</td>
                              <td className="px-3 py-2 text-center text-gray-400">{st.completed_homeworks}/{st.total_homeworks}</td>
                              <td className="px-3 py-2 text-right text-xs text-gray-500">
                                {st.last_active ? new Date(st.last_active).toLocaleDateString('ru-RU') : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">У учеников нет</p>
                  )}
                </div>

                {/* Действия */}
                {selectedTeacher.id !== me?.id && (
                  <div className="flex gap-2 justify-end pt-2 border-t border-dark-border">
                    {selectedTeacher.is_root_teacher ? (
                      <button onClick={() => setConfirmRootAction({ teacher: selectedTeacher, action: 'remove' })}
                        className="px-3 py-1.5 text-sm bg-dark-bg text-yellow-400 rounded-lg border border-dark-border hover:bg-dark-surface">
                        Снять root
                      </button>
                    ) : (
                      <button onClick={() => setConfirmRootAction({ teacher: selectedTeacher, action: 'make' })}
                        className="px-3 py-1.5 text-sm bg-primary-500 hover:bg-primary-600 text-white rounded-lg">
                        Сделать root
                      </button>
                    )}
                    <button onClick={() => setConfirmDeleteTeacher(selectedTeacher)}
                      className="px-3 py-1.5 text-sm bg-red-500/20 text-red-400 rounded-lg hover:bg-red-500/30">
                      Удалить преподавателя
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Подтверждения */}
      {confirmDeleteTeacher && (
        <ConfirmDialog
          title={`Удалить преподавателя "${confirmDeleteTeacher.full_name}"?`}
          message="Ученики этого преподавателя и их домашние задания будут перенесены вам (root). Остальное (пресеты, занятия, приглашения) будет удалено вместе с учётной записью. Действие необратимо."
          confirmText="Удалить"
          onConfirm={() => deleteTeacherMutation.mutate(confirmDeleteTeacher.id)}
          onClose={() => setConfirmDeleteTeacher(null)}
        />
      )}

      {confirmRootAction && (
        <ConfirmDialog
          title={confirmRootAction.action === 'make' ? `Сделать "${confirmRootAction.teacher.full_name}" root-ом?` : `Снять root с "${confirmRootAction.teacher.full_name}"?`}
          message={confirmRootAction.action === 'make'
            ? 'Преподаватель получит полные права root: вкладку «Преподаватели», приглашения, удаление учёток, назначение root.'
            : 'Преподаватель останется обычным преподавателем: вкладка «Преподаватели» и root-права будут недоступны.'}
          confirmText={confirmRootAction.action === 'make' ? 'Сделать root' : 'Снять root'}
          onConfirm={() => rootActionMutation.mutate(confirmRootAction)}
          onClose={() => setConfirmRootAction(null)}
        />
      )}
    </div>
  )
}

// Главный компонент страницы управления
export default function TeacherManagePage() {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState('homework-presets')
  const [showEditor, setShowEditor] = useState(false)
  const [editingPreset, setEditingPreset] = useState(null)
  const [showHwJsonImport, setShowHwJsonImport] = useState(false)
  const [showVarJsonImport, setShowVarJsonImport] = useState(false)
  const [confirmDeleteHw, setConfirmDeleteHw] = useState(null)
  const [confirmDeleteVar, setConfirmDeleteVar] = useState(null)
  const [confirmDeleteLessonPreset, setConfirmDeleteLessonPreset] = useState(null)

  // Текущий пользователь: вкладка «Преподаватели» видна только первому преподавателю (root)
  const { data: me } = useQuery({
    queryKey: ['authMe'],
    queryFn: () => authApiExtended.getMe().then(res => res.data),
  })
  const isRoot = !!me?.is_root_teacher

  // Пресеты домашек
  const { data: hwPresets, isLoading: hwLoading } = useQuery({
    queryKey: ['homeworkPresets'],
    queryFn: () => teacherPresetsApi.getHomeworkPresets().then(res => res.data),
  })

  // Пресеты вариантов
  const { data: varPresets, isLoading: varLoading } = useQuery({
    queryKey: ['variantPresets'],
    queryFn: () => teacherPresetsApi.getVariantPresets().then(res => res.data),
  })

  // Пресеты занятий
  const { data: lessonPresets, isLoading: lessonLoading } = useQuery({
    queryKey: ['lessonPresets'],
    queryFn: () => teacherPresetsApi.getLessonPresets().then(res => res.data),
  })

  // Удаление пресетов
  const deleteHwMutation = useMutation({
    mutationFn: (id) => teacherPresetsApi.deleteHomeworkPreset(id),
    onSuccess: () => { queryClient.invalidateQueries(['homeworkPresets']); toast.success('Удалено') },
  })

  const deleteVarMutation = useMutation({
    mutationFn: (id) => teacherPresetsApi.deleteVariantPreset(id),
    onSuccess: () => { queryClient.invalidateQueries(['variantPresets']); toast.success('Удалено') },
  })

  const deleteLessonMutation = useMutation({
    mutationFn: (id) => teacherPresetsApi.deleteLessonPreset(id),
    onSuccess: () => { queryClient.invalidateQueries(['lessonPresets']); toast.success('Удалено') },
  })

  // Массовое создание пресетов с автосозданием заданий
  const bulkHwMutation = useMutation({
    mutationFn: async (presets) => {
      let created = 0
      for (const p of presets) {
        const data = {
          name: p.name || p.title,
          description: p.description || null,
          is_private: p.is_private ?? true,
          task_ids: p.task_ids || [],
          custom_tasks: p.custom_tasks || null,
          task_order: p.task_order || null,
          tasks: p.tasks || null,
        }
        if (p.tasks && p.tasks.length > 0) {
          await teacherPresetsApi.importHomeworkPreset(data)
        } else {
          await teacherPresetsApi.createHomeworkPreset(data)
        }
        created++
      }
      return created
    },
    onSuccess: (count) => { queryClient.invalidateQueries(['homeworkPresets']); queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success(`Импортировано ${count} пресетов`); setShowHwJsonImport(false) },
    onError: () => toast.error('Ошибка импорта'),
  })

  const bulkVarMutation = useMutation({
    mutationFn: async (presets) => {
      let created = 0
      for (const p of presets) {
        const data = {
          name: p.name || p.title,
          description: p.description || null,
          is_private: p.is_private ?? false,
          task_ids: p.task_ids || [],
          custom_tasks: p.custom_tasks || null,
          task_order: p.task_order || null,
          tasks: p.tasks || null,
        }
        if (p.tasks && p.tasks.length > 0) {
          await teacherPresetsApi.importVariantPreset(data)
        } else {
          await teacherPresetsApi.createVariantPreset(data)
        }
        created++
      }
      return created
    },
    onSuccess: (count) => { queryClient.invalidateQueries(['variantPresets']); queryClient.invalidateQueries(['teacherCatalogTasks']); toast.success(`Импортировано ${count} пресетов`); setShowVarJsonImport(false) },
    onError: () => toast.error('Ошибка импорта'),
  })

  const hwImportPrompt = `Ты — методист по информатике и эксперт ЕГЭ. Твоя задача — помочь пользователю составить пресет домашнего задания для нашей платформы.
Сначала запроси у пользователя условия задач, затем правильные ответы на них по порядку, затем список вопросов на которые должен ответить пользователь (он ответит либо для каждого задания, либо диапазонами):
Название (например, «Домашнее задание №8. Часть 1»).
Краткое описание (может быть пустым).
Будет ли задание приватным (is_private — обычно true).
Затем выясни, как будут формироваться задания:
Пользователь может указать идентификаторы уже существующих заданий из общей базы (числовые ID). Если такие ID есть, они попадут в поле task_ids, и эти задания будут использованы как есть (без дублирования в custom_tasks).
Если пользователь хочет создать новые задания (которые не существуют в базе), они могут быть помещены либо в tasks (тогда они добавятся и в домашку, и в общую базу), либо в custom_tasks (тогда они будут только в этой домашке, в базу не попадут).
Можно комбинировать: часть заданий берётся из базы (по ID), часть создаётся заново и помещается в tasks или custom_tasks.

Важно:
В поле task_ids укажи массив ID существующих заданий (если они есть).
В поле task_order укажи порядок отображения заданий:
Положительные числа (1, 2, …) соответствуют элементам массива tasks (задания из базы, которые также попадут в каталог).
Отрицательные числа (-1, -2, …) соответствуют элементам массива custom_tasks (новые задания, которые НЕ попадают в общую базу).
Обычно все новые задания кладут в tasks, а в custom_tasks — только те, которых нет в базе и которые не должны быть видны в каталоге. Если пользователь не указал ID, то task_ids оставь пустым, а все задания описывай в tasks.
После уточнения общей структуры, запроси необходимые данные:
Номер задания (число от 1 до 27, может различаться).
Тема (выбери из списка ниже или уточни у пользователя, если он хочет другую).
Title задания, если не предоставлен, сгенерируй сам (Формируй заголовок (title) задачи как краткую фразу, отражающую суть вопроса и содержащую ключевые числовые или текстовые параметры из условия (например, значения IP-адресов, маски, имена файлов, диапазоны чисел, строки и т.п.), чтобы по заголовку можно было мгновенно идентифицировать задачу без чтения полного описания.).
Сложность (easy, medium, hard) — если пользователь не укажет, предложи на основе номера (по контексту).
Полный текст условия (как в реальном ЕГЭ, с конкретными числами и данными). Если пользователь даёт готовые условия, используй их; если нет — составь сам, но предварительно уточни, какие параметры он хочет видеть.
Правильный ответ (или ответы) — в зависимости от типа задания (одиночный, таблица с несколькими числами, код и т.д.). Они будут предоставлены по порядку, если нет — реши задания сам или спроси.
Тип задания (short_answer, multiple_answers, code). Если это задание на программирование (is_code_task = true), уточни, нужен ли редактор кода.
Нужно ли прикреплять файлы ученику (is_file_task).
Есть ли изображения или вложения — если да, попроси указать пути к уже загруженным файлам.
Обязательно спроси для новых заданий: куда его поместить — в tasks (чтобы оно попало в общую базу и использовалось в домашке) или в custom_tasks (чтобы существовало только в этой домашке и не попало в каталог).
Если задание уже существует в базе и у него есть ID, достаточно указать только номер и ID (остальные поля можно не заполнять, они подтянутся из базы).
Сформируй итоговый JSON-объект строго по формату ниже только после того, как получишь все ответы.
Формат JSON-объекта для домашнего задания:

json
{
  "name": "Задание 8. Часть 1",
  "description": "короткое описание (или null)",
  "is_private": true,
  "task_ids": [101, 102],
  "task_order": [1, -1, 2, -2],
  "tasks": [
    {
      "number": 8,
      "title": "Задание 8. Часть 1 (из базы)",
      "description": "полный текст условия",
      "task_type": "short_answer",
      "difficulty": "medium",
      "topic": "Системы счисления",
      "max_score": 1,
      "correct_answers": ["42"],
      "answer_table_rows": 0,
      "is_code_task": false,
      "is_file_task": false,
      "images": [],
      "attachments": []
    }
  ],
  "custom_tasks": [
    {
      "number": 8,
      "title": "Задание 8. Часть 1 (новое, только в домашке)",
      "description": "полный текст условия задачи",
      "task_type": "short_answer",
      "difficulty": "medium",
      "topic": "Системы счисления",
      "max_score": 1,
      "correct_answers": ["42"],
      "answer_table_rows": 0,
      "is_code_task": false,
      "is_file_task": false,
      "images": [],
      "attachments": []
    }
  ]
}
Обязательные пояснения по полям:
name — название домашнего задания (строка).
description — краткое описание (строка или null).
is_private — булево значение (обычно true).
task_ids — массив числовых идентификаторов заданий из общей базы (если они используются). Если заданий из базы нет, оставь пустым [].
task_order — массив чисел, определяющий порядок заданий в домашке. Положительные числа указывают на позицию в массиве tasks (начиная с 1), отрицательные — в массиве custom_tasks (начиная с -1).
tasks — массив объектов заданий, которые уже есть в базе (или будут добавлены в базу). Они попадают и в пресет, и в общий каталог.
custom_tasks — массив объектов заданий, которые создаются только для этой домашки и не попадают в общую базу.
Темы (укажи в topic; если не указано — подставлю автоматически по номеру):
1 — Анализ информационных моделей
2 — Таблицы истинности логических выражений
3 — Поиск и сортировка в базах данных
4 — Кодирование и декодирование данных. Условие Фано
5 — Анализ алгоритмов для исполнителей
6 — Циклические алгоритмы для Исполнителя
7 — Кодирование графической и звуковой информации
8 — Комбинаторика
9 — Обработка числовой информации в электронных таблицах
10 — Поиск слова в текстовом документе
11 — Вычисление количества информации
12 — Машина Тьюринга
13 — IP адреса и маски
14 — Позиционные системы счисления
15 — Истинность логического выражения
16 — Вычисление значения рекурсивной функции
17 — Обработка целочисленных данных. Проверка делимости
18 — Динамическое программирование в электронных таблицах
19-21 — Теория игр
22 — Многопоточные вычисления
23 — Динамическое программирование (количество программ)
24 — Обработка символьных строк
25 — Обработка целочисленных данных. Поиск делителей
26 — Обработка данных с помощью сортировки
27 — Анализ данных

Разбаловка и формат ответа (обязательно соблюдай при заполнении max_score, answer_table_rows и correct_answers):
Задания 1–18 и 22–25: max_score = 1, проверка «всё или ничего» — один ответ в correct_answers (массив из одного элемента). answer_table_rows = 0.
Задания 19–21: объедини в одну задачу с number = 19. В тексте условия сделай отбивки «Задание 19.», «Задание 20.», «Задание 21.». max_score = 3, таблица ответов из 3 строк (в 1-й и 3-й заполняется одна клетка, во 2-й — две). answer_table_rows = 3, correct_answers — массив из 6 элементов (по 2 на строку; пустые клетки — пустая строка)
Задание 26: max_score = 2, таблица 1 строка с двумя числами → answer_table_rows = 1, correct_answers = ["число1", "число2"].
Задание 27: max_score = 2, таблица 2 строки по два числа → answer_table_rows = 2, correct_answers = ["a1","a2","b1","b2"].
Задания 17, 18: одна строка с двумя столбцами → answer_table_rows = 1, correct_answers = ["первое", "второе"].
Для заданий 25: таблица до 10 строк по два столбца → answer_table_rows = 10 (заполняются не все строки), correct_answers — по 2 значения на строку, пустые клетки — пустая строка. Оценка: всё или ничего.
Тип задания (task_type):
short_answer — одиночный краткий ответ (число, слово).
multiple_answers — несколько чисел или таблица.
code — задание на программирование (поле is_code_task должно быть true).
Поля is_code_task и is_file_task: по умолчанию false. Если пользователь явно указал, что нужно писать код или прикреплять файл, установи в true.
Картинки и вложения: если нужны, укажи пути к уже загруженным файлам в images (массив строк-путей) и attachments (массив объектов {filename, path, size}). Если нет — оставь пустыми массивами.
Верни ТОЛЬКО валидный JSON-массив (без пояснений) после того, как получишь все ответы от пользователя.
Теперь начни диалог с пользователем. После получения всех данных сформируй итоговый JSON.`

  const varImportPrompt = `Ты — методист по информатике и эксперт ЕГЭ. Твоя задача — помочь пользователю составить пробный вариант экзамена для нашей платформы.
Сначала запроси у пользователя условия задач, затем правильные ответы на них по порядку, затем список вопросов на которые должен ответить пользователь (он ответит либо для каждого задания, либо диапазонами):
Название (например, «Вариант 15. Сентябрь 2026»).
Краткое описание (может быть пустым).
Будет ли задание приватным (is_private — обычно true).
Затем выясни, как будут формироваться задания:
Пользователь может указать идентификаторы уже существующих заданий из общей базы (числовые ID). Если такие ID есть, они попадут в поле task_ids, и эти задания будут использованы как есть (без дублирования в custom_tasks).
Если пользователь хочет создать новые задания (которые не существуют в базе), они могут быть помещены либо в tasks (тогда они добавятся и в вариант, и в общую базу), либо в custom_tasks (тогда они будут только в этом варианте, в базу не попадут).
Можно комбинировать: часть заданий берётся из базы (по ID), часть создаётся заново и помещается в tasks или custom_tasks.

Важно:
В поле task_ids укажи массив ID существующих заданий (если они есть).
В поле task_order укажи порядок отображения заданий:
Положительные числа (1, 2, …) соответствуют элементам массива tasks (задания из базы, которые также попадут в каталог).
Отрицательные числа (-1, -2, …) соответствуют элементам массива custom_tasks (новые задания, которые НЕ попадают в общую базу).
Обычно все новые задания кладут в tasks, а в custom_tasks — только те, которых нет в базе и которые не должны быть видны в каталоге. Если пользователь не указал ID, то task_ids оставь пустым, а все задания описывай в tasks.
После уточнения общей структуры, запроси необходимые данные:
Номер задания (число от 1 до 27, может различаться).
Тема (выбери из списка ниже или уточни у пользователя, если он хочет другую).
Title задания, если не предоставлен, сгенерируй сам (Формируй заголовок (title) задачи как краткую фразу, отражающую суть вопроса и содержащую ключевые числовые или текстовые параметры из условия (например, значения IP-адресов, маски, имена файлов, диапазоны чисел, строки и т.п.), чтобы по заголовку можно было мгновенно идентифицировать задачу без чтения полного описания.).
Сложность (easy, medium, hard) — если пользователь не укажет, предложи на основе номера (по контексту).
Полный текст условия (как в реальном ЕГЭ, с конкретными числами и данными). Если пользователь даёт готовые условия, используй их; если нет — составь сам, но предварительно уточни, какие параметры он хочет видеть.
Правильный ответ (или ответы) — в зависимости от типа задания (одиночный, таблица с несколькими числами, код и т.д.). Они будут предоставлены по порядку, если нет — реши задания сам или спроси.
Тип задания (short_answer, multiple_answers, code). Если это задание на программирование (is_code_task = true), уточни, нужен ли редактор кода.
Нужно ли прикреплять файлы ученику (is_file_task).
(По умолчанию задания 2,5,8,9,13,14,15,16,17,19-21,23,24,25,26,27 должны быть с приложением кода, 3,18,22 должны быть с прикладыванием файла)
Есть ли изображения или вложения — если да, попроси указать пути к уже загруженным файлам.
Обязательно спроси для новых заданий: куда его поместить — в tasks (чтобы оно попало в общую базу и использовалось в варианте) или в custom_tasks (чтобы существовало только в этом варианте и не попало в каталог).
Если задание уже существует в базе и у него есть ID, достаточно указать только номер и ID (остальные поля можно не заполнять, они подтянутся из базы).
Сформируй итоговый JSON-объект строго по формату ниже только после того, как получишь все ответы.
Формат JSON-объекта для домашнего задания:

json
{
  "name": "Вариант 15. Сентябрь 2026",
  "description": "короткое описание (или null)",
  "is_private": true,
  "task_ids": [101, 102],
  "task_order": [1, -1, 2, -2],
  "tasks": [
    {
      "number": 8,
      "title": "Задание 8. Часть 1 (из базы)",
      "description": "полный текст условия",
      "task_type": "short_answer",
      "difficulty": "medium",
      "topic": "Системы счисления",
      "max_score": 1,
      "correct_answers": ["42"],
      "answer_table_rows": 0,
      "is_code_task": false,
      "is_file_task": false,
      "images": [],
      "attachments": []
    }
  ],
  "custom_tasks": [
    {
      "number": 8,
      "title": "Задание 8. Часть 1 (новое, только в варианте)",
      "description": "полный текст условия задачи",
      "task_type": "short_answer",
      "difficulty": "medium",
      "topic": "Системы счисления",
      "max_score": 1,
      "correct_answers": ["42"],
      "answer_table_rows": 0,
      "is_code_task": false,
      "is_file_task": false,
      "images": [],
      "attachments": []
    }
  ]
}
Обязательные пояснения по полям:
name — название варианта (строка).
description — краткое описание (строка или null).
is_private — булево значение (обычно true).
task_ids — массив числовых идентификаторов заданий из общей базы (если они используются). Если заданий из базы нет, оставь пустым [].
task_order — массив чисел, определяющий порядок заданий в варианте. Положительные числа указывают на позицию в массиве tasks (начиная с 1), отрицательные — в массиве custom_tasks (начиная с -1).
tasks — массив объектов заданий, которые уже есть в базе (или будут добавлены в базу). Они попадают и в пресет, и в общий каталог.
custom_tasks — массив объектов заданий, которые создаются только для этого варианта и не попадают в общую базу.
Темы (укажи в topic; если не указано — подставлю автоматически по номеру):
1 — Анализ информационных моделей
2 — Таблицы истинности логических выражений
3 — Поиск и сортировка в базах данных
4 — Кодирование и декодирование данных. Условие Фано
5 — Анализ алгоритмов для исполнителей
6 — Циклические алгоритмы для Исполнителя
7 — Кодирование графической и звуковой информации
8 — Комбинаторика
9 — Обработка числовой информации в электронных таблицах
10 — Поиск слова в текстовом документе
11 — Вычисление количества информации
12 — Машина Тьюринга
13 — IP адреса и маски
14 — Позиционные системы счисления
15 — Истинность логического выражения
16 — Вычисление значения рекурсивной функции
17 — Обработка целочисленных данных. Проверка делимости
18 — Динамическое программирование в электронных таблицах
19-21 — Теория игр
22 — Многопоточные вычисления
23 — Динамическое программирование (количество программ)
24 — Обработка символьных строк
25 — Обработка целочисленных данных. Поиск делителей
26 — Обработка данных с помощью сортировки
27 — Анализ данных

Разбаловка и формат ответа (обязательно соблюдай при заполнении max_score, answer_table_rows и correct_answers):
Задания 1–18 и 22–25: max_score = 1, проверка «всё или ничего» — один ответ в correct_answers (массив из одного элемента). answer_table_rows = 0.
Задания 19–21: объедини в одну задачу с number = 19. В тексте условия сделай отбивки «Задание 19.», «Задание 20.», «Задание 21.». max_score = 3, таблица ответов из 3 строк (в 1-й и 3-й заполняется одна клетка, во 2-й — две). answer_table_rows = 3, correct_answers — массив из 6 элементов (по 2 на строку; пустые клетки — пустая строка).
Задание 26: max_score = 2, таблица 1 строка с двумя числами → answer_table_rows = 1, correct_answers = ["число1", "число2"].
Задание 27: max_score = 2, таблица 2 строки по два числа → answer_table_rows = 2, correct_answers = ["a1","a2","b1","b2"].
Задания 17, 18: одна строка с двумя столбцами → answer_table_rows = 1, correct_answers = ["первое", "второе"].
Для заданий 25: таблица до 10 строк по два столбца → answer_table_rows = 10 (заполняются не все строки), correct_answers — по 2 значения на строку, пустые клетки — пустая строка. Оценка: всё или ничего.
Тип задания (task_type):
short_answer — одиночный краткий ответ (число, слово).
multiple_answers — несколько чисел или таблица.
code — задание на программирование (поле is_code_task должно быть true).
Поля is_code_task и is_file_task: по умолчанию false. Если пользователь явно указал, что нужно писать код или прикреплять файл, установи в true.
Картинки и вложения: если нужны, укажи пути к уже загруженным файлам в images (массив строк-путей) и attachments (массив объектов {filename, path, size}). Если нет — оставь пустыми массивами.
Верни ТОЛЬКО валидный JSON-массив (без пояснений) после того, как получишь все ответы от пользователя.
Теперь начни диалог с пользователем. После получения всех данных сформируй итоговый JSON.`

  const tabs = [
    { id: 'tasks', label: 'База заданий', icon: BookOpen },
    { id: 'homework-presets', label: 'Домашние задания', icon: ClipboardList },
    { id: 'variant-presets', label: 'Пробные варианты', icon: Target },
    { id: 'lesson-presets', label: 'Занятия', icon: Calendar },
    // Вкладка «Преподаватели» — только для первого преподавателя (root)
    ...(isRoot ? [{ id: 'teachers', label: 'Преподаватели', icon: UserPlus }] : []),
  ]

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Управление заданиями</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-dark-border/50 pb-2 overflow-x-auto flex-nowrap">
        {tabs.map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'
            }`}>
            <tab.icon className="w-4 h-4 shrink-0" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Editor */}
      {showEditor && (
        <div className="card">
          {activeTab === 'lesson-presets' ? (
            <LessonPresetEditor
              preset={editingPreset}
              onSave={() => { setShowEditor(false); setEditingPreset(null) }}
              onCancel={() => { setShowEditor(false); setEditingPreset(null) }}
            />
          ) : (
            <PresetEditor
              type={activeTab === 'homework-presets' ? 'homework' : 'variant'}
              preset={editingPreset}
              onSave={() => { setShowEditor(false); setEditingPreset(null) }}
              onCancel={() => { setShowEditor(false); setEditingPreset(null) }}
            />
          )}
        </div>
      )}

      {/* Task bank */}
      {activeTab === 'tasks' && !showEditor && (
        <TaskBankTab />
      )}

      {/* Homework presets */}
      {activeTab === 'homework-presets' && !showEditor && (
        <div className="space-y-4">
          {showHwJsonImport && (
            <JsonImportModal
              title="Импорт домашних заданий"
              template={hwImportPrompt}
              onImport={(data) => bulkHwMutation.mutate(data)}
              onClose={() => setShowHwJsonImport(false)}
            />
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowHwJsonImport(true)}
              className="flex items-center gap-2 px-4 py-2 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg text-sm border border-dark-border">
              <FileText className="w-4 h-4" /> Импорт через нейросеть
            </button>
            <button onClick={() => { setShowEditor(true); setEditingPreset(null) }}
              className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm">
              <Plus className="w-4 h-4" /> Новая домашка
            </button>
          </div>

          {hwLoading ? (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            </div>
          ) : !hwPresets?.length ? (
            <div className="card text-center py-12">
              <ClipboardList className="w-12 h-12 text-gray-500 mx-auto mb-3" />
              <p className="text-gray-400">Нет сохранённых домашних заданий</p>
              <p className="text-sm text-gray-500 mt-1">Создайте первое ДЗ для учеников</p>
            </div>
          ) : (
            <div className="space-y-3">
              {hwPresets.map(preset => (
                <div key={preset.id} className="card">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-white font-semibold break-words">{preset.name}</h3>
                        {preset.is_private && (
                          <span className="px-1.5 py-0.5 bg-red-500/20 text-red-400 text-xs rounded inline-block">Приватная</span>
                        )}
                      </div>
                      {preset.description && <p className="text-gray-400 text-sm mt-1 break-words">{preset.description}</p>}
                      <div className="flex items-center gap-3 mt-2 text-xs text-gray-500 flex-wrap">
                        <span>{preset.task_ids?.length || preset.task_order?.length || 0} заданий</span>
                        {preset.custom_tasks?.length > 0 && (
                          <span className="text-primary-400">{preset.custom_tasks.length} своих</span>
                        )}
                        <span>Создано: {new Date(preset.created_at).toLocaleDateString('ru-RU')} МСК</span>
                      </div>
                      {!preset.is_owner && preset.teacher_name && (
                        <p className="text-xs text-gray-500 mt-1">от: {preset.teacher_name}</p>
                      )}
                      {(preset.updated_by_name || preset.updated_at) && (
                        <p className="text-xs text-gray-500 mt-1">
                          Изменён: {preset.updated_by_name || '—'}
                          {preset.updated_at ? `, ${new Date(preset.updated_at).toLocaleDateString('ru-RU')} МСК` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50 w-full sm:w-auto justify-end">
                      {(preset.is_owner || !preset.is_private) && (
                        <>
                          <button onClick={() => { setEditingPreset(preset); setShowEditor(true) }}
                            className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-dark-bg" title="Редактировать">
                            <Edit className="w-4 h-4" />
                          </button>
                          {preset.is_owner && (
                            <button onClick={() => setConfirmDeleteHw(preset)}
                              className="p-2 text-gray-400 hover:text-red-400 rounded-lg hover:bg-dark-bg" title="Удалить">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Variant presets */}
      {activeTab === 'variant-presets' && !showEditor && (
        <div className="space-y-4">
          {showVarJsonImport && (
            <JsonImportModal
              title="Импорт вариантов"
              template={varImportPrompt}
              onImport={(data) => bulkVarMutation.mutate(data)}
              onClose={() => setShowVarJsonImport(false)}
            />
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowVarJsonImport(true)}
              className="flex items-center gap-2 px-4 py-2 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg text-sm border border-dark-border">
              <FileText className="w-4 h-4" /> Импорт через нейросеть
            </button>
            <button onClick={() => { setShowEditor(true); setEditingPreset(null) }}
              className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm">
              <Plus className="w-4 h-4" /> Новый вариант
            </button>
          </div>

          {varLoading ? (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            </div>
          ) : !varPresets?.length ? (
            <div className="card text-center py-12">
              <Target className="w-12 h-12 text-gray-500 mx-auto mb-3" />
              <p className="text-gray-400">Нет сохранённых вариантов</p>
              <p className="text-sm text-gray-500 mt-1">Создайте первый вариант</p>
            </div>
          ) : (
            <div className="space-y-3">
              {varPresets.map(preset => (
                <div key={preset.id} className="card">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-white font-semibold break-words">{preset.name}</h3>
                        {preset.is_private && (
                          <span className="px-1.5 py-0.5 bg-red-500/20 text-red-400 text-xs rounded inline-block">Приватный</span>
                        )}
                      </div>
                      {preset.description && <p className="text-gray-400 text-sm mt-1 break-words">{preset.description}</p>}
                      <div className="flex items-center gap-3 mt-2 text-xs text-gray-500 flex-wrap">
                        <span>{preset.task_ids?.length || 0} заданий</span>
                        <span>Создано: {new Date(preset.created_at).toLocaleDateString('ru-RU')} МСК</span>
                      </div>
                      {!preset.is_owner && preset.teacher_name && (
                        <p className="text-xs text-gray-500 mt-1">от: {preset.teacher_name}</p>
                      )}
                      {(preset.updated_by_name || preset.updated_at) && (
                        <p className="text-xs text-gray-500 mt-1">
                          Изменён: {preset.updated_by_name || '—'}
                          {preset.updated_at ? `, ${new Date(preset.updated_at).toLocaleDateString('ru-RU')} МСК` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50 w-full sm:w-auto justify-end">
                      {(preset.is_owner || !preset.is_private) && (
                        <>
                          <button onClick={() => { setEditingPreset(preset); setShowEditor(true) }}
                            className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-dark-bg" title="Редактировать">
                            <Edit className="w-4 h-4" />
                          </button>
                          {preset.is_owner && (
                            <button onClick={() => setConfirmDeleteVar(preset)}
                              className="p-2 text-gray-400 hover:text-red-400 rounded-lg hover:bg-dark-bg" title="Удалить">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lesson presets */}
      {activeTab === 'lesson-presets' && !showEditor && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => { setShowEditor(true); setEditingPreset(null) }}
              className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm">
              <Plus className="w-4 h-4" /> Новый пресет занятия
            </button>
          </div>

          {lessonLoading ? (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            </div>
          ) : !lessonPresets?.length ? (
            <div className="card text-center py-12">
              <Calendar className="w-12 h-12 text-gray-500 mx-auto mb-3" />
              <p className="text-gray-400">Нет пресетов занятий</p>
              <p className="text-sm text-gray-500 mt-1">Создайте шаблон занятия — его можно будет применить при создании нового занятия</p>
            </div>
          ) : (
            <div className="space-y-3">
              {lessonPresets.map(preset => (
                <div key={preset.id} className="card">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-white font-semibold break-words">{preset.name}</h3>
                        {preset.is_private && (
                          <span className="px-1.5 py-0.5 bg-red-500/20 text-red-400 text-xs rounded inline-block">Приватный</span>
                        )}
                      </div>
                      {preset.description && <p className="text-gray-400 text-sm mt-1 break-words">{preset.description}</p>}
                      <div className="flex items-center gap-3 mt-2 text-xs text-gray-500 flex-wrap">
                        <span className="flex items-center gap-1"><Paperclip className="w-3 h-3" /> {preset.files?.length || 0} файлов</span>
                        <span>Создано: {new Date(preset.created_at).toLocaleDateString('ru-RU')} МСК</span>
                      </div>
                      {!preset.is_owner && preset.teacher_name && (
                        <p className="text-xs text-gray-500 mt-1">от: {preset.teacher_name}</p>
                      )}
                      {(preset.updated_by_name || preset.updated_at) && (
                        <p className="text-xs text-gray-500 mt-1">
                          Изменён: {preset.updated_by_name || '—'}
                          {preset.updated_at ? `, ${new Date(preset.updated_at).toLocaleDateString('ru-RU')} МСК` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50 w-full sm:w-auto justify-end">
                      {(preset.is_owner || !preset.is_private) && (
                        <>
                          <button onClick={() => { setEditingPreset(preset); setShowEditor(true) }}
                            className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-dark-bg" title="Редактировать">
                            <Edit className="w-4 h-4" />
                          </button>
                          {preset.is_owner && (
                            <button onClick={() => setConfirmDeleteLessonPreset(preset)}
                              className="p-2 text-gray-400 hover:text-red-400 rounded-lg hover:bg-dark-bg" title="Удалить">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Teachers — только для первого преподавателя (root) */}
      {activeTab === 'teachers' && isRoot && !showEditor && (
        <TeachersTab />
      )}

      {confirmDeleteHw && (
        <ConfirmDialog
          title="Удалить пресет домашки?"
          message={`Пресет "${confirmDeleteHw.name}" будет удалён. Уже выданные домашние задания не пострадают.`}
          confirmText="Удалить"
          onConfirm={() => deleteHwMutation.mutate(confirmDeleteHw.id)}
          onClose={() => setConfirmDeleteHw(null)}
        />
      )}

      {confirmDeleteVar && (
        <ConfirmDialog
          title="Удалить пресет варианта?"
          message={`Пресет "${confirmDeleteVar.name}" будет удалён.`}
          confirmText="Удалить"
          onConfirm={() => deleteVarMutation.mutate(confirmDeleteVar.id)}
          onClose={() => setConfirmDeleteVar(null)}
        />
      )}

      {confirmDeleteLessonPreset && (
        <ConfirmDialog
          title="Удалить пресет занятия?"
          message={`Пресет "${confirmDeleteLessonPreset.name}" будет удалён. Файлы, на которые не ссылаются занятия, также будут удалены с диска.`}
          confirmText="Удалить"
          onConfirm={() => deleteLessonMutation.mutate(confirmDeleteLessonPreset.id)}
          onClose={() => setConfirmDeleteLessonPreset(null)}
        />
      )}
    </div>
  )
}
