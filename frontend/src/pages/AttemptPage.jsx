import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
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

// Format date/time in MSK (Europe/Moscow) timezone
function formatMSK(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  return date.toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).replace(',', '')
}

// LocalStorage keys
const TIMER_BASE_SECONDS_KEY = 'attempt_base_seconds_'
const TIMER_RESUME_TS_KEY = 'attempt_resume_ts_'
const TIMER_IS_RUNNING_KEY = 'attempt_running_'
const ANSWERS_STORAGE_KEY = 'attempt_answers_'
const CODES_STORAGE_KEY = 'attempt_codes_'
const FILES_STORAGE_KEY = 'attempt_files_'
const TASK_INDEX_STORAGE_KEY = 'attempt_task_index_'

function AttemptPage() {
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const showLint = user?.pep8_check_enabled ?? false

  // ============ TIMER STATE (Simple client-side model) ============
  // baseSeconds = elapsed seconds when paused (or 0 if never paused)
  // resumeTimestamp = Date.now() when timer was last resumed (null if paused)
  const [baseSeconds, setBaseSeconds] = useState(0)
  const [resumeTimestamp, setResumeTimestamp] = useState(null)
  const [isRunning, setIsRunning] = useState(false)
  const [initialized, setInitialized] = useState(false)

  // ============ TASK INDEX (persisted) ============
  const [currentTaskIndex, setCurrentTaskIndex] = useState(() => {
    if (!attemptId) return 0
    try {
      const stored = localStorage.getItem(`${TASK_INDEX_STORAGE_KEY}${attemptId}`)
      return stored ? parseInt(stored, 10) : 0
    } catch {
      return 0
    }
  })

  useEffect(() => {
    if (attemptId) {
      localStorage.setItem(`${TASK_INDEX_STORAGE_KEY}${attemptId}`, String(currentTaskIndex))
    }
  }, [currentTaskIndex, attemptId])

  const prevTaskIndexRef = useRef(currentTaskIndex)
  const lastManualSubmitRef = useRef(-1) // Track last manually submitted task index

  // ============ ANSWERS STATE (persisted) ============
  const [answers, setAnswers] = useState({})
  const [codes, setCodes] = useState({})
  const [files, setFiles] = useState({})

  // ============ DATA FETCHING ============
  const { data: attempt, isLoading: attemptLoading } = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: async () => {
      const response = await attemptsApi.getAttempt(attemptId)
      return response.data
    },
    staleTime: 30 * 1000,
  })

  const variantIdFromUrl = new URLSearchParams(window.location.search).get('variant_id')
  const variantId = attempt?.variant_id || variantIdFromUrl

  const { data: variant, isLoading: variantLoading } = useQuery({
    queryKey: ['variant', variantId],
    queryFn: async () => {
      const response = await variantsApi.getVariant(variantId)
      return response.data
    },
    enabled: !!variantId,
    staleTime: 5 * 60 * 1000,
  })

  const { data: tasksMap, isLoading: tasksLoading } = useQuery({
    queryKey: ['variant-all-tasks', variant?.task_ids],
    queryFn: async () => {
      if (!variant?.task_ids?.length) return {}
      const promises = variant.task_ids.map(taskId =>
        tasksApi.getTask(taskId).then(res => ({ id: res.data.id, data: res.data }))
      )
      const results = await Promise.all(promises)
      return Object.fromEntries(results.map(r => [r.id, r.data]))
    },
    enabled: !!variant?.task_ids?.length,
    staleTime: 10 * 60 * 1000,
  })

  const { data: submissions, isLoading: submissionsLoading } = useQuery({
    queryKey: ['attempt-submissions', attemptId],
    queryFn: async () => {
      const response = await submissionsApi.getSubmissions({ attempt_id: attemptId })
      return response.data
    },
    enabled: !!attemptId,
    staleTime: 30 * 1000,
  })

  // Deadline is informational only - students can still submit after deadline
  const isOverdue = attempt?.is_overdue || false
  const isLocked = attempt?.is_completed || false

  // ============ TIMER LOGIC ============
  
  // Initialize timer from server + localStorage (runs once)
  useEffect(() => {
    if (!attempt || initialized) return

    if (attempt.is_completed) {
      toast.error('Эта попытка уже завершена')
      navigate('/variants')
      return
    }

    // Deadline is informational only - no blocking toast

    // Load persisted local state
    const wasRunning = localStorage.getItem(`${TIMER_IS_RUNNING_KEY}${attemptId}`) === 'true'
    const storedBaseSeconds = parseInt(localStorage.getItem(`${TIMER_BASE_SECONDS_KEY}${attemptId}`) || '0', 10)
    const storedResumeTs = parseInt(localStorage.getItem(`${TIMER_RESUME_TS_KEY}${attemptId}`) || '0', 10)

    // Server timing: total_time_seconds is the elapsed time on server
    const serverTotalSeconds = attempt.total_time_seconds || 0
    const serverStatus = attempt.status

    let effectiveBaseSeconds = 0
    let effectiveResumeTimestamp = null
    let shouldRun = false

    if (storedBaseSeconds > 0 || storedResumeTs > 0) {
      // Has local timer state - use it (survives reload)
      effectiveBaseSeconds = storedBaseSeconds
      effectiveResumeTimestamp = storedResumeTs > 0 ? storedResumeTs : null
      shouldRun = wasRunning && !attempt.is_completed
    } else if (serverStatus === 'in_progress' && serverTotalSeconds > 0) {
      // First visit, server says attempt is in progress with elapsed time
      effectiveBaseSeconds = serverTotalSeconds
      effectiveResumeTimestamp = Date.now() // Start counting from now
      shouldRun = true
    } else if (serverStatus === 'paused' && serverTotalSeconds > 0) {
      // First visit, server says paused with elapsed time
      effectiveBaseSeconds = serverTotalSeconds
      effectiveResumeTimestamp = null
      shouldRun = false
    } else {
      // Fresh attempt - AUTO START
      effectiveBaseSeconds = 0
      effectiveResumeTimestamp = Date.now()
      shouldRun = true
    }

    setBaseSeconds(effectiveBaseSeconds)
    setResumeTimestamp(effectiveResumeTimestamp)
    localStorage.setItem(`${TIMER_BASE_SECONDS_KEY}${attemptId}`, String(effectiveBaseSeconds))
    if (effectiveResumeTimestamp) {
      localStorage.setItem(`${TIMER_RESUME_TS_KEY}${attemptId}`, String(effectiveResumeTimestamp))
    }
    localStorage.setItem(`${TIMER_IS_RUNNING_KEY}${attemptId}`, shouldRun ? 'true' : 'false')

    if (shouldRun) {
      setIsRunning(true)
      if (serverStatus !== 'in_progress') {
        attemptsApi.resumeAttempt(attemptId).catch(() => {})
      }
    }

    setInitialized(true)
  }, [attempt, navigate, initialized])

  // Timer tick - drives re-render every second
  const [timerTick, setTimerTick] = useState(0)
  useEffect(() => {
    if (isRunning) {
      const id = setInterval(() => setTimerTick(t => t + 1), 1000)
      return () => clearInterval(id)
    }
  }, [isRunning])

  // Compute elapsed seconds
  const seconds = useMemo(() => {
    if (resumeTimestamp) {
      // Running: base + elapsed since resume
      const now = Date.now()
      return baseSeconds + Math.floor((now - resumeTimestamp) / 1000)
    } else {
      // Paused: frozen at baseSeconds
      return baseSeconds
    }
  }, [baseSeconds, resumeTimestamp, timerTick])

  // ============ SAVE ANSWER WHEN SWITCHING TASKS ============
  const buildSubmissionDataForTask = useCallback((taskIdx) => {
    if (!tasksMap || !variant?.task_ids) return null
    const task = tasksMap[variant.task_ids[taskIdx]]
    if (!task) return null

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
  }, [tasksMap, variant?.task_ids, answers, codes, files, attempt, seconds])

  // Auto-save when switching tasks (but not if we just manually submitted the same task)
  useEffect(() => {
    const prevIdx = prevTaskIndexRef.current
    if (prevIdx !== currentTaskIndex && prevIdx >= 0 && prevIdx !== lastManualSubmitRef.current) {
      const data = buildSubmissionDataForTask(prevIdx)
      if (data && (data.answers?.length > 0 || data.code || data.file_url)) {
        submissionsApi.createSubmission(data).catch(() => {})
      }
    }
    prevTaskIndexRef.current = currentTaskIndex
  }, [currentTaskIndex, buildSubmissionDataForTask])

  // ============ ANSWERS RESTORATION ============
  // Load draft answers from localStorage immediately (doesn't wait for submissions)
  useEffect(() => {
    if (!attemptId) return
    try {
      const localAnswers = JSON.parse(localStorage.getItem(`${ANSWERS_STORAGE_KEY}${attemptId}`) || '{}')
      const localCodes = JSON.parse(localStorage.getItem(`${CODES_STORAGE_KEY}${attemptId}`) || '{}')
      const localFiles = JSON.parse(localStorage.getItem(`${FILES_STORAGE_KEY}${attemptId}`) || '{}')
      setAnswers(localAnswers)
      setCodes(localCodes)
      setFiles(localFiles)
    } catch (e) {
      // Ignore localStorage parse errors
    }
  }, [attemptId])

  // Merge server submissions when they load (overrides local drafts with confirmed submissions)
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current || !submissions?.length) return
    restoredRef.current = true

    const serverAnswers = {}
    const serverCodes = {}
    const serverFiles = {}

    submissions.forEach(sub => {
      if (sub.task_id) {
        if (sub.answers?.length) serverAnswers[sub.task_id] = sub.answers
        if (sub.code) serverCodes[sub.task_id] = sub.code
        if (sub.file_url) serverFiles[sub.task_id] = [{ filename: sub.file_name || 'Файл', path: sub.file_url }]
      }
    })

    // Server submissions take precedence over local drafts
    setAnswers(prev => ({ ...prev, ...serverAnswers }))
    setCodes(prev => ({ ...prev, ...serverCodes }))
    setFiles(prev => ({ ...prev, ...serverFiles }))
  }, [submissions, attemptId])

  useEffect(() => { if (attemptId) localStorage.setItem(`${ANSWERS_STORAGE_KEY}${attemptId}`, JSON.stringify(answers)) }, [answers, attemptId])
  useEffect(() => { if (attemptId) localStorage.setItem(`${CODES_STORAGE_KEY}${attemptId}`, JSON.stringify(codes)) }, [codes, attemptId])
  useEffect(() => { if (attemptId) localStorage.setItem(`${FILES_STORAGE_KEY}${attemptId}`, JSON.stringify(files)) }, [files, attemptId])

  // ============ TIMER CONTROLS ============
  const handlePause = async () => {
    const elapsed = seconds
    
    // Optimistic: freeze at current elapsed
    setBaseSeconds(elapsed)
    setResumeTimestamp(null)
    setIsRunning(false)
    
    // Persist
    localStorage.setItem(`${TIMER_BASE_SECONDS_KEY}${attemptId}`, String(elapsed))
    localStorage.removeItem(`${TIMER_RESUME_TS_KEY}${attemptId}`)
    localStorage.setItem(`${TIMER_IS_RUNNING_KEY}${attemptId}`, 'false')
    
    // Sync to server
    try {
      await attemptsApi.pauseAttempt(attemptId, elapsed)
      queryClient.invalidateQueries({ queryKey: ['attempt', attemptId] })
    } catch (error) {
      toast.error('Ошибка при паузе')
    }
  }

  const handleResume = async () => {
    const now = Date.now()
    
    // Optimistic: start counting from now
    setResumeTimestamp(now)
    setIsRunning(true)
    
    // Persist
    localStorage.setItem(`${TIMER_RESUME_TS_KEY}${attemptId}`, String(now))
    localStorage.setItem(`${TIMER_IS_RUNNING_KEY}${attemptId}`, 'true')
    
    // Sync to server
    try {
      await attemptsApi.resumeAttempt(attemptId)
      queryClient.invalidateQueries({ queryKey: ['attempt', attemptId] })
    } catch (error) {
      toast.error('Ошибка при возобновлении')
    }
  }

  const [confirmComplete, setConfirmComplete] = useState(false)

  const handleComplete = async () => {
    try {
      const data = buildSubmissionDataForTask(currentTaskIndex)
      if (data) await submissionsApi.createSubmission(data)

      await attemptsApi.completeAttempt(attemptId, seconds)
      queryClient.invalidateQueries({ queryKey: ['myAssignedVariants'] })
      queryClient.invalidateQueries({ queryKey: ['attempt-submissions', attemptId] })
      
      // Clean up localStorage
      localStorage.removeItem(`${TIMER_BASE_SECONDS_KEY}${attemptId}`)
      localStorage.removeItem(`${TIMER_RESUME_TS_KEY}${attemptId}`)
      localStorage.removeItem(`${TIMER_IS_RUNNING_KEY}${attemptId}`)
      localStorage.removeItem(`${ANSWERS_STORAGE_KEY}${attemptId}`)
      localStorage.removeItem(`${CODES_STORAGE_KEY}${attemptId}`)
      localStorage.removeItem(`${FILES_STORAGE_KEY}${attemptId}`)
      localStorage.removeItem(`${TASK_INDEX_STORAGE_KEY}${attemptId}`)
      
      setIsRunning(false)
      toast.success('Вариант завершён!')
      navigate('/variants')
    } catch (error) {
      toast.error('Ошибка при завершении')
    }
  }

  const buildSubmissionData = useCallback(() => {
    return buildSubmissionDataForTask(currentTaskIndex)
  }, [buildSubmissionDataForTask, currentTaskIndex])

  const submitMutation = useMutation({
    mutationFn: async (submissionData) => {
      const response = await submissionsApi.createSubmission(submissionData)
      return response.data
    },
    onSuccess: () => {
      toast.success('Решение отправлено!')
      queryClient.invalidateQueries({ queryKey: ['attempt-submissions', attemptId] })
    },
    onError: (error) => {
      const msg = error?.response?.data?.detail || error?.message || 'Ошибка при отправке решения'
      toast.error(msg)
    },
  })

  const handleSubmitTask = () => {
    const data = buildSubmissionData()
    if (data) {
      // Mark this task as manually submitted to prevent duplicate auto-save
      lastManualSubmitRef.current = currentTaskIndex
      submitMutation.mutate(data)
    }

    if (currentTaskIndex < (variant?.task_ids?.length || 0) - 1) {
      setCurrentTaskIndex(prev => prev + 1)
    }
  }

  // ============ COMPUTED VALUES ============
  const totalTasks = variant?.task_ids?.length || 0
  const progress = totalTasks > 0 ? ((currentTaskIndex + 1) / totalTasks) * 100 : 0
  const currentTask = tasksMap?.[variant?.task_ids?.[currentTaskIndex]]

  // ============ LOADING STATES ============
  if (attemptLoading || variantLoading || (variant?.task_ids?.length && tasksLoading)) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  if (!currentTask && totalTasks > 0) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-3 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  if (!variant?.task_ids?.length) {
    return (
      <div className="card text-center">
        <AlertCircle className="w-16 h-16 mx-auto mb-4 text-yellow-500" />
        <h3 className="text-xl font-semibold">Задания не загружены</h3>
      </div>
    )
  }

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Шапка с таймером и прогрессом */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-white">{variant.title}</h1>
              {isOverdue && attempt?.deadline && (
                <span className="px-2 py-0.5 bg-red-500/20 text-red-400 text-xs rounded font-medium">
                  Просрочено {formatMSK(attempt.deadline)} МСК
                </span>
              )}
            </div>
            <p className="text-gray-400 text-sm">
              Задание {currentTaskIndex + 1} из {totalTasks}
              {attempt?.deadline && !attempt?.is_completed && (
                <span className="ml-2">
                  · до {formatMSK(attempt.deadline)} МСК
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-4 py-2 bg-dark-bg rounded-lg">
              <Clock className="w-5 h-5 text-primary-500" />
              <span className="text-xl font-mono font-bold text-white">{formatTimer(Math.max(0, seconds))}</span>
            </div>

            {isRunning ? (
              <button onClick={handlePause} className="p-2 bg-dark-bg rounded-lg text-gray-400 hover:text-white transition-colors" title="Пауза">
                <Pause className="w-5 h-5" />
              </button>
            ) : (
              <button onClick={handleResume} className="p-2 bg-primary-500 rounded-lg text-white hover:bg-primary-600 transition-colors" title="Продолжить">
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
                  placeholder='# Напишите код здесь...'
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
                  placeholder='Введите ответ'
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

              {/* Deadline passed but still allow submissions */}
              <button onClick={handleSubmitTask}
                disabled={submitMutation.isPending || isLocked}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors disabled:opacity-50">
                {currentTaskIndex === totalTasks - 1 ? 'Отправить' : 'Далее'}
                {currentTaskIndex < totalTasks - 1 && <ChevronRight className="w-4 h-4" />}
              </button>

              {currentTaskIndex === totalTasks - 1 && !isLocked && (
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
            {variant?.task_ids?.map((taskId, idx) => {
              const task = tasksMap?.[taskId]
              return (
                <button
                  key={taskId}
                  onClick={() => setCurrentTaskIndex(idx)}
                  className={`w-9 h-9 rounded-lg text-xs font-medium transition-colors flex items-center justify-center ${
                    idx === currentTaskIndex
                      ? 'bg-primary-600 text-white'
                      : answers[taskId]
                      ? 'bg-green-600/20 text-green-400'
                      : 'bg-dark-bg text-gray-400 hover:bg-dark-surface'
                  }`}>
                  <span className="text-center leading-tight">
                    {task?.number >= 19 && task?.number <= 21 ? '19-21' : task?.number || idx + 1}
                  </span>
                </button>
              )
            })}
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