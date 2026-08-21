import { useState, useEffect, useMemo, useRef } from 'react'
import { DateTimeInput } from '../utils/dateUtils'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { variantsApi, attemptsApi, statisticsApi, teacherPresetsApi } from '../api/api'
import {
  Target, Users, Clock, CheckCircle, ChevronDown, ChevronRight,
  Send, ClipboardList, AlertCircle, Play, Calendar, Code, FileText
} from 'lucide-react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import MarkdownRenderer from '../components/MarkdownRenderer'
import toast from 'react-hot-toast'

// Таблица конвертации первичных баллов во вторичные
const SCORE_CONVERSION = {
  0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
  11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
  21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
}

function convertToSecondary(primary) {
  return SCORE_CONVERSION[Math.min(Math.max(0, primary), 29)] || 0
}

// Форма назначения варианта
function AssignVariantForm({ variant, preselectedStudent, onClose }) {
  const queryClient = useQueryClient()
  const [selectedStudents, setSelectedStudents] = useState(
    preselectedStudent ? [parseInt(preselectedStudent)] : []
  )
  const [deadline, setDeadline] = useState('')

  const { data: dashboard } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })

  const assignMutation = useMutation({
    mutationFn: async (data) => {
      const res = await variantsApi.assignVariant({
        variant_id: variant.id,
        student_ids: data.student_ids,
        deadline: data.deadline || null,
      })
      return res.data
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries(['variantAssignments'])
      toast.success(`Вариант назначен ${res.assigned} ученику(ам)!`)
      onClose()
    },
    onError: () => toast.error('Ошибка при назначении'),
  })

  const students = dashboard?.students || []

  const toggleStudent = (id) => {
    setSelectedStudents(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  return (
    <div className="card border-primary-500/30">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-white">Назначить: {variant.title || variant.name}</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-white">✕</button>
      </div>

      <div className="text-sm text-gray-400 mb-3">
        Заданий: {variant.task_ids?.length || 0}
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-400 mb-1">Дедлайн</label>
        <DateTimeInput value={deadline} onChange={setDeadline}
          className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary-500" />
      </div>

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
        <button onClick={onClose} className="flex-1 px-4 py-2 bg-dark-bg text-gray-400 rounded-lg hover:text-white transition-colors">
          Отмена
        </button>
        <button onClick={() => {
          if (selectedStudents.length === 0) { toast.error('Выберите учеников'); return }
          assignMutation.mutate({ student_ids: selectedStudents, deadline: deadline ? (deadline.includes('T') ? deadline : deadline + 'T23:59') : null })
        }} disabled={assignMutation.isPending}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
          <Send className="w-4 h-4" />
          {assignMutation.isPending ? 'Назначение...' : 'Назначить'}
        </button>
      </div>
    </div>
  )
}

export default function TeacherVariantPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [expandedId, setExpandedId] = useState(null)
  const [assignVariant, setAssignVariant] = useState(null)
  const [groupBy, setGroupBy] = useState('none')
  const [presetsCollapsed, setPresetsCollapsed] = useState(true)
  const [showAllVariants, setShowAllVariants] = useState(false)
  const preselectedStudent = searchParams.get('student')
  const [extendingDeadline, setExtendingDeadline] = useState(null)
  const [newDeadline, setNewDeadline] = useState('')

  // Пресеты вариантов
  const { data: presets } = useQuery({
    queryKey: ['variantPresets'],
    queryFn: () => teacherPresetsApi.getVariantPresets().then(res => res.data),
  })

  // Плоский список назначений
  const { data: assignments, isLoading } = useQuery({
    queryKey: ['variantAssignments'],
    queryFn: () => variantsApi.getAssignments().then(res => res.data),
  })

  // Детали попытки
  const [detailAttemptId, setDetailAttemptId] = useState(null)
  const { data: attemptDetails } = useQuery({
    queryKey: ['attemptDetails', detailAttemptId],
    queryFn: () => variantsApi.getAttemptDetails(detailAttemptId).then(res => res.data),
    enabled: !!detailAttemptId,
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
      const key = groupBy === 'student' ? `${a.student?.full_name || 'Неизвестный'} (${a.student?.id})` : a.variant_title
      if (!groups[key]) groups[key] = []
      groups[key].push(a)
    })
    return groups
  }, [paginatedAssignments, groupBy])

  // Мутация для продления дедлайна
  const extendDeadlineMutation = useMutation({
    mutationFn: async ({ attemptId, deadline }) => {
      return attemptsApi.extendDeadline(attemptId, { deadline }).then(res => res.data)
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['variantAssignments'])
      setExtendingDeadline(null)
      setNewDeadline('')
      toast.success('Дедлайн продлён')
    },
    onError: (err) => {
      const detail = err?.response?.data?.detail || err?.message || 'неизвестная ошибка'
      console.error('Ошибка продления дедлайна:', err)
      toast.error(`Ошибка при продлении дедлайна: ${detail}`)
    },
  })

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

  const formatTime = (seconds) => {
    if (!seconds) return '—'
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    if (h > 0) return `${h}ч ${m}мин`
    return `${m} мин`
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Пробные варианты</h1>
        <p className="text-gray-400 text-sm">Назначайте варианты ученикам и отслеживайте результаты</p>
        {preselectedStudent && (
          <p className="text-primary-400 text-sm mt-1">
            Ученик предвыбран (ID: {preselectedStudent}). Выберите вариант для назначения.
          </p>
        )}
      </div>

      {/* Форма назначения */}
      {assignVariant && (
        <AssignVariantForm
          variant={assignVariant}
          preselectedStudent={preselectedStudent}
          onClose={() => { setAssignVariant(null); setSearchParams({}); queryClient.invalidateQueries(['variantAssignments']) }}
        />
      )}

      {/* Пресеты вариантов */}
      {presets && presets.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between cursor-pointer"
            onClick={() => setPresetsCollapsed(!presetsCollapsed)}>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Target className="w-5 h-5 text-primary-400" />
              Готовые варианты ({presets.length})
            </h2>
            <ChevronDown className={`w-5 h-5 text-gray-400 transition-transform ${presetsCollapsed ? '' : 'rotate-180'}`} />
          </div>
          {!presetsCollapsed && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
              {presets.map(preset => (
                <div key={preset.id} className="p-3 bg-dark-bg rounded-lg border border-dark-border/50 hover:border-primary-500/50 transition-colors cursor-pointer"
                  onClick={() => setAssignVariant(preset)}>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <h3 className="text-white font-medium text-sm">{preset.name}</h3>
                      {preset.description && (
                        <p className="text-gray-400 text-xs mt-1 line-clamp-2">{preset.description}</p>
                      )}
                      <div className="flex items-center gap-2 mt-2 text-xs text-gray-500">
                        <span>{preset.task_ids?.length || 0} заданий</span>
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

      {/* Назначенные варианты */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-white">
            Назначенные варианты ({assignments?.length || 0})
          </h2>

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
              <button onClick={() => setGroupBy('variant')}
                className={`flex items-center gap-1 px-3 py-1 rounded text-xs transition-colors ${
                  groupBy === 'variant' ? 'bg-primary-500/20 text-primary-400' : 'text-gray-400 hover:text-white'
                }`}>
                <Target className="w-3 h-3" /> По варианту
              </button>
            </div>
          )}
        </div>

        {!assignments?.length ? (
          <div className="card text-center py-8">
            <Target className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <p className="text-gray-400">Пока нет назначенных вариантов</p>
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(groupedAssignments).map(([groupKey, groupItems]) => (
              <div key={groupKey}>
                {groupBy !== 'none' && (
                  <div className="flex items-center gap-2 mb-2 px-1">
                    {groupBy === 'student' ? <Users className="w-4 h-4 text-primary-400" /> : <Target className="w-4 h-4 text-primary-400" />}
                    <span className="text-sm font-medium text-primary-400">{groupKey}</span>
                    <span className="text-xs text-gray-500">({groupItems.length})</span>
                  </div>
                )}

                <div className="space-y-2">
                  {groupItems.map(a => {
                    const isExpanded = expandedId === a.attempt_id
                    const statusColor = a.status === 'completed' ? 'bg-green-500/20 text-green-400'
                      : a.status === 'in_progress' ? 'bg-yellow-500/20 text-yellow-400'
                      : 'bg-blue-500/20 text-blue-400'
                    const statusText = a.status === 'completed' ? 'Завершён'
                      : a.status === 'in_progress' ? 'В работе'
                      : 'Назначен'

                    return (
                      <div key={a.attempt_id} className="card">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 cursor-pointer"
                          onClick={() => {
                            if (isExpanded) { setExpandedId(null); setDetailAttemptId(null) }
                            else { setExpandedId(a.attempt_id); if (a.is_completed) setDetailAttemptId(a.attempt_id) }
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
                                {a.variant_title}
                              </div>
                              <div className="text-gray-500 text-[11px]">
                                {formatDateTime(a.started_at)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-dark-border/50">
                            {/* Статус */}
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusColor}`}>
                              {statusText}
                            </span>

                            {/* Баллы */}
                            {a.is_completed && (
                              <div className="text-right flex-shrink-0">
                                <div className="text-sm font-medium text-white">
                                  {a.total_score} / {convertToSecondary(a.total_score)}
                                </div>
                                <div className="text-xs text-gray-500">перв. / втор.</div>
                              </div>
                            )}

                            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                          </div>
                        </div>

                        {/* Дедлайн и управление им (доступно на любых экранах) */}
                        {!a.is_completed && (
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
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setExtendingDeadline({
                                      attemptId: a.attempt_id,
                                      currentDeadline: a.deadline
                                    })
                                    setNewDeadline(a.deadline || '')
                                  }}
                                  className="text-primary-400 hover:text-primary-300 ml-1 underline"
                                >
                                  Продлить
                                </button>
                              </div>
                            ) : (
                              <span className="text-gray-500">Дедлайн не установлен</span>
                            )}

                            {!a.deadline && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setExtendingDeadline({
                                    attemptId: a.attempt_id,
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
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Статус</p>
                                <p className="font-medium">{statusText}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Время</p>
                                <p className="font-medium">{formatTime(a.total_time_seconds)}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Назначен</p>
                                <p className="font-medium text-xs">{formatDateTime(a.started_at)}</p>
                              </div>
                              <div className="p-2 bg-dark-bg rounded">
                                <p className="text-gray-500 text-xs">Дедлайн</p>
                                <p className="font-medium text-xs">{a.deadline ? formatDateTime(a.deadline) : '—'}</p>
                              </div>
                            </div>

                            {a.is_completed && (
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                                <div className="p-3 bg-dark-bg rounded-lg border border-green-500/30">
                                  <p className="text-gray-500 text-xs mb-1">Первичный балл</p>
                                  <p className="text-2xl font-bold text-white">{a.total_score}<span className="text-sm text-gray-500"> / 29</span></p>
                                </div>
                                <div className="p-3 bg-dark-bg rounded-lg border border-primary-500/30">
                                  <p className="text-gray-500 text-xs mb-1">Вторичный балл</p>
                                  <p className="text-2xl font-bold text-primary-400">{a.secondary_score}<span className="text-sm text-gray-500"> / 100</span></p>
                                </div>
                                <div className="p-3 bg-dark-bg rounded-lg border border-dark-border/50">
                                  <p className="text-gray-500 text-xs mb-1">Завершён</p>
                                  <p className="font-medium">{formatDateTime(a.completed_at)}</p>
                                </div>
                              </div>
                            )}

                            {/* Детали решений */}
                            {a.is_completed && attemptDetails && attemptDetails.attempt_id === a.attempt_id && (
                              <div className="space-y-2">
                                <p className="text-xs text-gray-500 font-medium">Детали по заданиям:</p>
                                {attemptDetails.tasks?.map((t, i) => (
                                  <div key={i} className={`p-3 rounded-lg border text-sm ${
                                    t.is_correct ? 'border-green-500/30 bg-green-500/5' : 'border-dark-border/50 bg-dark-bg'
                                  }`}>
                                    {/* Заголовок */}
                                    <div className="flex items-center gap-2 mb-2">
                                      <span className="px-2 py-0.5 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{t.task_id}</span>
                                      <span className="px-2 py-0.5 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {t.task_number >= 19 && t.task_number <= 21 ? '19-21' : t.task_number}</span>
                                      {t.task_topic && <span className="px-2 py-0.5 bg-dark-surface text-gray-400 text-xs rounded">{t.task_topic}</span>}
                                      {t.is_code_task && <span className="px-2 py-0.5 bg-green-500/20 text-green-400 text-xs rounded"><Code className="w-3 h-3 inline mr-1" />Код</span>}
                                      <span className="flex-1" />
                                      <span className={`font-medium ${t.is_correct ? 'text-green-400' : 'text-red-400'}`}>
                                        {t.is_correct ? `✓ ${t.score}/${t.max_score}` : `✕ ${t.score}/${t.max_score}`}
                                      </span>
                                    </div>

                                    {/* Описание задания (Markdown) */}
                                    {t.task_description && (
                                      <div className="mb-2 text-xs">
                                        <MarkdownRenderer content={t.task_description} />
                                      </div>
                                    )}

                                    {/* Изображения задания */}
                                    {t.task_images?.length > 0 && (
                                      <div className="flex gap-1 flex-wrap mb-2">
                                        {t.task_images.map((img, i) => (
                                          <img key={i} src={img} alt="" className="max-h-16 rounded border border-dark-border/50" />
                                        ))}
                                      </div>
                                    )}

                                    {/* Файлы задания */}
                                    {t.task_attachments?.length > 0 && (
                                      <div className="mb-2 space-y-1">
                                        {t.task_attachments.map((att, i) => (
                                          <a key={i} href={att.path} target="_blank" rel="noreferrer"
                                            className="flex items-center gap-1 text-primary-400 hover:text-primary-300 text-xs">
                                            <FileText className="w-3 h-3" />{att.filename}
                                          </a>
                                        ))}
                                      </div>
                                    )}

                                    {/* Ответ ученика */}
                                    <div className="mb-1">
                                      <span className="text-gray-500 text-xs">Ответ ученика: </span>
                                      <span className={`font-medium ${t.is_correct ? 'text-green-400' : 'text-red-400'}`}>
                                        {t.student_answers?.join(', ') || '—'}
                                      </span>
                                    </div>

                                    {/* Правильный ответ */}
                                    {t.correct_answers?.length > 0 && (
                                      <div className="mb-1">
                                        <span className="text-gray-500 text-xs">Правильный ответ: </span>
                                        <span className="text-green-400 font-medium">{t.correct_answers.join(', ')}</span>
                                      </div>
                                    )}

                                    {/* Код ученика */}
                                    {t.student_code && (
                                      <div className="mt-2">
                                        <p className="text-xs text-gray-500 mb-1">Код ученика:</p>
                                        <div className="rounded-lg overflow-hidden border border-dark-border">
                                          <SyntaxHighlighter language="python" style={oneDark} customStyle={{margin: 0, fontSize: '12px', maxHeight: '300px'}}>
                                            {t.student_code}
                                          </SyntaxHighlighter>
                                        </div>
              </div>
                                    )}

                                    {/* Файл ученика */}
                                    {t.student_file_url && (
                                      <div className="mt-2">
                                        <a href={t.student_file_url} target="_blank" rel="noreferrer"
                                          className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                                          <FileText className="w-4 h-4" />{t.student_file_name || 'Файл ученика'}
                                        </a>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {!a.is_completed && a.status === 'assigned' && (
                              <div className="text-center py-2 text-sm text-gray-500">
                                Ученик ещё не начал выполнение
                              </div>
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
                <span className="text-gray-500 text-sm">Все варианты загружены</span>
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
                    attemptId: extendingDeadline.attemptId,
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
