import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { statisticsApi, tasksApi, homeworkApi, accessCodesApi, submissionsApi, whiteboardApi, reportsApi, checklistApi, variantsApi, downloadBlob } from '../api/api'
import { useAuthStore } from '../store/useStore'
import {
  BookOpen, FileText, ClipboardList, TrendingUp,
  Target, ArrowRight, Users, Key, BarChart3, Clock, Copy, ExternalLink, Link as LinkIcon, StickyNote, Trash2, RefreshCw, Pencil
} from 'lucide-react'
import NotesPage from './NotesPage'
import ConfirmDialog from '../components/ConfirmDialog'
import { parseApiDate } from '../utils/dateUtils'
import toast from 'react-hot-toast'

// Таблица перевода первичных баллов во вторичные
const SCORE_CONVERSION = {
  0:0,1:7,2:14,3:20,4:27,5:34,6:40,7:43,8:46,9:48,10:51,
  11:54,12:56,13:59,14:62,15:64,16:67,17:70,18:72,19:75,20:78,
  21:80,22:83,23:85,24:88,25:90,26:93,27:95,28:98,29:100
}

function convertToSecondary(primary) {
  return SCORE_CONVERSION[Math.min(Math.max(0, primary), 29)] || 0
}

// Преобразование выбранного периода в параметры from/to (YYYY-MM-DD)
function periodToParams(period) {
  if (!period || period === 'all') return {}
  const now = new Date()
  const days = { month: 30, quarter: 90, year: 365 }[period] || 30
  const from = new Date(now.getTime() - days * 86400000)
  return {
    from: from.toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
  }
}

// Вытащить текст ошибки из ответа (в т.ч. из blob)
async function errorDetail(err, fallback) {
  const data = err?.response?.data
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text()).detail || fallback
    } catch {
      return fallback
    }
  }
  return data?.detail || fallback
}

// Задания в чек-листе: 1–18, объединённая строка 19-21, 22–25, 26, 27
const CHECKLIST_TASKS = [...Array(18).keys()].map(i => String(i + 1)).concat(['19-21']).concat([...Array(4).keys()].map(i => String(i + 22))).concat(['26', '27'])

export default function HomePage() {
  const user = useAuthStore((state) => state.user)
  const isTeacher = user?.role === 'teacher'
  return isTeacher ? <TeacherHome /> : <StudentHome />
}

