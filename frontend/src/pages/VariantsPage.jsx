import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Target, Play, Calendar, Clock, CheckCircle, ChevronDown,
  AlertCircle, FileText, Send, Code
} from 'lucide-react'
import { variantsApi, attemptsApi } from '../api/api'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import MarkdownRenderer from '../components/MarkdownRenderer'
import toast from 'react-hot-toast'

// Таблица конвертации
const SCORE_CONVERSION = {
  0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
  11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
  21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
}

function convertToSecondary(primary) {
  return SCORE_CONVERSION[Math.min(Math.max(0, primary), 29)] || 0
}

function VariantsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [expandedId, setExpandedId] = useState(null)
  const [detailAttemptId, setDetailAttemptId] = useState(null)
  const [displayLimit, setDisplayLimit] = useState(20)
  const observerTarget = useRef(null)

  // Назначенные варианты
  const { data: assignedVariants, isLoading } = useQuery({
    queryKey: ['myAssignedVariants'],
    queryFn: () => variantsApi.getMyAssigned().then(res => res.data),
    refetchOnWindowFocus: true,
  })

  const totalVariants = assignedVariants?.length || 0
  const hasMore = displayLimit < totalVariants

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

  // Детали попытки
  const { data: attemptDetails } = useQuery({
    queryKey: ['attemptDetails', detailAttemptId],
    queryFn: () => variantsApi.getAttemptDetails(detailAttemptId).then(res => res.data),
    enabled: !!detailAttemptId,
  })

  // Начать вариант
  const startMutation = useMutation({
    mutationFn: ({ variantId, attemptId }) => attemptsApi.createAttempt(variantId, attemptId),
    onSuccess: (res) => {
      toast.success('Вариант начат!')
      navigate(`/attempt/${res.data.id}`)
    },
    onError: () => toast.error('Ошибка при запуске варианта'),
  })

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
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

  const activeVariants = assignedVariants?.filter(v => v.status !== 'completed') || []
  const completedVariants = (assignedVariants?.filter(v => v.status === 'completed') || [])
    .sort((a, b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0))

  const paginatedActive = activeVariants.slice(0, displayLimit)
  const paginatedCompleted = completedVariants.slice(0, displayLimit)

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-3xl font-bold mb-2">Варианты</h1>
        <p className="text-gray-400">
          Пробные варианты ЕГЭ — назначенные преподавателем
        </p>
      </div>

      {!assignedVariants?.length ? (
        <div className="card text-center py-12">
          <Target className="w-16 h-16 mx-auto mb-4 text-gray-600" />
          <h3 className="text-xl font-semibold mb-2">Нет назначенных вариантов</h3>
          <p className="text-gray-400">Преподаватель ещё не назначил вам варианты</p>
        </div>
      ) : (
        <>
          {/* Активные варианты */}
          {activeVariants.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Clock className="w-5 h-5 text-yellow-400" />
                Активные ({activeVariants.length})
              </h2>

              {paginatedActive.map(v => {
                const isExpanded = expandedId === v.attempt_id
                const progress = v.task_count > 0 ? Math.round(v.submitted_count / v.task_count * 100) : 0

                return (
                  <div key={v.attempt_id} className="card">
                    <div className="flex items-center gap-3 cursor-pointer"
                      onClick={() => setExpandedId(isExpanded ? null : v.attempt_id)}>
                      <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-xl flex items-center justify-center">
                        <Target className="w-5 h-5 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-white font-semibold">{v.variant_title}</h3>
                        {v.variant_description && (
                          <p className="text-gray-400 text-xs mt-0.5 line-clamp-1">{v.variant_description}</p>
                        )}
                      </div>

                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                        v.status === 'in_progress' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-blue-500/20 text-blue-400'
                      }`}>
                        {v.status === 'in_progress' ? 'В работе' : 'Назначен'}
                      </span>

                      <div className="text-right flex-shrink-0 w-20">
                        <div className="text-sm font-medium text-white">{v.submitted_count}/{v.task_count}</div>
                        <div className="text-xs text-gray-500">задач</div>
                      </div>

                      {v.deadline && (
                        <span className={`text-xs flex-shrink-0 hidden sm:block ${v.is_overdue ? 'text-red-400 font-medium' : 'text-yellow-400'}`}>
                          {v.is_overdue ? `Просрочено ${new Date(v.deadline).toLocaleDateString('ru-RU')} ${new Date(v.deadline).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} МСК` : `до ${new Date(v.deadline).toLocaleDateString('ru-RU')} МСК`}
                        </span>
                      )}

                      <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-dark-border/50 space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Заданий</p>
                            <p className="font-medium">{v.task_count}</p>
                          </div>
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Решено</p>
                            <p className="font-medium">{v.submitted_count}</p>
                          </div>
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Верных</p>
                            <p className="font-medium text-green-400">{v.correct_count}</p>
                          </div>
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Дедлайн</p>
                            <p className="font-medium text-xs">{v.deadline ? formatDateTime(v.deadline) : '—'}</p>
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs text-gray-500 mb-1">
                            <span>Прогресс</span>
                            <span>{progress}%</span>
                          </div>
                          <div className="h-2 bg-dark-bg rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-primary-500 to-green-500 rounded-full transition-all"
                              style={{ width: `${progress}%` }} />
                          </div>
                        </div>

                        <div className="flex gap-2">
                          <button onClick={(e) => { e.stopPropagation();
                            if (v.status === 'assigned') {
                              startMutation.mutate({ variantId: v.variant_id, attemptId: v.attempt_id })
                            } else {
                              navigate(`/attempt/${v.attempt_id}`)
                            }
                          }}
                            disabled={startMutation.isPending}
                            className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors text-sm disabled:opacity-50">
                            <Play className="w-4 h-4" />
                            {v.status === 'in_progress' ? 'Продолжить' : 'Начать'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Выполненные варианты */}
          {completedVariants.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-green-400" />
                Выполненные ({completedVariants.length})
              </h2>

              {paginatedCompleted.map(v => {
                const isExpanded = expandedId === v.attempt_id

                return (
                  <div key={v.attempt_id} className="card border-green-500/20">
                    <div className="flex items-center gap-3 cursor-pointer"
                      onClick={() => {
                        if (isExpanded) { setExpandedId(null); setDetailAttemptId(null) }
                        else { setExpandedId(v.attempt_id); setDetailAttemptId(v.attempt_id) }
                      }}>
                      <div className="w-10 h-10 bg-gradient-to-br from-green-500 to-green-700 rounded-xl flex items-center justify-center">
                        <CheckCircle className="w-5 h-5 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-white font-semibold">{v.variant_title}</h3>
                      </div>

                      <span className="px-2 py-0.5 rounded text-xs font-medium bg-green-500/20 text-green-400">
                        Завершён
                      </span>

                      <div className="text-right flex-shrink-0 w-24">
                        <div className="text-sm font-medium text-white">
                          {v.total_score} / {v.secondary_score}
                        </div>
                        <div className="text-xs text-gray-500">перв. / втор.</div>
                      </div>

                      <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-dark-border/50 space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                          <div className="p-3 bg-dark-bg rounded-lg border border-green-500/30">
                            <p className="text-gray-500 text-xs mb-1">Первичный балл</p>
                            <p className="text-2xl font-bold text-white">{v.total_score}<span className="text-sm text-gray-500"> / 29</span></p>
                          </div>
                          <div className="p-3 bg-dark-bg rounded-lg border border-primary-500/30">
                            <p className="text-gray-500 text-xs mb-1">Вторичный балл</p>
                            <p className="text-2xl font-bold text-primary-400">{v.secondary_score}<span className="text-sm text-gray-500"> / 100</span></p>
                          </div>
                          <div className="p-3 bg-dark-bg rounded-lg border border-dark-border/50">
                            <p className="text-gray-500 text-xs mb-1">Время</p>
                            <p className="font-medium">{formatTime(v.total_time_seconds)}</p>
                            {v.completed_at && (
                              <p className="text-xs text-gray-500 mt-1">{formatDateTime(v.completed_at)}</p>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-sm">
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Заданий</p>
                            <p className="font-medium">{v.task_count}</p>
                          </div>
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Решено</p>
                            <p className="font-medium">{v.submitted_count}</p>
                          </div>
                          <div className="p-2 bg-dark-bg rounded">
                            <p className="text-gray-500 text-xs">Верных</p>
                            <p className="font-medium text-green-400">{v.correct_count}</p>
                          </div>
                        </div>

                        {/* Детали решений */}
                        {attemptDetails && attemptDetails.attempt_id === v.attempt_id && (
                          <div className="space-y-2">
                            <p className="text-xs text-gray-500 font-medium">Ваши ответы:</p>
                            {attemptDetails.tasks?.map((t, i) => (
                              <div key={i} className={`p-3 rounded-lg border text-sm ${
                                t.is_correct ? 'border-green-500/30 bg-green-500/5' : 'border-dark-border/50 bg-dark-bg'
                              }`}>
                                <div className="flex items-center gap-2 mb-3">
                                  <span className="px-2 py-1 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{t.task_id}</span>
                                  <span className="px-2 py-1 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {t.task_number >= 19 && t.task_number <= 21 ? '19-21' : t.task_number}</span>
                                  {t.task_topic && <span className="px-2 py-1 bg-dark-bg text-gray-400 text-xs rounded">{t.task_topic}</span>}
                                  <span className="flex-1" />
                                  <span className={`font-medium ${t.is_correct ? 'text-green-400' : 'text-red-400'}`}>
                                    {t.is_correct ? `✓ ${t.score}/${t.max_score}` : `✕ ${t.score}/${t.max_score}`}
                                  </span>
                                </div>

                                {/* Условие задания */}
                                {t.task_description && (
                                  <div className="mb-3">
                                    <MarkdownRenderer content={t.task_description} />
                                  </div>
                                )}

                                {/* Изображения */}
                                {t.task_images?.length > 0 && (
                                  <div className="mb-3 flex gap-2 flex-wrap">
                                    {t.task_images.map((img, i) => (
                                      <img key={i} src={img} alt="" className="max-h-32 rounded-lg border border-dark-border/50" />
                                    ))}
                                  </div>
                                )}

                                {/* Файлы задания */}
                                {t.task_attachments?.length > 0 && (
                                  <div className="mb-3 space-y-1">
                                    {t.task_attachments.map((att, i) => (
                                      <a key={i} href={att.path} target="_blank" rel="noreferrer"
                                        className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                                        <FileText className="w-4 h-4" />{att.filename}
                                      </a>
                                    ))}
                                  </div>
                                )}

                                {/* Ответ ученика */}
                                {t.student_answers?.length > 0 && (
                                  <div className="mb-2 p-2 bg-dark-bg rounded-lg">
                                    <span className="text-xs text-gray-500">Ваш ответ: </span>
                                    <span className={`text-sm font-medium ${t.is_correct ? 'text-green-400' : 'text-red-400'}`}>{t.student_answers.join(', ')}</span>
                                  </div>
                                )}

                                {/* Правильный ответ */}
                                {!t.is_correct && t.correct_answers?.length > 0 && (
                                  <div className="mb-2 p-2 bg-green-500/10 border border-green-500/30 rounded-lg">
                                    <span className="text-xs text-gray-500">Правильный ответ: </span>
                                    <span className="text-sm text-green-400 font-medium">{t.correct_answers.join(', ')}</span>
                                  </div>
                                )}

                                {/* Код ученика */}
                                {t.student_code && (
                                  <div className="mb-2">
                                    <p className="text-xs text-gray-500 mb-1">Код:</p>
                                    <div className="rounded-lg overflow-hidden border border-dark-border">
                                      <SyntaxHighlighter language="python" style={oneDark} customStyle={{margin: 0, fontSize: '12px', maxHeight: '300px'}}>
                                        {t.student_code}
                                      </SyntaxHighlighter>
                                    </div>
                                  </div>
                                )}

                                {/* Файл ученика */}
                                {t.student_file_url && (
                                  <div className="mb-2">
                                    <a href={t.student_file_url} target="_blank" rel="noreferrer"
                                      className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                                      <FileText className="w-4 h-4" />{t.student_file_name || 'Файл'}
                                    </a>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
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
            ) : totalVariants > 0 ? (
              <span className="text-gray-500 text-sm">Все варианты загружены</span>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}

export default VariantsPage
