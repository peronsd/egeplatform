import { useState, useEffect, useMemo, useRef } from 'react'
import { DateTimeInput } from '../utils/dateUtils'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { homeworkApi, tasksApi, statisticsApi, teacherPresetsApi, teacherTasksApi } from '../api/api'
import {
  Plus, BookOpen, Users, CheckCircle, Clock,
  Send, MessageSquare, ChevronDown, ChevronUp, Check, X, FileText,
  ClipboardList, Zap
} from 'lucide-react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import MarkdownRenderer from '../components/MarkdownRenderer'
import toast from 'react-hot-toast'

// Форма выдачи ДЗ из пресета
function AssignFromPresetForm({ preset, preselectedStudent, onClose }) {
  const queryClient = useQueryClient()
  const [selectedStudents, setSelectedStudents] = useState(
    preselectedStudent ? [parseInt(preselectedStudent)] : []
  )
  const [deadline, setDeadline] = useState('')

  const allTaskRefs = useMemo(() => {
    const refs = []
    const ct = preset.custom_tasks || []
    const ctIds = preset.custom_task_ids || []
    const orderData = preset.task_order
    const taskIds = preset.task_ids || []

    if (orderData && orderData.length > 0) {
      orderData.forEach(id => {
        if (id > 0) refs.push({ id, type: 'catalog' })
        else {
          const ci = -id - 1
          if (ct[ci]) refs.push({ id: `custom_${ci}`, type: 'custom', data: ct[ci] })
        }
      })
    } else {
      taskIds.forEach(id => {
        if (ctIds.includes(id)) {
          const idx = ctIds.indexOf(id)
          if (ct[idx]) refs.push({ id: `custom_${idx}`, type: 'custom', data: ct[idx] })
        } else {
          refs.push({ id, type: 'catalog' })
        }
      })
    }
    return refs
  }, [preset])

  // Загружаем каталоговые задания
  const catalogIds = allTaskRefs.filter(r => r.type === 'catalog').map(r => r.id)
  const { data: allCatalogTasks } = useQuery({
    queryKey: ['teacherCatalogTasks'],
    queryFn: () => teacherTasksApi.getAll({ limit: 200 }).then(res => res.data),
  })

  // Объединённый список для предпросмотра
  const taskPreviewList = useMemo(() => {
    const catMap = {}
    if (allCatalogTasks) {
      allCatalogTasks.forEach(t => { catMap[t.id] = t })
    }
    return allTaskRefs.map(r => {
      if (r.type === 'custom') return { ...r, loaded: true }
      const full = catMap[r.id]
      return { ...r, loaded: !!full, data: full || null }
    })
  }, [allTaskRefs, allCatalogTasks])

  // Все задания отмечены по умолчанию
  const [selectedTasks, setSelectedTasks] = useState(() => allTaskRefs.map(r => r.id))
  const [expandedTask, setExpandedTask] = useState(null)
  const allSelected = selectedTasks.length === taskPreviewList.length

  const toggleTask = (refId) => {
    setSelectedTasks(prev =>
      prev.includes(refId) ? prev.filter(x => x !== refId) : [...prev, refId]
    )
  }

  const toggleAll = () => {
    if (allSelected) {
      setSelectedTasks([])
    } else {
      setSelectedTasks(taskPreviewList.map(r => r.id))
    }
  }

  const { data: dashboard } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })

  const assignMutation = useMutation({
    mutationFn: async (data) => {
      // Фильтруем task_ids и custom_tasks по выбору
      const selectedCatalogIds = selectedTasks.filter(id => typeof id === 'number')
      const selectedCustoms = []
      selectedTasks.forEach(id => {
        if (typeof id === 'string' && id.startsWith('custom_')) {
          const ci = parseInt(id.split('_')[1])
          if (preset.custom_tasks && preset.custom_tasks[ci]) {
            selectedCustoms.push(preset.custom_tasks[ci])
          }
        }
      })

      const hwRes = await homeworkApi.create({
        title: preset.name,
        description: preset.description,
        task_ids: selectedCatalogIds,
        custom_tasks: selectedCustoms.length > 0 ? selectedCustoms : null,
        student_ids: data.student_ids,
        deadline: data.deadline || null,
      })
      return hwRes.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherHomeworks'])
      toast.success('Домашнее задание выдано!')
      onClose()
    },
    onError: () => toast.error('Ошибка при выдаче'),
  })

  const students = dashboard?.students || []

  const toggleStudent = (id) => {
    setSelectedStudents(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  const handleAssign = () => {
    if (selectedStudents.length === 0) {
      toast.error('Выберите хотя бы одного ученика')
      return
    }
    if (selectedTasks.length === 0) {
      toast.error('Выберите хотя бы одно задание')
      return
    }
    assignMutation.mutate({
      student_ids: selectedStudents,
      deadline: deadline ? (deadline.includes('T') ? deadline : deadline + 'T23:59') : null,
    })
  }

  return (
    <div className="card border-primary-500/30">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">Выдать: {preset.name}</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      {preset.description && (
        <p className="text-sm text-gray-400 mb-4">{preset.description}</p>
      )}

      {/* Предпросмотр заданий */}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <label className="text-sm font-medium text-gray-400">
            Задания ({selectedTasks.length}/{taskPreviewList.length})
          </label>
          <button onClick={toggleAll}
            className="text-xs text-primary-400 hover:text-primary-300">
            {allSelected ? 'Снять все' : 'Выбрать все'}
          </button>
        </div>
        <div className="max-h-64 overflow-y-auto space-y-1 bg-dark-bg rounded-lg p-2">
          {taskPreviewList.map((ref, i) => {
            const isExpanded = expandedTask === ref.id
            const taskData = ref.type === 'custom' ? ref.data : ref.data
            return (
              <div key={ref.id} className={`rounded transition-colors ${
                selectedTasks.includes(ref.id)
                  ? 'bg-primary-500/10'
                  : 'hover:bg-dark-surface'
              }`}>
                <div className="flex items-center gap-2 p-2">
                  <input type="checkbox"
                    checked={selectedTasks.includes(ref.id)}
                    onChange={() => toggleTask(ref.id)}
                    className="rounded" />
                  <span className="text-xs text-gray-500 font-mono w-5">{i + 1}.</span>
                  {ref.type === 'custom' ? (
                    <>
                      <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-400 text-xs rounded">Своё</span>
                      <span className={`text-sm truncate flex-1 ${selectedTasks.includes(ref.id) ? 'text-white' : 'text-gray-500'}`}>{ref.data?.title || 'Задание'}</span>
                    </>
                  ) : (
                    <>
                      {taskData ? (
                        <>
                          <span className="px-1.5 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">№{taskData.number >= 19 && taskData.number <= 21 ? '19-21' : taskData.number}</span>
                          {taskData.sub_questions?.length > 0 && (
                            <span className="px-1.5 py-0.5 bg-purple-500/20 text-purple-400 text-xs rounded">+{taskData.sub_questions.length}</span>
                          )}
                          <span className={`text-sm truncate flex-1 ${selectedTasks.includes(ref.id) ? 'text-white' : 'text-gray-500'}`}>{taskData.title}</span>
                          <span className="text-xs text-gray-500">#{taskData.id}</span>
                        </>
                      ) : (
                        <span className="text-sm text-gray-500">Загрузка #{ref.id}...</span>
                      )}
                    </>
                  )}
                  <button type="button" onClick={() => setExpandedTask(isExpanded ? null : ref.id)}
                    className="text-gray-400 hover:text-primary-400 flex-shrink-0 p-0.5">
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
                {isExpanded && (
                  <div className="px-8 pb-3 pt-1 mx-2 mb-2 rounded bg-dark-surface/50 border border-dark-border/30 max-h-48 overflow-y-auto">
                    {taskData?.description ? (
                      <div className="prose prose-invert prose-sm max-w-none">
                        <MarkdownRenderer content={taskData.description} />
                      </div>
                    ) : (
                      <p className="text-gray-500 text-xs italic">Нет условия</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Дедлайн */}
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-1">Дедлайн (необязательно)</label>
        <DateTimeInput value={deadline} onChange={setDeadline}
          className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary-500" />
      </div>

      {/* Выбор учеников */}
      <div>
        <label className="block text-sm font-medium text-gray-400 mb-2">
          Ученики * ({selectedStudents.length} выбрано)
        </label>
        <div className="max-h-64 overflow-y-auto space-y-1 bg-dark-bg rounded-lg p-2">
          {students.length === 0 ? (
            <p className="text-gray-500 text-sm p-2">Нет учеников</p>
          ) : students.map(student => (
            <label key={student.id}
              className={`flex items-center gap-2 p-2 rounded cursor-pointer transition-colors ${
                selectedStudents.includes(student.id)
                  ? 'bg-primary-500/20 text-primary-400'
                  : 'hover:bg-dark-surface text-gray-300'
              }`}>
              <input type="checkbox" checked={selectedStudents.includes(student.id)}
                onChange={() => toggleStudent(student.id)} className="rounded" />
              <span className="text-sm">{student.full_name}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex gap-3 mt-4">
        <button onClick={onClose}
          className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">
          Отмена
        </button>
        <button onClick={handleAssign} disabled={assignMutation.isPending}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
          <Send className="w-4 h-4" />
          {assignMutation.isPending ? 'Выдача...' : 'Выдать'}
        </button>
      </div>
    </div>
  )
}

// Модалка решений учеников
function SubmissionsModal({ homeworkId, onClose }) {
  const { data: submissions, isLoading } = useQuery({
    queryKey: ['homeworkSubmissions', homeworkId],
    queryFn: () => homeworkApi.getSubmissions(homeworkId).then(res => res.data),
  })

  const queryClient = useQueryClient()
  const [commentText, setCommentText] = useState('')
  const [activeSubmission, setActiveSubmission] = useState(null)

  const commentMutation = useMutation({
    mutationFn: ({ submissionId, text }) =>
      homeworkApi.addComment(homeworkId, submissionId, { text }),
    onSuccess: () => {
      queryClient.invalidateQueries(['homeworkSubmissions', homeworkId])
      toast.success('Комментарий добавлен!')
      setCommentText('')
      setActiveSubmission(null)
    },
  })

  if (isLoading) {
    return (
      <div className="fixed inset-0 !mt-0 bg-black/50 flex items-center justify-center z-[100]">
        <div className="bg-dark-surface rounded-xl p-8">
          <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 !mt-0 bg-black/50 flex items-center justify-center z-[100] p-4">
      <div className="bg-dark-surface rounded-xl max-w-4xl w-full max-h-[80vh] overflow-hidden">
        <div className="p-4 border-b border-dark-border flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Решения учеников</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-white">✕</button>
        </div>

        <div className="p-4 overflow-y-auto max-h-[60vh] space-y-4">
          {submissions?.map((item) => (
            <div key={item.assignment_id} className="bg-dark-bg rounded-lg p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <span className="font-medium text-white">{item.student?.full_name}</span>
                  {item.student?.username && (
                    <span className="text-gray-400 text-sm ml-2">@{item.student.username}</span>
                  )}
                </div>
                <span className={`px-2 py-1 rounded text-xs ${
                  item.status === 'completed'
                    ? 'bg-green-500/20 text-green-400'
                    : 'bg-yellow-500/20 text-yellow-400'
                }`}>
                  {item.status === 'completed' ? 'Выполнено' : 'В процессе'}
                </span>
              </div>

              {item.submissions?.length > 0 ? (
                <div className="space-y-2">
                  {item.submissions.map((sub) => (
                    <div key={sub.id} className={`bg-dark-surface rounded p-3 border ${
                      sub.is_correct ? 'border-green-500/30' : sub.score > 0 ? 'border-yellow-500/30' : 'border-dark-border/50'
                    }`}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{sub.task_id}</span>
                          <span className="px-2 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {sub.task_number}</span>
                          {sub.task_topic && (
                            <span className="px-2 py-0.5 bg-dark-bg text-gray-400 text-xs rounded">{sub.task_topic}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {sub.is_correct !== null && (
                            <span className={`text-xs font-medium ${sub.is_correct ? 'text-green-400' : 'text-red-400'}`}>
                              {sub.is_correct ? '✓ Правильно' : '✕ Неверно'}
                            </span>
                          )}
                          {sub.score > 0 && <span className="text-xs text-yellow-400">{sub.score} б.</span>}
                        </div>
                      </div>

                      {sub.task_description && (
                        <div className="mb-3">
                          <MarkdownRenderer content={sub.task_description} />
                        </div>
                      )}

                      {sub.answers && (
                        <div className="mb-2">
                          <p className="text-sm text-gray-300">Ответ: <span className="text-white font-medium">{sub.answers.join(', ')}</span></p>
                          {sub.correct_answers && (
                            <p className="text-sm text-green-400">Правильный: <span className="font-medium">{sub.correct_answers.join(', ')}</span></p>
                          )}
                        </div>
                      )}

                      {sub.code && (
                        <div className="mt-2">
                          <p className="text-xs text-gray-500 mb-1">Код:</p>
                          <div className="rounded-lg overflow-hidden border border-dark-border">
                            <SyntaxHighlighter language="python" style={oneDark} customStyle={{margin: 0, fontSize: '12px', maxHeight: '300px'}}>
                              {sub.code}
                            </SyntaxHighlighter>
                          </div>
                        </div>
                      )}

                      {sub.student_comment && (
                        <div className="mt-2 p-2 bg-dark-bg rounded text-xs">
                          <span className="text-gray-500">Комментарий ученика:</span>{' '}
                          <span className="text-gray-300">{sub.student_comment}</span>
                        </div>
                      )}

                      {sub.comments && sub.comments.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {sub.comments.map((c, i) => (
                            <div key={i} className="p-2 bg-primary-500/10 rounded text-xs">
                              <span className="text-primary-400">{c.author}:</span>{' '}
                              <span className="text-gray-300">{c.text}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="mt-2 flex gap-2">
                        <input type="text" value={activeSubmission === sub.id ? commentText : ''}
                          onChange={(e) => { setActiveSubmission(sub.id); setCommentText(e.target.value) }}
                          onFocus={() => setActiveSubmission(sub.id)}
                          placeholder="Комментарий..."
                          className="flex-1 bg-dark-bg border border-dark-border rounded px-3 py-1 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
                        <button onClick={() => { if (commentText.trim()) commentMutation.mutate({ submissionId: sub.id, text: commentText }) }}
                          disabled={!commentText.trim()}
                          className="px-3 py-1 bg-primary-500/20 text-primary-400 rounded text-sm hover:bg-primary-500/30 disabled:opacity-50">
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">Нет решений</p>
              )}
            </div>
          ))}

          {submissions?.length === 0 && (
            <p className="text-gray-500 text-center py-8">Нет назначенных учеников</p>
          )}
        </div>
      </div>
    </div>
  )
}

// Детали одного решения
function SubmissionDetail({ sub, homeworkId }) {
  const queryClient = useQueryClient()
  const [commentText, setCommentText] = useState('')

  const commentMutation = useMutation({
    mutationFn: ({ submissionId, text }) =>
      homeworkApi.addComment(homeworkId, submissionId, { text }),
    onSuccess: () => {
      queryClient.invalidateQueries(['homeworkSubmissions', homeworkId])
      toast.success('Комментарий добавлен!')
      setCommentText('')
    },
  })

  return (
    <div className={`p-3 rounded-lg border text-sm ${
      sub.is_correct ? 'border-green-500/30 bg-green-500/5' : 'border-dark-border/50 bg-dark-bg'
    }`}>
      {/* Заголовок задания */}
      <div className="flex items-center gap-2 mb-2">
        <span className="px-2 py-0.5 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{sub.task_id}</span>
        <span className="px-2 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {sub.task_number}</span>
        {sub.task_topic && <span className="px-2 py-0.5 bg-dark-surface text-gray-400 text-xs rounded">{sub.task_topic}</span>}
        <span className="flex-1" />
        <span className={`font-medium ${sub.is_correct ? 'text-green-400' : 'text-red-400'}`}>
          {sub.is_correct ? `✓ ${sub.score} б.` : `✕ ${sub.score || 0} б.`}
        </span>
      </div>

      {/* Описание задания */}
      {sub.task_description && (
        <div className="mb-2">
          <MarkdownRenderer content={sub.task_description} />
        </div>
      )}

      {/* Картинки задания */}
      {sub.task_images?.length > 0 && (
        <div className="flex gap-1 flex-wrap mb-2">
          {sub.task_images.map((img, i) => (
            <img key={i} src={img} alt="" className="max-h-16 rounded border border-dark-border/50" />
          ))}
        </div>
      )}

      {/* Файлы задания */}
      {sub.task_attachments?.length > 0 && (
        <div className="mb-2 space-y-1">
          {sub.task_attachments.map((att, i) => (
            <a key={i} href={att.path} target="_blank" rel="noreferrer"
              className="flex items-center gap-1 text-primary-400 hover:text-primary-300 text-xs">
              <FileText className="w-3 h-3" />{att.filename}
            </a>
          ))}
        </div>
      )}

      {/* Ответ ученика */}
      {sub.answers && sub.answers.length > 0 && (
        <div className="mb-2">
          <span className="text-gray-500 text-xs">Ответ ученика: </span>
          <span className="text-white font-medium">{sub.answers.join(', ')}</span>
        </div>
      )}

      {/* Правильный ответ */}
      {sub.correct_answers && sub.correct_answers.length > 0 && (
        <div className="mb-2">
          <span className="text-gray-500 text-xs">Правильный ответ: </span>
          <span className="text-green-400 font-medium">{sub.correct_answers.join(', ')}</span>
        </div>
      )}

      {/* Код ученика */}
      {sub.code && (
        <div className="mb-2">
          <p className="text-xs text-gray-500 mb-1">Код ученика:</p>
          <div className="rounded-lg overflow-hidden border border-dark-border">
            <SyntaxHighlighter language="python" style={oneDark} customStyle={{margin: 0, fontSize: '12px', maxHeight: '300px'}}>
              {sub.code}
            </SyntaxHighlighter>
          </div>
        </div>
      )}

      {/* Файл ученика */}
      {sub.file_url && (
        <div className="mb-2">
          <a href={sub.file_url} target="_blank" rel="noreferrer"
            className="flex items-center gap-1 text-primary-400 hover:text-primary-300 text-xs">
            <FileText className="w-3 h-3" />{sub.file_name || 'Файл ученика'}
          </a>
        </div>
      )}

      {/* Комментарий ученика */}
      {sub.student_comment && (
        <div className="mb-2 p-2 bg-dark-surface rounded text-xs">
          <span className="text-gray-500">Комментарий ученика:</span>{' '}
          <span className="text-gray-300">{sub.student_comment}</span>
        </div>
      )}

      {/* Комментарии преподавателя */}
      {sub.comments && sub.comments.length > 0 && (
        <div className="mb-2 space-y-1">
          {sub.comments.map((c, i) => (
            <div key={i} className="p-2 bg-primary-500/10 rounded text-xs">
              <span className="text-primary-400">{c.author}:</span>{' '}
              <span className="text-gray-300">{c.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Ввод комментария */}
      <div className="flex gap-2 mt-2">
        <input type="text" value={commentText} onChange={(e) => setCommentText(e.target.value)}
          placeholder="Комментарий..."
          className="flex-1 bg-dark-surface border border-dark-border rounded px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-primary-500" />
        <button onClick={() => { if (commentText.trim()) commentMutation.mutate({ submissionId: sub.id, text: commentText }) }}
          disabled={!commentText.trim() || commentMutation.isPending}
          className="px-3 py-1.5 bg-primary-500/20 text-primary-400 rounded text-xs hover:bg-primary-500/30 disabled:opacity-50">
          <MessageSquare className="w-3 h-3" />
        </button>
      </div>
    </div>
  )
}

export default function TeacherHomeworkPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const preselectedStudent = searchParams.get('student')
  const [expandedId, setExpandedId] = useState(null)
  const [assignPreset, setAssignPreset] = useState(null)
  const [groupBy, setGroupBy] = useState('none')
  const [presetsCollapsed, setPresetsCollapsed] = useState(!preselectedStudent)
  const [extendingDeadline, setExtendingDeadline] = useState(null) // {assignmentId, homeworkId, currentDeadline}
  const [newDeadline, setNewDeadline] = useState('')

  // Пресеты ДЗ
  const { data: presets } = useQuery({
    queryKey: ['homeworkPresets'],
    queryFn: () => teacherPresetsApi.getHomeworkPresets().then(res => res.data),
  })

  // Плоский список выдач
  const { data: assignments, isLoading } = useQuery({
    queryKey: ['teacherAssignments'],
    queryFn: () => homeworkApi.getMyAssignments().then(res => res.data),
  })

  // Детали по конкретной выдаче (решения учеников)
  const [detailHomeworkId, setDetailHomeworkId] = useState(null)
  const { data: detailData } = useQuery({
    queryKey: ['homeworkSubmissions', detailHomeworkId],
    queryFn: () => homeworkApi.getSubmissions(detailHomeworkId).then(res => res.data),
    enabled: !!detailHomeworkId,
  })

  // Мутация для продления дедлайна
  const extendDeadlineMutation = useMutation({
    mutationFn: async ({ homeworkId, assignmentId, deadline }) => {
      if (assignmentId) {
        return homeworkApi.extendAssignmentDeadline(homeworkId, assignmentId, { deadline }).then(res => res.data)
      } else {
        return homeworkApi.extendDeadline(homeworkId, { deadline }).then(res => res.data)
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherAssignments'])
      setExtendingDeadline(null)
      setNewDeadline('')
      toast.success('Дедлайн продлён')
    },
    onError: () => toast.error('Ошибка при продлении дедлайна'),
  })

  const [displayLimit, setDisplayLimit] = useState(20)
  const observerTarget = useRef(null)

  useEffect(() => {
    setDisplayLimit(20)
  }, [groupBy])

  const paginatedAssignments = useMemo(() => {
    if (!assignments) return []
    return assignments.slice(0, displayLimit)
  }, [assignments, displayLimit])

  const totalAssignments = assignments?.length || 0
  const hasMore = displayLimit < totalAssignments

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

  // Группировка
  const groupedAssignments = useMemo(() => {
    if (!paginatedAssignments) return {}
    if (groupBy === 'none') return { 'all': paginatedAssignments }

    const groups = {}
    paginatedAssignments.forEach(a => {
      const key = groupBy === 'student' ? `${a.student?.full_name || 'Неизвестный'} (${a.student?.id})` : a.homework_title
      if (!groups[key]) groups[key] = []
      groups[key].push(a)
    })
    return groups
  }, [paginatedAssignments, groupBy])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  const formatDateTime = (iso) => {
    if (!iso) return '—'
    const d = new Date(iso)
    return `${d.toLocaleDateString('ru-RU')} ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} МСК`
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Домашние задания</h1>
        <p className="text-gray-400 text-sm">Выберите пресет и выдайте ученику</p>
        {preselectedStudent && (
          <p className="text-primary-400 text-sm mt-1">
            Ученик предвыбран (ID: {preselectedStudent}). Выберите ДЗ для выдачи.
          </p>
        )}
      </div>

      {/* Форма выдачи из пресета */}
      {assignPreset && (
        <AssignFromPresetForm
          preset={assignPreset}
          preselectedStudent={preselectedStudent}
          onClose={() => { setAssignPreset(null); setSearchParams({}); queryClient.invalidateQueries(['teacherAssignments']) }}
        />
      )}

      {/* Пресеты для выдачи */}
      {presets && presets.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between cursor-pointer"
            onClick={() => setPresetsCollapsed(!presetsCollapsed)}>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-primary-400" />
              Готовые ДЗ ({presets.length})
            </h2>
            <ChevronDown className={`w-5 h-5 text-gray-400 transition-transform ${presetsCollapsed ? '' : 'rotate-180'}`} />
          </div>
          {!presetsCollapsed && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
              {presets.map(preset => (
                <div key={preset.id} className="p-3 bg-dark-bg rounded-lg border border-dark-border/50 hover:border-primary-500/50 transition-colors cursor-pointer"
                  onClick={() => setAssignPreset(preset)}>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <h3 className="text-white font-medium text-sm">{preset.name}</h3>
                      {preset.is_private && (
                        <span className="ml-1.5 px-1.5 py-0.5 bg-red-500/20 text-red-400 text-xs rounded">Приватная</span>
                      )}
                      {preset.description && (
                        <p className="text-gray-400 text-xs mt-1 line-clamp-2">{preset.description}</p>
                      )}
                      <div className="flex items-center gap-2 mt-2 text-xs text-gray-500">
                        <span>{preset.task_ids?.length || preset.task_order?.length || 0} заданий</span>
                      </div>
                    </div>
                    <Send className="w-4 h-4 text-primary-400 flex-shrink-0" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Выданные ДЗ */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-white">
            Выданные задания ({assignments?.length || 0})
          </h2>

          {/* Группировка */}
          {assignments?.length > 0 && (
            <div className="flex gap-1 bg-dark-bg rounded-lg p-1">
              <button onClick={() => setGroupBy('none')}
                className={`px-3 py-1 rounded text-xs transition-colors ${
                  groupBy === 'none' ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'
                }`}>
                Все
              </button>
              <button onClick={() => setGroupBy('student')}
                className={`flex items-center gap-1 px-3 py-1 rounded text-xs transition-colors ${
                  groupBy === 'student' ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'
                }`}>
                <Users className="w-3 h-3" /> По ученику
              </button>
              <button onClick={() => setGroupBy('homework')}
                className={`flex items-center gap-1 px-3 py-1 rounded text-xs transition-colors ${
                  groupBy === 'homework' ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'
                }`}>
                <ClipboardList className="w-3 h-3" /> По ДЗ
              </button>
            </div>
          )}
        </div>

        {!assignments?.length ? (
          <div className="card text-center py-8">
            <BookOpen className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <p className="text-gray-400">Пока нет выданных заданий</p>
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(groupedAssignments).map(([groupKey, groupItems]) => (
              <div key={groupKey}>
                {/* Заголовок группы */}
                {groupBy !== 'none' && (
                  <div className="flex items-center gap-2 mb-2 px-1">
                    {groupBy === 'student' ? <Users className="w-4 h-4 text-primary-400" /> : <ClipboardList className="w-4 h-4 text-primary-400" />}
                    <span className="text-sm font-medium text-primary-400">{groupKey}</span>
                    <span className="text-xs text-gray-500">({groupItems.length})</span>
                  </div>
                )}

                <div className="space-y-2">
                  {groupItems.map(a => {
                    const isExpanded = expandedId === a.assignment_id
                    const statusColor = a.status === 'completed'
                      ? 'bg-green-500/20 text-green-400'
                      : a.status === 'in_progress'
                        ? 'bg-yellow-500/20 text-yellow-400'
                        : 'bg-gray-500/20 text-gray-400'
                    const statusText = a.status === 'completed' ? 'Выполнено'
                      : a.status === 'in_progress' ? 'В работе'
                      : 'Ожидает'

                    return (
                      <div key={a.assignment_id} className="card">
                        {/* Основная строка */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 cursor-pointer"
                          onClick={() => {
                            if (isExpanded) { setExpandedId(null); setDetailHomeworkId(null) }
                            else { setExpandedId(a.assignment_id); setDetailHomeworkId(a.homework_id) }
                          }}>
                          <div className="flex items-center gap-3 w-full sm:w-auto flex-1 min-w-0">
                            {/* Ученик */}
                            <div className="w-8 h-8 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                              {a.student?.full_name?.[0] || '?'}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-white font-medium text-sm truncate">{a.student?.full_name}</span>
                                <span className="text-gray-500 text-xs">#{a.student?.id}</span>
                              </div>
                              <div className="text-white font-medium text-sm break-words mt-0.5">
                                {a.homework_title}
                              </div>
                              <div className="text-gray-500 text-[11px]">
                                {formatDateTime(a.assigned_at)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50">
                            {/* Статус */}
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusColor}`}>
                              {statusText}
                            </span>

                            {/* Прогресс */}
                            <div className="text-right flex-shrink-0">
                              <div className="text-sm font-medium text-white">
                                {a.total_score}/{a.max_score}
                              </div>
                              <div className="text-xs text-gray-500">
                                {a.submitted_count}/{a.task_count} задач
                              </div>
                            </div>

                            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                          </div>
                        </div>

                        {/* Дедлайн и управление им (доступно на любых экранах) */}
                        {(a.deadline || a.status !== 'completed') && (
                          <div className="mt-2 pt-2 border-t border-dark-border/40 flex items-center justify-between text-xs">
                            {a.deadline ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {a.is_overdue ? (
                                  <span className="text-red-400 font-medium">Просрочено {new Date(a.deadline).toLocaleDateString('ru-RU')} {new Date(a.deadline).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} МСК</span>
                                ) : (
                                  <span className="text-yellow-400">
                                    до {new Date(a.deadline).toLocaleDateString('ru-RU')} МСК
                                  </span>
                                )}
                                {a.status !== 'completed' && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setExtendingDeadline({
                                        assignmentId: a.assignment_id,
                                        homeworkId: a.homework_id,
                                        currentDeadline: a.deadline
                                      })
                                      setNewDeadline(a.deadline || '')
                                    }}
                                    className="text-primary-400 hover:text-primary-300 ml-1 underline"
                                  >
                                    Продлить
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-gray-500">Дедлайн не установлен</span>
                            )}

                            {!a.deadline && a.status !== 'completed' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setExtendingDeadline({
                                    assignmentId: a.assignment_id,
                                    homeworkId: a.homework_id,
                                    currentDeadline: null
                                  })
                                  setNewDeadline('')
                                }}
                                className="text-primary-400 hover:text-primary-300 underline ml-auto"
                              >
                                Установить дедлайн
                              </button>
                            )}
                          </div>
                        )}

                        {/* Развёрнутые детали */}
                        {isExpanded && (
                          <div className="mt-3 pt-3 border-t border-dark-border/50 space-y-3">
                            {/* Информация */}
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Заданий</p>
                                <p className="font-medium">{a.task_count}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Решено</p>
                                <p className="font-medium">{a.submitted_count}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Верных</p>
                                <p className="font-medium text-green-400">{a.correct_count}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Выдано</p>
                                <p className="font-medium text-xs">{formatDateTime(a.assigned_at)}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Дедлайн</p>
                                <p className="font-medium text-xs">{a.deadline ? formatDateTime(a.deadline) : '—'}</p>
                              </div>
                            </div>

                            {/* Прогресс-бар */}
                            <div>
                              <div className="flex justify-between text-xs text-gray-500 mb-1">
                                <span>Прогресс</span>
                                <span>{a.max_score > 0 ? Math.round(a.total_score / a.max_score * 100) : 0}%</span>
                              </div>
                              <div className="h-2 bg-dark-bg rounded-full overflow-hidden">
                                <div className="h-full bg-gradient-to-r from-primary-500 to-green-500 rounded-full transition-all"
                                  style={{ width: `${a.max_score > 0 ? Math.min(100, a.total_score / a.max_score * 100) : 0}%` }} />
                              </div>
                            </div>

                            {/* Детали по каждому заданию */}
                            {detailData && detailData.find(d => d.assignment_id === a.assignment_id)?.submissions?.length > 0 ? (
                              <div className="space-y-2">
                                <p className="text-xs text-gray-500 font-medium">Детали по заданиям:</p>
                                {detailData.find(d => d.assignment_id === a.assignment_id).submissions.map(sub => (
                                  <SubmissionDetail key={sub.id} sub={sub} homeworkId={a.homework_id} />
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-gray-500 text-center py-2">Нет решений</p>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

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
              ) : totalAssignments > 0 ? (
                <span className="text-gray-500 text-sm">Все домашние задания загружены</span>
              ) : null}
            </div>
          </div>
        )}

      {/* Модалка продления дедлайна */}
      {extendingDeadline && (
        <div className="fixed inset-0 !mt-0 bg-black/60 flex items-center justify-center z-[100] p-4" onClick={() => setExtendingDeadline(null)}>
          <div className="bg-dark-surface rounded-xl p-6 max-w-md w-full" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-white mb-4">Продлить дедлайн</h3>
            <DateTimeInput
              value={newDeadline}
              onChange={setNewDeadline}
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary-500"
            />
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => setExtendingDeadline(null)}
                className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors"
              >
                Отмена
              </button>
              <button
                onClick={() => {
                  if (!newDeadline) {
                    toast.error('Укажите дату')
                    return
                  }
                  const deadline = newDeadline.includes('T') ? newDeadline : newDeadline + 'T23:59'
                  extendDeadlineMutation.mutate({
                    homeworkId: extendingDeadline.homeworkId,
                    assignmentId: extendingDeadline.assignmentId,
                    deadline
                  })
                }}
                disabled={extendDeadlineMutation.isPending}
                className="flex-1 px-4 py-2 bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition-colors disabled:opacity-50"
              >
                {extendDeadlineMutation.isPending ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}