// ==================== УЧЕНИК ====================
function StudentHome() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const [showGraph, setShowGraph] = useState(false)

  const { data: stats } = useQuery({
    queryKey: ['myStats'],
    queryFn: () => statisticsApi.getMyStats().then(res => res.data),
  })

  const { data: countData } = useQuery({
    queryKey: ['tasksCount'],
    queryFn: () => tasksApi.getTasksCount().then(res => res.data.total),
  })

  const { data: homeworks } = useQuery({
    queryKey: ['myActiveHomeworks'],
    queryFn: () => homeworkApi.getMyActive().then(res => res.data),
  })

  const { data: assignedVariants } = useQuery({
    queryKey: ['myAssignedVariantsHome'],
    queryFn: () => variantsApi.getMyAssigned().then(res => res.data),
  })

  const { data: mySubmissions } = useQuery({
    queryKey: ['mySubmissions'],
    queryFn: () => submissionsApi.getSubmissions({}).then(res => res.data),
  })

  const { data: whiteboard } = useQuery({
    queryKey: ['myWhiteboard'],
    queryFn: () => whiteboardApi.getMyLink().then(res => res.data),
  })

  const totalTasks = countData ?? 0

  // Считаем уникальные решённые задания (из банка + из домашек)
  const solvedFromBank = new Set(mySubmissions?.filter(s => s.is_correct)?.map(s => s.task_id) || [])
  const solvedFromHw = new Set()
  homeworks?.forEach(hw => {
    hw.submissions?.forEach(s => {
      if (s.is_correct) solvedFromHw.add(s.task_id)
    })
  })
  const allSolved = new Set([...solvedFromBank, ...solvedFromHw])
  const solvedTasks = allSolved.size

  // Средний балл за варианты (последние 3 пробника)
  const recentAttempts = stats?.recent_attempts || []
  const variantAverage = stats?.variant_average || 0

  // Прогресс по домашкам
  const homeworkProgress = stats?.homework_progress || 0

  // Данные для графика (первичные → вторичные по времени)
  // Бэкенд отдаёт recent_attempts от новых к старым (DESC) —
  // разворачиваем, чтобы на графике время шло слева направо (старые → новые)
  const scoreData = [...recentAttempts].reverse().map(a => ({
    date: a.completed_at ? new Date(a.completed_at).toLocaleDateString('ru-RU') : '',
    primary: a.primary_score || 0,
    secondary: convertToSecondary(a.primary_score || 0),
  }))

  // Домашки
  const activeHw = homeworks?.filter(h => h.status !== 'completed') || []
  const completedHw = homeworks?.filter(h => h.status === 'completed') || []
  const hwTotal = activeHw.length + completedHw.length
  const hwCompleted = completedHw.length
  const hwPercent = hwTotal > 0 ? Math.round(hwCompleted / hwTotal * 100) : 0

  let hwTotalScore = 0, hwMaxScore = 0
  completedHw.forEach(hw => {
    hw.submissions?.forEach(s => { hwTotalScore += s.score || 0 })
    hwMaxScore += (hw.task_ids || []).length
  })
  const hwSuccessRate = hwMaxScore > 0 ? Math.round(hwTotalScore / hwMaxScore * 100) : 0

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Welcome */}
      <div className="card">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-gradient-to-br from-primary-500 to-primary-700 rounded-2xl flex items-center justify-center">
            <span className="text-2xl font-bold">ЕГЭ</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold">Привет, {user?.full_name || 'Ученик'}!</h1>
            <p className="text-gray-400">Продолжай готовиться к экзамену</p>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Задания */}
        <div className="card text-center">
          <p className="text-3xl font-bold text-primary-400">{solvedTasks} из {totalTasks}</p>
          <p className="text-sm text-gray-400 mt-1">заданий решено</p>
        </div>

        {/* Баллы за варианты (кликабельные) */}
        <div className="card text-center cursor-pointer hover:border-primary-500/50 transition-colors"
          onClick={() => setShowGraph(!showGraph)}>
          <p className="text-3xl font-bold text-green-400">{Math.round(variantAverage)}</p>
          <p className="text-sm text-gray-400 mt-1">средний балл за пробники</p>
          <p className="text-xs text-gray-500 mt-0.5">за последние 3 варианта · нажми для графика</p>
        </div>

        {/* Домашки */}
        <div className="card text-center">
          <p className="text-3xl font-bold text-purple-400">{Math.round(homeworkProgress * 100)}%</p>
          <p className="text-sm text-gray-400 mt-1">прогресс по домашкам</p>
        </div>
      </div>

      {/* График (скрыт/показан по клику) */}
      {showGraph && scoreData.length > 0 && (
        <div className="card animate-fadeIn">
          <h3 className="font-semibold mb-4">Динамика баллов за пробники</h3>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${Math.max(scoreData.length * 80, 400)} 220`} className="w-full min-w-[400px] h-56">
              {/* Сетка */}
              {[0, 25, 50, 75, 100].map(y => (
                <g key={y}>
                  <line x1="40" y1={200 - y * 1.8} x2={Math.max(scoreData.length * 80, 400) - 20} y2={200 - y * 1.8}
                    stroke="#334155" strokeWidth="1" strokeDasharray="4 4" />
                  <text x="35" y={204 - y * 1.8} textAnchor="end" className="fill-gray-500 text-[10px]">{y}</text>
                </g>
              ))}

              {/* Линия */}
              <polyline
                fill="none"
                stroke="url(#lineGradient)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={scoreData.map((d, i) => `${60 + i * 80},${200 - d.secondary * 1.8}`).join(' ')}
              />

              {/* Градиент */}
              <defs>
                <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0ea5e9" />
                  <stop offset="100%" stopColor="#22c55e" />
                </linearGradient>
                <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Заливка под линией */}
              <polygon
                fill="url(#areaGradient)"
                points={`60,200 ${scoreData.map((d, i) => `${60 + i * 80},${200 - d.secondary * 1.8}`).join(' ')} ${60 + (scoreData.length - 1) * 80},200`}
              />

              {/* Точки */}
              {scoreData.map((d, i) => (
                <g key={i}>
                  <circle cx={60 + i * 80} cy={200 - d.secondary * 1.8} r="6"
                    fill="#0f172a" stroke="#0ea5e9" strokeWidth="2" />
                  <circle cx={60 + i * 80} cy={200 - d.secondary * 1.8} r="3" fill="#0ea5e9" />

                  {/* Балл */}
                  <text x={60 + i * 80} y={200 - d.secondary * 1.8 - 12} textAnchor="middle"
                    className="fill-white text-xs font-bold">{d.secondary}</text>

                  {/* Дата */}
                  <text x={60 + i * 80} y={218} textAnchor="middle"
                    className="fill-gray-500 text-[9px]">{d.date}</text>

                  {/* Первичный балл */}
                  <text x={60 + i * 80} y={200 - d.secondary * 1.8 - 24} textAnchor="middle"
                    className="fill-gray-400 text-[8px]">{d.primary} п.</text>
                </g>
              ))}
            </svg>
          </div>

          {/* Легенда */}
          <div className="flex items-center justify-center gap-6 mt-3 text-xs text-gray-400">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-primary-500" />
              <span>Вторичный балл (0-100)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-0.5 bg-gray-500" style={{ borderTop: '1px dashed' }} />
              <span>Первичный балл (0-29)</span>
            </div>
          </div>
        </div>
      )}

      {/* Домашки + Успешность */}
      {hwTotal > 0 && (
        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold">Домашние задания</h3>
            <span className="text-sm text-primary-400 font-medium">{hwSuccessRate}%</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Выполнено: {hwCompleted}/{hwTotal}</span>
                <span className="text-gray-500">{hwTotalScore}/{hwMaxScore} баллов</span>
              </div>
              <div className="h-3 bg-dark-bg rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-primary-500 to-green-500 rounded-full"
                  style={{ width: `${hwPercent}%` }} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick links */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button onClick={() => navigate('/tasks')} className="card hover:border-primary-600 transition-colors text-left">
          <BookOpen className="w-8 h-8 text-primary-500 mb-2" />
          <h3 className="font-semibold">Банк заданий</h3>
          <p className="text-sm text-gray-400">{totalTasks} заданий</p>
        </button>
        <button onClick={() => navigate('/variants')} className="card hover:border-primary-600 transition-colors text-left">
          <FileText className="w-8 h-8 text-primary-500 mb-2" />
          <h3 className="font-semibold">Варианты</h3>
          <p className="text-sm text-gray-400">
            {assignedVariants?.filter(v => !v.is_completed).length || 0} активных
          </p>
        </button>
        <button onClick={() => navigate('/homework')} className="card hover:border-primary-600 transition-colors text-left">
          <ClipboardList className="w-8 h-8 text-primary-500 mb-2" />
          <h3 className="font-semibold">Домашние задания</h3>
          <p className="text-sm text-gray-400">{activeHw.length} активных</p>
        </button>
      </div>

      {/* Личная доска */}
      {whiteboard?.url && (
        <div className="card border-primary-500/30 bg-primary-500/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-primary-500/20 rounded-lg flex items-center justify-center">
              <LinkIcon className="w-5 h-5 text-primary-400" />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold">Моя личная доска</h3>
              <p className="text-sm text-gray-400">Преподаватель назначил вам доску</p>
            </div>
            <a
              href={whiteboard.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              Открыть
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

// ==================== ПРЕПОДАВАТЕЛЬ ====================
function TeacherHome() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const [selectedStudent, setSelectedStudent] = useState(null)
  const [generatedCode, setGeneratedCode] = useState(null)
  const [editingWhiteboard, setEditingWhiteboard] = useState(null)
  const [whiteboardUrl, setWhiteboardUrl] = useState('')
  const [editingNotes, setEditingNotes] = useState(null)
  const [showingCode, setShowingCode] = useState(null)
  const [reportPeriods, setReportPeriods] = useState({})
  const [reportLoadingId, setReportLoadingId] = useState(null)
  const [commentTexts, setCommentTexts] = useState({})
  const [commentLoadingId, setCommentLoadingId] = useState(null)
  const [commentSavingId, setCommentSavingId] = useState(null)
  const [confirmRegenerateCode, setConfirmRegenerateCode] = useState(null)
  const [commentEdit, setCommentEdit] = useState(null) // { studentId, taskNumber, status, comment }
  const [checklistSavingTask, setChecklistSavingTask] = useState(null)
  const queryClient = useQueryClient()

  // Загружаем итоговый комментарий при разворачивании ученика
  useEffect(() => {
    if (selectedStudent) {
      setCommentLoadingId(selectedStudent.id)
      reportsApi.getComment(selectedStudent.id)
        .then(res => setCommentTexts(prev => ({ ...prev, [selectedStudent.id]: res.data.text || '' })))
        .catch(() => {})
        .finally(() => setCommentLoadingId(null))
    }
  }, [selectedStudent])

  const handleDownloadStudentReport = async (studentId) => {
    setReportLoadingId(studentId)
    try {
      const params = periodToParams(reportPeriods[studentId] || 'all')
      const res = await reportsApi.getStudentPdf(studentId, params)
      const student = students.find(s => s.id === studentId)
      const name = (student?.full_name || 'ученик').trim().replace(/\s+/g, '_')
      downloadBlob(res.data, `Отчёт_${name}_${new Date().toLocaleDateString('ru-RU')}.pdf`)
    } catch (err) {
      toast.error(await errorDetail(err, 'Не удалось сформировать отчёт'))
    } finally {
      setReportLoadingId(null)
    }
  }

  const handleSaveComment = async (studentId) => {
    setCommentSavingId(studentId)
    try {
      await reportsApi.setComment(studentId, (commentTexts[studentId] || '').trim())
      toast.success('Комментарий сохранён')
    } catch (err) {
      toast.error(await errorDetail(err, 'Ошибка сохранения комментария'))
    } finally {
      setCommentSavingId(null)
    }
  }

  // ===== Чек-лист заданий =====
  const { data: checklist } = useQuery({
    queryKey: ['teacherChecklist'],
    queryFn: () => checklistApi.getChecklist().then(res => res.data),
  })
  const cellMap = {}
  ;(checklist || []).forEach(i => { cellMap[`${i.student_id}:${i.task_number}`] = i })

  // Обновить кэш чек-листа (item.id === 0 → ячейка удалена на сервере)
  const setChecklistCache = (item) => {
    queryClient.setQueryData(['teacherChecklist'], (old) => {
      const rest = (old || []).filter(i => !(i.student_id === item.student_id && i.task_number === item.task_number))
      if (item.id) return [...rest, item]
      return rest
    })
  }

  // Клик по ячейке: не отмечено → done (зелёный) → in_progress (жёлтый) → не отмечено
  const cycleStatus = async (studentId, taskNumber) => {
    const current = cellMap[`${studentId}:${taskNumber}`]
    const next = current?.status === 'done' ? 'in_progress' : current?.status === 'in_progress' ? null : 'done'
    // Оптимистичное обновление (синтетический id для новых ячеек)
    setChecklistCache({ id: current?.id || -Date.now(), student_id: studentId, task_number: taskNumber, status: next, comment: current?.comment || null })
    try {
      const res = await checklistApi.setItem(studentId, taskNumber, { status: next, comment: current?.comment || null })
      setChecklistCache(res.data)
    } catch (err) {
      queryClient.invalidateQueries(['teacherChecklist'])
      toast.error(err.response?.data?.detail || 'Ошибка обновления чек-листа')
    }
  }

  const handleSaveChecklistComment = async () => {
    if (!commentEdit) return
    setChecklistSavingTask(`${commentEdit.studentId}:${commentEdit.taskNumber}`)
    try {
      const res = await checklistApi.setItem(commentEdit.studentId, commentEdit.taskNumber, {
        status: commentEdit.status || null,
        comment: (commentEdit.comment || '').trim() || null,
      })
      setChecklistCache(res.data)
      setCommentEdit(null)
      toast.success('Комментарий сохранён')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка сохранения')
    } finally {
      setChecklistSavingTask(null)
    }
  }

  // Сменить код доступа ученика (старый деактивируется)
  const handleRegenerateCode = async (studentId) => {
    try {
      const res = await accessCodesApi.regenerateStudentCode(studentId)
      const code = res.data.code
      toast.success(`Новый код: ${code}`)
      setShowingCode(studentId)
      setGeneratedCode(code)
      refetch()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Ошибка смены кода')
    }
  }

  const { data: dashboard, refetch } = useQuery({
    queryKey: ['teacherDashboard'],
    queryFn: () => statisticsApi.getTeacherDashboard().then(res => res.data),
  })

  // Загружаем ссылки на доски всех учеников
  const { data: whiteboardLinks } = useQuery({
    queryKey: ['whiteboardLinks'],
    queryFn: async () => {
      const links = {}
      const students = dashboard?.students || []
      for (const s of students) {
        try {
          const res = await whiteboardApi.getStudentLink(s.id)
          if (res.data.url) links[s.id] = res.data.url
        } catch {}
      }
      return links
    },
    enabled: !!dashboard?.students?.length,
  })

  const deleteStudentMutation = useMutation({
    mutationFn: (studentId) => statisticsApi.deleteStudent(studentId),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherDashboard'])
      toast.success('Ученик удалён')
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка удаления'),
  })

  const restoreStudentMutation = useMutation({
    mutationFn: (studentId) => statisticsApi.restoreStudent(studentId),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherDashboard'])
      toast.success('Ученик восстановлен')
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка'),
  })

  const [confirmDeleteStudent, setConfirmDeleteStudent] = useState(null)

  const handleDeleteStudent = (e, student) => {
    e.stopPropagation()
    setConfirmDeleteStudent(student)
  }

  const [editingNameId, setEditingNameId] = useState(null)
  const [editingName, setEditingName] = useState('')

  const updateNameMutation = useMutation({
    mutationFn: ({ id, name }) => statisticsApi.updateStudentName(id, name),
    onSuccess: () => {
      queryClient.invalidateQueries(['teacherDashboard'])
      setEditingNameId(null)
      toast.success('Имя обновлено')
    },
    onError: (err) => toast.error(err.response?.data?.detail || 'Ошибка'),
  })

  const handleSaveName = (studentId) => {
    const trimmed = editingName.trim()
    if (trimmed) {
      updateNameMutation.mutate({ id: studentId, name: trimmed })
    } else {
      setEditingNameId(null)
    }
  }

  const students = [...(dashboard?.students || [])].sort((a, b) => {
    if (a.is_marked_for_deletion && !b.is_marked_for_deletion) return 1
    if (!a.is_marked_for_deletion && b.is_marked_for_deletion) return -1
    return 0
  })
  const summary = dashboard?.summary || {}

  const handleGenerateCode = async () => {
    try {
      const res = await accessCodesApi.generateCodes({ count: 1 })
      const code = res.data[0]?.code
      if (code) {
        setGeneratedCode(code)
        toast.success(`Новый код: ${code}`)
        refetch()
      }
    } catch { toast.error('Ошибка генерации кода') }
  }

  const handleSaveWhiteboard = async (studentId) => {
    if (!whiteboardUrl.trim()) {
      toast.error('Введите ссылку')
      return
    }
    try {
      await whiteboardApi.setLink({ student_id: studentId, url: whiteboardUrl })
      toast.success('Ссылка сохранена!')
      setEditingWhiteboard(null)
      setWhiteboardUrl('')
      queryClient.invalidateQueries(['whiteboardLinks'])
    } catch {
      toast.error('Ошибка сохранения')
    }
  }

  const [confirmDeleteWhiteboard, setConfirmDeleteWhiteboard] = useState(null)

  const handleDeleteWhiteboard = async (studentId) => {
    try {
      await whiteboardApi.deleteLink(studentId)
      toast.success('Ссылка удалена')
      setEditingWhiteboard(null)
      queryClient.invalidateQueries(['whiteboardLinks'])
    } catch {
      toast.error('Ошибка удаления')
    }
  }

  const formatLastActive = (dateStr) => {
    if (!dateStr) return 'Неизвестно'
    const d = parseApiDate(dateStr)
    const now = new Date()
    const diffMs = now - d
    const diffMin = Math.floor(diffMs / 60000)
    const diffH = Math.floor(diffMs / 3600000)
    const diffD = Math.floor(diffMs / 86400000)
    if (diffMin < 1) return 'Только что'
    if (diffMin < 60) return `${diffMin} мин назад`
    if (diffH < 24) return `${diffH} ч назад`
    if (diffD < 7) return `${diffD} дн. назад`
    return d.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-2xl font-bold text-white">Панель преподавателя</h1>
        <p className="text-gray-400">{user?.full_name}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card text-center">
          <p className="text-3xl font-bold text-primary-400">{summary.total_students || 0}</p>
          <p className="text-sm text-gray-400">учеников</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-green-400">{summary.active_students_week || 0}</p>
          <p className="text-sm text-gray-400">активных за неделю</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-purple-400">{summary.total_codes || 0}</p>
          <p className="text-sm text-gray-400">кодов создано</p>
        </div>
        <div className="card text-center">
          <p className="text-3xl font-bold text-orange-400">{summary.total_tasks || 0}</p>
          <p className="text-sm text-gray-400">заданий в базе</p>
        </div>
      </div>

      {generatedCode && (
        <div className="card border-primary-500/30 bg-primary-500/5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-400">Последний сгенерированный код:</p>
              <p className="text-2xl font-mono font-bold text-primary-400">{generatedCode}</p>
            </div>
            <button onClick={() => { navigator.clipboard.writeText(generatedCode); toast.success('Скопировано!') }}
              className="p-2 text-gray-400 hover:text-white">
              <Copy className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button onClick={handleGenerateCode} className="card hover:border-primary-600 transition-colors text-left">
          <Key className="w-8 h-8 text-primary-500 mb-2" />
          <h3 className="font-semibold">Генерировать код</h3>
          <p className="text-sm text-gray-400">Новый код доступа для ученика</p>
        </button>
        <button onClick={() => navigate('/teacher/homework')} className="card hover:border-primary-600 transition-colors text-left">
          <ClipboardList className="w-8 h-8 text-primary-500 mb-2" />
          <h3 className="font-semibold">Создать ДЗ</h3>
          <p className="text-sm text-gray-400">Назначить домашнее задание</p>
        </button>
      </div>

      <div id="students" className="card">
        <h2 className="font-semibold mb-4">Ученики ({students.length})</h2>
        {students.length === 0 ? (
          <p className="text-gray-400 text-center py-4">Пока нет учеников. Сгенерируйте код для входа.</p>
        ) : (
          <div className="space-y-2">
            {students.map(s => (
              <div key={s.id}
                className={`p-3 rounded-lg border cursor-pointer transition-all ${
                  s.is_marked_for_deletion
                    ? 'border-red-500/50 bg-red-500/5 opacity-60'
                    : selectedStudent?.id === s.id ? 'border-primary-500 bg-primary-500/5' : 'border-dark-border hover:border-dark-border'
                }`}
                onClick={() => setSelectedStudent(selectedStudent?.id === s.id ? null : s)}>
                {s.is_marked_for_deletion && (
                  <div className="mb-2 px-2 py-1 bg-red-500/10 border border-red-500/30 rounded text-xs text-red-400 flex items-center justify-between">
                    <span>Удаление {s.deletion_date ? new Date(s.deletion_date).toLocaleDateString('ru-RU') + ' МСК' : ''}</span>
                    <button onClick={(e) => { e.stopPropagation(); restoreStudentMutation.mutate(s.id) }}
                      className="px-2 py-0.5 bg-green-500/20 text-green-400 rounded hover:bg-green-500/30">
                      Восстановить
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    {editingNameId === s.id ? (
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => handleSaveName(s.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveName(s.id); if (e.key === 'Escape') setEditingNameId(null) }}
                        onClick={(e) => e.stopPropagation()}
                        autoFocus
                        className="font-medium bg-dark-surface border border-primary-500 rounded px-2 py-0.5 text-white text-sm focus:outline-none"
                        style={{ width: Math.max(editingName.length, 8) + 'ch' }}
                      />
                    ) : (
                      <p
                        className="font-medium cursor-pointer hover:text-primary-400 transition-colors inline-block"
                        onDoubleClick={(e) => { e.stopPropagation(); setEditingNameId(s.id); setEditingName(s.full_name) }}
                        title="Дважды кликните чтобы изменить имя"
                      >
                        {s.full_name}
                        {s.is_marked_for_deletion && <span className="ml-2 text-red-400 text-xs">(удаляется)</span>}
                      </p>
                    )}
                    <div className="flex items-center gap-4 text-sm text-gray-400">
                      <span>Решений: {s.total_submissions}</span>
                      <span>Точность: {s.accuracy.toFixed(0)}%</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatLastActive(s.last_active)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right ml-4">
                    <p className="text-sm font-medium">{s.variant_average} б.</p>
                    <p className="text-xs text-gray-500">{s.homework_progress}% ДЗ</p>
                  </div>
                </div>

                {selectedStudent?.id === s.id && (
                  <div className="mt-3 pt-3 border-t border-dark-border space-y-3">
                    {/* Самостоятельные решения */}
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Самостоятельные решения (банк заданий)</p>
                      <div className="grid grid-cols-3 gap-3 text-sm">
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Решений</p>
                          <p className="font-medium">{s.total_submissions}</p>
                        </div>
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Верных</p>
                          <p className="text-green-400 font-medium">{s.correct_submissions}</p>
                        </div>
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Точность</p>
                          <p className="text-primary-400 font-medium">{s.accuracy.toFixed(1)}%</p>
                        </div>
                      </div>
                    </div>

                    {/* Варианты */}
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Пробные варианты</p>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Пройдено</p>
                          <p className="font-medium">{s.completed_attempts}</p>
                        </div>
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Средний балл за 3 посл.</p>
                          <p className="font-medium text-primary-400">{s.variant_average} б.</p>
                        </div>
                      </div>
                    </div>

                    {/* Домашки */}
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Домашние задания</p>
                      <div className="grid grid-cols-3 gap-3 text-sm">
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Выполнено</p>
                          <p className="font-medium">{s.completed_homeworks}/{s.total_homeworks}</p>
                        </div>
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Баллы за ДЗ</p>
                          <p className="font-medium">{s.hw_total_score}</p>
                        </div>
                        <div className="p-2 bg-dark-bg rounded">
                          <p className="text-gray-500 text-xs">Прогресс</p>
                          <p className="font-medium">{s.homework_progress}%</p>
                        </div>
                      </div>
                    </div>

                    {/* Отчёт PDF + итоговый комментарий */}
                    <div className="p-3 bg-dark-bg rounded-lg border border-dark-border">
                      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                        <p className="text-xs text-gray-500">PDF-отчёт по работе ученика</p>
                        <div className="flex items-center gap-2">
                          <select
                            value={reportPeriods[s.id] || 'all'}
                            onChange={(e) => setReportPeriods(prev => ({ ...prev, [s.id]: e.target.value }))}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-dark-surface border border-dark-border rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-primary-500"
                          >
                            <option value="all">Всё время</option>
                            <option value="month">Месяц</option>
                            <option value="quarter">Квартал</option>
                            <option value="year">Год</option>
                          </select>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDownloadStudentReport(s.id) }}
                            disabled={reportLoadingId === s.id}
                            className="px-3 py-1.5 bg-primary-500 text-white rounded text-xs hover:bg-primary-600 disabled:opacity-50 flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3" />
                            {reportLoadingId === s.id ? 'Формируем…' : 'Скачать PDF'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 mb-1">Итоговый комментарий (появится в отчёте)</p>
                        <textarea
                          value={commentTexts[s.id] || ''}
                          onChange={(e) => setCommentTexts(prev => ({ ...prev, [s.id]: e.target.value }))}
                          onClick={(e) => e.stopPropagation()}
                          placeholder={commentLoadingId === s.id ? 'Загрузка…' : 'Например: отличная динамика, продолжайте в том же темпе!'}
                          rows={2}
                          className="w-full bg-dark-surface border border-dark-border rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500"
                        />
                        <div className="flex justify-end mt-1.5">
                          <button
                            onClick={(e) => { e.stopPropagation(); handleSaveComment(s.id) }}
                            disabled={commentSavingId === s.id}
                            className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-white disabled:opacity-50"
                          >
                            {commentSavingId === s.id ? 'Сохраняем…' : 'Сохранить комментарий'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-gray-500">Последняя активность: {s.last_active ? new Date(s.last_active).toLocaleString('ru-RU') + ' МСК' : '—'}</p>

                    <div className="flex gap-2 flex-wrap">
                      <button onClick={(e) => { e.stopPropagation(); navigate(`/teacher/homework?student=${s.id}`) }}
                        className="px-3 py-1 bg-primary-500/20 text-primary-400 rounded text-xs hover:bg-primary-500/30">
                        Выдать ДЗ
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); setEditingNotes(editingNotes === s.id ? null : s.id) }}
                        className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-white flex items-center gap-1">
                        <StickyNote className="w-3 h-3" />
                        Шаблоны
                      </button>
                      <button onClick={(e) => {
                        e.stopPropagation();
                        setEditingWhiteboard(editingWhiteboard === s.id ? null : s.id)
                        setWhiteboardUrl(whiteboardLinks?.[s.id] || '')
                      }}
                        className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-white flex items-center gap-1">
                        <LinkIcon className="w-3 h-3" />
                        {whiteboardLinks?.[s.id] ? 'Доска' : '+ Доска'}
                      </button>
                      {s.access_code && (
                        <button onClick={(e) => { e.stopPropagation(); setShowingCode(showingCode === s.id ? null : s.id) }}
                          className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-white flex items-center gap-1">
                          <Key className="w-3 h-3" />
                          {showingCode === s.id ? s.access_code : 'Ключ'}
                        </button>
                      )}
                      {s.access_code && (
                        <button onClick={(e) => { e.stopPropagation(); setConfirmRegenerateCode(s) }}
                          title="Сменить код: старый перестанет работать, будет создан новый, привязанный к ученику"
                          className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-primary-400 flex items-center gap-1">
                          <RefreshCw className="w-3 h-3" />
                          Сменить код
                        </button>
                      )}
                      <button onClick={(e) => handleDeleteStudent(e, s)}
                        className="px-3 py-1 bg-dark-bg text-gray-400 rounded text-xs hover:text-red-400 flex items-center gap-1">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Форма редактирования доски */}
                    {editingWhiteboard === s.id && (
                      <div className="mt-2 p-3 bg-dark-bg rounded-lg border border-dark-border">
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={whiteboardUrl}
                            onChange={(e) => setWhiteboardUrl(e.target.value)}
                            placeholder="https://miro.com/app/board/..."
                            className="flex-1 bg-dark-surface border border-dark-border rounded px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500"
                            onClick={(e) => e.stopPropagation()}
                          />
                          <button onClick={(e) => { e.stopPropagation(); handleSaveWhiteboard(s.id) }}
                            className="px-3 py-1.5 bg-primary-500 text-white rounded text-xs hover:bg-primary-600">
                            Сохранить
                          </button>
                          {whiteboardLinks?.[s.id] && (
                            <button onClick={(e) => { e.stopPropagation(); setConfirmDeleteWhiteboard(s.id) }}
                              className="px-3 py-1.5 bg-red-500/20 text-red-400 rounded text-xs hover:bg-red-500/30">
                              Удалить
                            </button>
                          )}
                        </div>
                        {whiteboardLinks?.[s.id] && (
                          <a href={whiteboardLinks[s.id]} target="_blank" rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-2 flex items-center gap-1 text-xs text-primary-400 hover:text-primary-300">
                            <ExternalLink className="w-3 h-3" />
                            {whiteboardLinks[s.id]}
                          </a>
                        )}
                      </div>
                    )}

                    {/* Форма редактирования шаблонов */}
                    {editingNotes === s.id && (
                      <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                        <NotesPage studentId={s.id} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Чек-лист заданий: колонки — ученики, строки — задания */}
      {students.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <h2 className="font-semibold">Чек-лист заданий</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-gray-400">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-green-500/20 border border-green-500/50 inline-block" /> Прошли полностью
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-yellow-500/20 border border-yellow-500/50 inline-block" /> Ещё проходим
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-dark-bg border border-dark-border inline-block" /> Не отмечено
              </span>
              <span className="flex items-center gap-1.5">
                <Pencil className="w-3 h-3 text-primary-400 shrink-0" /> комментарий
              </span>
            </div>
          </div>
          <p className="text-xs text-gray-500 mb-3">Клик по ячейке — переключить статус. Карандаш — комментарий к ячейке.</p>
          <div className="overflow-auto max-h-[480px] rounded-lg border border-dark-border">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-dark-surface px-2 py-2 text-center text-xs text-gray-400 border-b border-dark-border w-12 sm:w-16 min-w-[48px] max-w-[60px]">
                    №
                  </th>
                  {students.map(s => (
                    <th key={s.id} className="px-1 py-2 text-center border-b border-dark-border" title={s.full_name}>
                      <div className="text-xs text-gray-400 truncate max-w-[180px] mx-auto">{s.full_name}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CHECKLIST_TASKS.map(task => {
                  return (
                    <tr key={task}>
                      <td className="sticky left-0 z-10 bg-dark-surface px-2 py-1.5 border-b border-dark-border/50 text-gray-300 text-center font-mono text-xs w-12 sm:w-16 min-w-[48px] max-w-[60px]">
                        {task}
                      </td>
                      {students.map(s => {
                        const cell = cellMap[`${s.id}:${task}`]
                        return (
                          <td key={s.id} className="px-1 py-1 border-b border-dark-border/50 align-top group relative">
                            <button
                              onClick={() => cycleStatus(s.id, task)}
                              title={cell?.status === 'done' ? 'Прошли полностью. Клик: ещё проходим'
                                : cell?.status === 'in_progress' ? 'Ещё проходим. Клик: снять отметку'
                                : 'Не отмечено. Клик: прошли полностью'}
                              className={`w-full px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                                cell?.status === 'done' ? 'bg-green-500/15 border-green-500/40 hover:bg-green-500/25'
                                : cell?.status === 'in_progress' ? 'bg-yellow-500/15 border-yellow-500/40 hover:bg-yellow-500/25'
                                : 'bg-dark-bg border-dark-border hover:border-primary-500'
                              }`}
                            >
                              <div className="flex items-start gap-1.5">
                                {cell?.status && (
                                  <span className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${
                                    cell?.status === 'done' ? 'bg-green-500' : 'bg-yellow-500'
                                  }`} />
                                )}
                                {cell?.comment ? (
                                  <span className="text-xs text-gray-300 leading-snug break-words whitespace-pre-wrap">{cell.comment}</span>
                                ) : cell?.status === 'done' ? (
                                  <span className="text-xs text-green-400/70">Прошли</span>
                                ) : cell?.status === 'in_progress' ? (
                                  <span className="text-xs text-yellow-400/70">Проходим</span>
                                ) : (
                                  <span className="text-xs text-gray-700">—</span>
                                )}
                              </div>
                            </button>
                            <button
                              onClick={() => setCommentEdit({ studentId: s.id, taskNumber: task, status: cell?.status || null, comment: cell?.comment || '' })}
                              title="Редактировать комментарий"
                              className="absolute -top-1 -right-1 w-[18px] h-[18px] rounded-full bg-primary-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-primary-400 transition-opacity z-10"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {confirmDeleteStudent && (
        <ConfirmDialog
          title={confirmDeleteStudent.is_marked_for_deletion ? 'Удалить ученика?' : 'Пометить на удаление?'}
          message={
            confirmDeleteStudent.is_marked_for_deletion
              ? `Окончательно удалить ученика "${confirmDeleteStudent.full_name}"?\n\nЭто действие необратимо!`
              : `Пометить ученика "${confirmDeleteStudent.full_name}" на удаление?\n\nУченик будет скрыт из списка и удалён через 30 дней. До этого момента его можно восстановить.`
          }
          confirmText={confirmDeleteStudent.is_marked_for_deletion ? 'Удалить навсегда' : 'Пометить на удаление'}
          onConfirm={() => deleteStudentMutation.mutate(confirmDeleteStudent.id)}
          onClose={() => setConfirmDeleteStudent(null)}
        />
      )}

      {confirmDeleteWhiteboard && (
        <ConfirmDialog
          title="Удалить ссылку?"
          message="Ссылка на онлайн-доску для этого ученика будет удалена."
          confirmText="Удалить"
          onConfirm={() => handleDeleteWhiteboard(confirmDeleteWhiteboard)}
          onClose={() => setConfirmDeleteWhiteboard(null)}
        />
      )}

      {confirmRegenerateCode && (
        <ConfirmDialog
          title="Сменить код доступа?"
          message={`Старый код ученика "${confirmRegenerateCode.full_name}" перестанет работать. Будет создан новый код, сразу привязанный к этому ученику — он сможет войти по нему под своей учётной записью.`}
          confirmText="Сменить код"
          onConfirm={() => handleRegenerateCode(confirmRegenerateCode.id)}
          onClose={() => setConfirmRegenerateCode(null)}
        />
      )}

      {/* Модалка комментария к ячейке чек-листа */}
      {commentEdit && (
        <div className="fixed inset-0 !mt-0 z-[100] flex items-center justify-center p-4 bg-black/60" onClick={() => setCommentEdit(null)}>
          <div className="card max-w-md w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold">
              Задание {commentEdit.taskNumber}
              <span className="block text-sm font-normal text-gray-400 mt-0.5">
                {students.find(s => s.id === commentEdit.studentId)?.full_name || 'Ученик'}
              </span>
            </h3>
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span>Статус:</span>
              <button
                onClick={() => setCommentEdit(prev => ({ ...prev, status: prev?.status === 'done' ? null : 'done' }))}
                className={`px-2 py-1 rounded flex items-center gap-1.5 border transition-colors ${
                  commentEdit.status === 'done' ? 'bg-green-500 border-green-400 text-white' : 'bg-dark-bg border-dark-border text-gray-400 hover:border-green-400'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded bg-green-500 inline-block" /> Прошли
              </button>
              <button
                onClick={() => setCommentEdit(prev => ({ ...prev, status: prev?.status === 'in_progress' ? null : 'in_progress' }))}
                className={`px-2 py-1 rounded flex items-center gap-1.5 border transition-colors ${
                  commentEdit.status === 'in_progress' ? 'bg-yellow-500 border-yellow-400 text-white' : 'bg-dark-bg border-dark-border text-gray-400 hover:border-yellow-400'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded bg-yellow-500 inline-block" /> Проходим
              </button>
            </div>
            <textarea
              value={commentEdit.comment || ''}
              onChange={(e) => setCommentEdit(prev => ({ ...prev, comment: e.target.value }))}
              rows={3}
              autoFocus
              placeholder="Комментарий преподавателя (необязательно)"
              className="w-full bg-dark-surface border border-dark-border rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setCommentEdit(null)}
                className="px-3 py-1.5 text-sm bg-gray-600 hover:bg-gray-700 text-white rounded-lg">
                Отмена
              </button>
              <button onClick={handleSaveChecklistComment}
                disabled={checklistSavingTask === `${commentEdit.studentId}:${commentEdit.taskNumber}`}
                className="px-3 py-1.5 text-sm bg-primary-500 hover:bg-primary-600 text-white rounded-lg disabled:opacity-50">
                {checklistSavingTask === `${commentEdit.studentId}:${commentEdit.taskNumber}` ? 'Сохранение…' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
