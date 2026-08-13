import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Play, Pause, CheckCircle, Clock, AlertCircle, ChevronLeft, ChevronRight, FileText, Code, Paperclip } from 'lucide-react'
import { attemptsApi, variantsApi, submissionsApi, tasksApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import MarkdownRenderer from '../components/MarkdownRenderer'
import CodeEditor from '../components/CodeEditor'
import FileUpload from '../components/FileUpload'
import AnswerTable from '../components/AnswerTable'
import ConfirmDialog from '../components/ConfirmDialog'
import toast from 'react-hot-toast'

function formatTimer(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function AttemptPage() {
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const showLint = user?.pep8_check_enabled ?? false

  // Таймер — простой клиентский
  const [seconds, setSeconds] = useState(0)
  const [isRunning, setIsRunning] = useState(false)
  const timerRef = useRef(null)

  const [currentTaskIndex, setCurrentTaskIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [codes, setCodes] = useState({}) // Хранилище кодов по заданиям
  const [files, setFiles] = useState({}) // Хранилище файлов по заданиям

  // Загружаем попытку
  const { data: attempt, isLoading: attemptLoading } = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: async () => {
      const response = await attemptsApi.getAttempt(attemptId)
      return response.data
    },
  })

  const isOverdue = attempt?.is_overdue || false
  const isLocked = attempt?.is_completed || isOverdue

  // Загружаем вариант
  const { data: variant, isLoading: variantLoading } = useQuery({
    queryKey: ['variant', attempt?.variant_id],
    queryFn: async () => {
      const response = await variantsApi.getVariant(attempt.variant_id)
      return response.data
    },
    enabled: !!attempt?.variant_id,
  })

  // Загружаем задания
  const { data: tasks, isLoading: tasksLoading } = useQuery({
    queryKey: ['variant-tasks', variant?.task_ids],
    queryFn: async () => {
      const promises = variant.task_ids.map((taskId) =>
        tasksApi.getTask(taskId).then((res) => res.data)
      )
      return Promise.all(promises)
    },
    enabled: !!variant?.task_ids,
  })

  // Инициализация таймера из бэкенда
  useEffect(() => {
    if (!attempt) return

    // Если попытка завершена — блокируем
    if (attempt.is_completed) {
      toast.error('Эта попытка уже завершена')
      navigate('/variants')
      return
    }

    // Если дедлайн истёк — показываем предупреждение, но не блокируем
    if (attempt.is_overdue) {
      toast.error('Дедлайн варианта истёк — решения больше не принимаются', { duration: 5000 })
    }

    // Загружаем сохранённое время
    setSeconds(attempt.total_time_seconds || 0)

    // Автоматически запускаем таймер при открытии (если не завершена)
    if (!attempt.is_completed) {
      setIsRunning(true)
      // Обновляем статус на сервере если нужно
      if (attempt.status !== 'in_progress') {
        attemptsApi.resumeAttempt(attemptId).catch(() => {})
      }
    }
  }, [attempt])

  // Тик таймера
  useEffect(() => {
    if (isRunning) {
      timerRef.current = setInterval(() => {
        setSeconds(prev => prev + 1)
      }, 1000)
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current)
        timerRef.current = null
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current)
      }
    }
  }, [isRunning])

  // Отправка решения
  const submitMutation = useMutation({
    mutationFn: async (submissionData) => {
      const response = await submissionsApi.createSubmission(submissionData)
      return response.data
    },
    onSuccess: () => {
      toast.success('Решение отправлено!')
      queryClient.invalidateQueries(['submissions'])
    },
    onError: () => {
      toast.error('Ошибка при отправке решения')
    },
  })

  // Пауза
  const handlePause = async () => {
    try {
      await attemptsApi.pauseAttempt(attemptId, seconds)
      setIsRunning(false)
    } catch (error) {
      toast.error('Ошибка')
    }
  }

  // Возобновить
  const handleResume = async () => {
    try {
      await attemptsApi.resumeAttempt(attemptId)
      setIsRunning(true)
    } catch (error) {
      toast.error('Ошибка')
    }
  }

  // Завершить попытку
  const [confirmComplete, setConfirmComplete] = useState(false)

  // Собрать данные ответа текущего задания
  const buildSubmissionData = () => {
    const task = tasks[currentTaskIndex]
    const taskAnswers = answers[task.id] || []
    const taskCode = codes[task.id] || ''
    const taskFiles = files[task.id] || []
    return {
      task_id: task.id,
      variant_id: attempt.variant_id,
      attempt_id: attempt.id,
      answers: Array.isArray(taskAnswers) ? taskAnswers : [taskAnswers],
      code: task.is_code_task ? taskCode : null,
      file_url: task.is_file_task && taskFiles.length > 0 ? taskFiles[0].path : null,
      file_name: task.is_file_task && taskFiles.length > 0 ? taskFiles[0].filename : null,
      time_spent: seconds,
    }
  }

  const handleComplete = async () => {
    try {
      // Сначала сохраняем ответ текущего задания (в т.ч. если это последнее)
      await submissionsApi.createSubmission(buildSubmissionData())
      await attemptsApi.completeAttempt(attemptId, seconds)
      queryClient.invalidateQueries(['submissions'])
      setIsRunning(false)
      queryClient.invalidateQueries(['myAssignedVariants'])
      toast.success('Вариант завершён!')
      navigate('/variants')
    } catch (error) {
      toast.error('Ошибка при завершении')
    }
  }

  // Отправить текущее задание
  const handleSubmitTask = () => {
    submitMutation.mutate(buildSubmissionData())

    // Переходим к следующему заданию
    if (currentTaskIndex < tasks.length - 1) {
      setCurrentTaskIndex(currentTaskIndex + 1)
    }
  }

  if (attemptLoading || variantLoading || tasksLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  if (!tasks || tasks.length === 0) {
    return (
      <div className="card text-center">
        <AlertCircle className="w-16 h-16 mx-auto mb-4 text-yellow-500" />
        <h3 className="text-xl font-semibold">Задания не загружены</h3>
      </div>
    )
  }

  const currentTask = tasks[currentTaskIndex]
  const progress = ((currentTaskIndex + 1) / tasks.length) * 100

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Шапка с таймером и прогрессом */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-white">{variant.title}</h1>
              {isOverdue && attempt?.deadline && <span className="px-2 py-0.5 bg-red-500/20 text-red-400 text-xs rounded font-medium">Просрочено {new Date(attempt.deadline).toLocaleDateString('ru-RU')} {new Date(attempt.deadline).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} МСК</span>}
            </div>
            <p className="text-gray-400 text-sm">
              Задание {currentTaskIndex + 1} из {tasks.length}
              {attempt?.deadline && !attempt?.is_completed && (
                <span className="ml-2">
                  · до {new Date(attempt.deadline).toLocaleDateString('ru-RU')} {new Date(attempt.deadline).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} МСК
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-4 py-2 bg-dark-bg rounded-lg">
              <Clock className="w-5 h-5 text-primary-500" />
              <span className="text-xl font-mono font-bold text-white">{formatTimer(seconds)}</span>
            </div>

            {isRunning ? (
              <button onClick={handlePause} className="p-2 bg-dark-bg rounded-lg text-gray-400 hover:text-white transition-colors">
                <Pause className="w-5 h-5" />
              </button>
            ) : (
              <button onClick={handleResume} className="p-2 bg-primary-500 rounded-lg text-white hover:bg-primary-600 transition-colors">
                <Play className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Прогресс-бар */}
        <div className="w-full h-1.5 bg-dark-bg rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-primary-500 to-green-500 transition-all duration-300"
            style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Основной контент */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Задание */}
        <div className="lg:col-span-2 space-y-4">
          <div className="card">
            {/* Заголовок задания */}
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-primary-600 rounded-lg flex items-center justify-center font-bold text-white text-center leading-tight">
                {currentTask.number >= 19 && currentTask.number <= 21 ? '19-21' : currentTask.number}
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">{currentTask.title}</h2>
                <p className="text-sm text-gray-400">{currentTask.topic}</p>
              </div>
              {currentTask.is_code_task && (
                <span className="px-2 py-0.5 bg-green-500/20 text-green-400 text-xs rounded">
                  <Code className="w-3 h-3 inline mr-1" />Код
                </span>
              )}
            </div>

            {/* Описание задания (Markdown + LaTeX) */}
            <div className="mb-4">
              <MarkdownRenderer content={currentTask.description} />
            </div>

            {/* Изображения задания */}
            {currentTask.images?.length > 0 && (
              <div className="mb-4 flex gap-2 flex-wrap">
                {currentTask.images.map((img, i) => (
                  <img key={i} src={img} alt="" className="max-h-48 rounded-lg border border-dark-border/50" />
                ))}
              </div>
            )}

            {/* Файлы задания */}
            {currentTask.attachments?.length > 0 && (
              <div className="mb-4 space-y-1">
                <p className="text-xs text-gray-500 flex items-center gap-1">
                  <FileText className="w-3 h-3" /> Приложенные файлы:
                </p>
                {currentTask.attachments.map((att, i) => (
                  <a key={i} href={att.path} target="_blank" rel="noreferrer"
                    className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                    <FileText className="w-4 h-4" />{att.filename}
                  </a>
                ))}
              </div>
            )}

            {/* Sub-questions (19-21) */}
            {currentTask.sub_questions?.length > 0 && (
              <div className="mb-4 space-y-4">
                <h4 className="text-sm font-medium text-gray-400">Подпункты:</h4>
                {currentTask.sub_questions.map((sub, i) => (
                  <div key={i} className="bg-dark-bg rounded-xl p-4 border border-dark-border/50">
                    <p className="text-xs text-gray-500 mb-1">Пункт {i+1}{sub.number ? ` (№${sub.number})` : ''}</p>
                    <MarkdownRenderer content={sub.description || ''} />
                    {sub.images?.length > 0 && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {sub.images.map((img, j) => (
                          <img key={j} src={img.path || img} alt="" className="rounded-lg max-h-32 object-cover" />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Поле для кода */}
            {currentTask.is_code_task && (
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-400 mb-2">Ваш код:</label>
                <CodeEditor
                  value={codes[currentTask.id] || ''}
                  onChange={(val) => setCodes({ ...codes, [currentTask.id]: val })}
                  placeholder={isOverdue ? 'Дедлайн истёк' : '# Напишите код здесь...'}
                  rows={12}
                  showLint={showLint}
                  readOnly={isLocked}
                />
              </div>
            )}

            {/* Поле для файла */}
            {currentTask.is_file_task && (
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-400 mb-2 flex items-center gap-1"><Paperclip className="w-4 h-4" /> Прикрепите файл:</label>
                <FileUpload
                  files={files[currentTask.id] || []}
                  onChange={(newFiles) => setFiles({ ...files, [currentTask.id]: newFiles })}
                  maxFiles={1}
                />
              </div>
            )}

            {/* Поля для ответов */}
            <div className="space-y-3">
              <label className="block text-sm font-medium text-gray-400">
                {currentTask.answer_table_rows > 0 ? 'Ответы (таблица):' : currentTask.task_type === 'multiple_answers' ? 'Ответы:' : 'Ответ:'}
              </label>

              {currentTask.answer_table_rows > 0 ? (
                <AnswerTable
                  rows={currentTask.answer_table_rows}
                  values={(() => {
                    const flat = answers[currentTask.id] || []
                    return Array.from({ length: currentTask.answer_table_rows }, (_, r) => [flat[r * 2] || '', flat[r * 2 + 1] || ''])
                  })()}
                  onChange={(data) => setAnswers({ ...answers, [currentTask.id]: data.flat() })}
                  readOnly={isLocked}
                />
              ) : currentTask.task_type === 'multiple_answers' ? (
                <div className="grid grid-cols-2 gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <input
                      key={idx}
                      type="text"
                      placeholder={`Ответ ${idx + 1}`}
                      value={answers[currentTask.id]?.[idx] || ''}
                      onChange={(e) => {
                        const newAnswers = [...(answers[currentTask.id] || [])]
                        newAnswers[idx] = e.target.value
                        setAnswers({ ...answers, [currentTask.id]: newAnswers })
                      }}
                      className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-primary-500"
                    />
                  ))}
                </div>
              ) : (
                <input
                  type="text"
                  placeholder={isOverdue ? 'Дедлайн истёк' : 'Введите ответ'}
                  value={answers[currentTask.id] || ''}
                  onChange={(e) => setAnswers({ ...answers, [currentTask.id]: e.target.value })}
                  disabled={isLocked}
                  className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              )}
            </div>

            {/* Навигация */}
            <div className="flex gap-3 mt-6">
              {currentTaskIndex > 0 && (
                <button onClick={() => setCurrentTaskIndex(currentTaskIndex - 1)}
                  className="flex items-center gap-2 px-4 py-2 bg-dark-bg text-gray-400 hover:text-white rounded-lg transition-colors">
                  <ChevronLeft className="w-4 h-4" /> Назад
                </button>
              )}

              {isOverdue && (
                <div className="w-full mb-2 px-3 py-2 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm text-center">
                  Дедлайн истёк — отправка решений невозможна
                </div>
              )}
              <button onClick={handleSubmitTask}
                disabled={submitMutation.isPending || isLocked}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
                {currentTaskIndex === tasks.length - 1 ? 'Отправить' : 'Далее'}
                {currentTaskIndex < tasks.length - 1 && <ChevronRight className="w-4 h-4" />}
              </button>

              {currentTaskIndex === tasks.length - 1 && !isLocked && (
                <button onClick={handleComplete}
                  className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors">
                  <CheckCircle className="w-4 h-4" /> Завершить
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Навигация по заданиям */}
        <div className="card h-fit">
          <h3 className="text-sm font-medium text-gray-400 mb-3">Навигация</h3>
          <div className="grid grid-cols-7 gap-1.5">
            {tasks.map((task, idx) => (
              <button
                key={task.id}
                onClick={() => setCurrentTaskIndex(idx)}
                className={`w-9 h-9 rounded-lg text-xs font-medium transition-colors flex items-center justify-center ${
                  idx === currentTaskIndex
                    ? 'bg-primary-600 text-white'
                    : answers[task.id]
                    ? 'bg-green-600/20 text-green-400'
                    : 'bg-dark-bg text-gray-400 hover:bg-dark-surface'
                }`}>
                <span className="text-center leading-tight">
                  {task.number >= 19 && task.number <= 21 ? '19-21' : task.number}
                </span>
              </button>
            ))}
          </div>

          {/* Кнопка завершения в сайдбаре */}
          <div className="mt-4 pt-3 border-t border-dark-border/50">
            <button onClick={() => setConfirmComplete(true)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors text-sm">
              <CheckCircle className="w-4 h-4" /> Завершить вариант
            </button>
          </div>
        </div>
      </div>

      {confirmComplete && (
        <ConfirmDialog
          title="Завершить вариант?"
          message="Вы уверены, что хотите завершить вариант? После завершения изменить ответы будет нельзя."
          confirmText="Завершить"
          danger={false}
          onConfirm={handleComplete}
          onClose={() => setConfirmComplete(false)}
        />
      )}
    </div>
  )
}

export default AttemptPage
