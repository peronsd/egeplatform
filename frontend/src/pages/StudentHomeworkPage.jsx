import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { homeworkApi, tasksApi } from '../api/api'
import {
  BookOpen, Clock, CheckCircle, Send, MessageSquare,
  ChevronDown, ChevronUp, Check, X, FileText, Paperclip, Loader2
} from 'lucide-react'
import { useAuthStore } from '../store/useStore'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import MarkdownRenderer from '../components/MarkdownRenderer'
import FileUpload from '../components/FileUpload'
import CodeEditor from '../components/CodeEditor'
import AnswerTable from '../components/AnswerTable'
import toast from 'react-hot-toast'

function TaskItem({ task, submission, onSubmit, showLint, isOverdue }) {
  const [answer, setAnswer] = useState('')
  const [tableAnswers, setTableAnswers] = useState(() => {
    if (task?.answer_table_rows > 0 && submission?.answers) {
      const flat = submission.answers
      const rows = task.answer_table_rows
      return Array.from({ length: rows }, (_, r) => [flat[r * 2] || '', flat[r * 2 + 1] || ''])
    }
    return []
  })
  const [code, setCode] = useState('')
  const [comment, setComment] = useState('')
  const [files, setFiles] = useState([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const initializedRef = useRef(false)

  useEffect(() => {
    if (submission && !initializedRef.current) {
      setAnswer(submission.answers?.[0] || '')
      setCode(submission.code || '')
      setComment(submission.student_comment || '')
      if (submission.file_url) {
        setFiles([{ filename: submission.file_name || 'Файл', path: submission.file_url }])
      }
      initializedRef.current = true
    }
  }, [submission])

  const isCorrect = submission?.is_correct
  const isChecked = submission?.status === 'checked'
  const score = submission?.score || 0
  // Deadline is informational only - students can still submit after deadline
  const isLocked = isChecked

  const handleSubmit = async () => {
    if (task.answer_table_rows > 0) {
      const flat = tableAnswers.flat()
      if (!flat.some(v => v.trim())) {
        toast.error('Заполните таблицу ответов')
        return
      }
      setIsSubmitting(true)
      await onSubmit(task.id, {
        answers: flat,
        code: code || null,
        student_comment: comment || null,
        file_url: files.length > 0 ? files[0].path : null,
        file_name: files.length > 0 ? files[0].filename : null,
      })
      setIsSubmitting(false)
    } else if (!answer.trim() && !code.trim()) {
      toast.error('Введите ответ или код')
      return
    } else {
      setIsSubmitting(true)
      await onSubmit(task.id, {
        answers: answer ? [answer] : null,
        code: code || null,
        student_comment: comment || null,
        file_url: files.length > 0 ? files[0].path : null,
        file_name: files.length > 0 ? files[0].filename : null,
      })
      setIsSubmitting(false)
    }
  }

  return (
    <div className={`p-4 rounded-lg border transition-all ${
      isChecked ? (isCorrect ? 'border-green-500/30 bg-green-500/5' : 'border-red-500/30 bg-red-500/5')
      : 'border-dark-border/50'
    }`}>
      <div className="flex items-center gap-2 mb-3">
        <span className="px-2 py-1 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{task.id}</span>
        <span className="px-2 py-1 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {task.number >= 19 && task.number <= 21 ? '19-21' : task.number}</span>
        <span className="text-gray-400 text-sm flex-1">{task.title}</span>
        {isChecked && (
          <span className={`flex items-center gap-1 text-sm font-medium ${isCorrect ? 'text-green-400' : score > 0 ? 'text-amber-400' : 'text-red-400'}`}>
            {isCorrect ? <><CheckCircle className="w-4 h-4" />{score} б.</> : <><X className="w-4 h-4" />{score} б.</>}
          </span>
        )}
      </div>

      <div className="mb-3"><MarkdownRenderer content={task.description} /></div>

      {task.images?.length > 0 && (
        <div className="mb-3 flex gap-2 flex-wrap">
          {task.images.map((img, i) => (
            <img key={i} src={img} alt="" className="max-h-32 rounded-lg border border-dark-border/50" />
          ))}
        </div>
      )}

      {task.attachments?.length > 0 && (
        <div className="mb-3 space-y-1">
          <p className="text-xs text-gray-500 flex items-center gap-1"><Paperclip className="w-3 h-3" /> Файлы задания:</p>
          {task.attachments.map((att, i) => (
            <a key={i} href={att.path} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
              <FileText className="w-4 h-4" />{att.filename}
            </a>
          ))}
        </div>
      )}

      {/* Sub-questions (19-21) */}
      {task.sub_questions?.length > 0 && (
        <div className="mb-4 space-y-4">
          <h4 className="text-sm font-medium text-gray-400">Подпункты:</h4>
          {task.sub_questions.map((sub, i) => (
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
              {isChecked && !(submission?.answers?.[i + 1]) && sub.correct_answers?.length > 0 && (
                <div className="flex items-center gap-2 p-2 bg-green-500/10 border border-green-500/30 rounded-lg mt-2">
                  <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" />
                  <span className="text-sm text-green-400">Ответ: <span className="font-medium">{sub.correct_answers.join(', ')}</span></span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {task.answer_table_rows > 0 ? (
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-2">Ответы</label>
            <AnswerTable
              rows={task.answer_table_rows}
              values={tableAnswers}
              onChange={setTableAnswers}
              readOnly={isLocked}
              showCorrect={isChecked ? true : false}
            />
          </div>
        ) : (
          <input type="text" value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={isLocked}
            placeholder={isLocked ? '' : 'Ответ...'}
            className={`w-full border rounded-lg px-3 py-2 text-sm ${isLocked ? 'bg-dark-surface border-dark-border/30 text-gray-400' : 'bg-dark-bg border-dark-border text-white placeholder-gray-500 focus:outline-none focus:border-primary-500'}`} />
        )}

        {isChecked && !isCorrect && task.correct_answers?.length > 0 && (
          <div className="flex items-center gap-2 p-2 bg-green-500/10 border border-green-500/30 rounded-lg">
            <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" />
            <span className="text-sm text-green-400">Правильный ответ: <span className="font-medium">{task.correct_answers.join(', ')}</span></span>
          </div>
        )}

        {task.is_code_task && (
          isLocked ? (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Ваш код:</label>
              <CodeEditor value={code} onChange={() => {}} placeholder="" rows={6} showLint={false} />
            </div>
          ) : (
            <CodeEditor value={code} onChange={(val) => setCode(val)} placeholder="# Код..." rows={6} showLint={showLint} />
          )
        )}

        {task.is_file_task && (
          <div>
            <label className="block text-xs text-gray-500 mb-1 flex items-center gap-1"><Paperclip className="w-3 h-3" /> Ваш файл</label>
            <FileUpload files={files} onChange={setFiles} maxFiles={1} disabled={isLocked} />
          </div>
        )}

        <input type="text" value={comment} onChange={(e) => setComment(e.target.value)} disabled={isLocked}
          placeholder={isLocked ? '' : 'Комментарий...'}
          className={`w-full border rounded-lg px-3 py-2 text-sm ${isLocked ? 'bg-dark-surface border-dark-border/30 text-gray-400' : 'bg-dark-bg border-dark-border text-white placeholder-gray-500 focus:outline-none focus:border-primary-500'}`} />

        {!isLocked && (
          <button onClick={handleSubmit} disabled={isSubmitting}
            className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm transition-colors disabled:opacity-50">
            <Send className="w-4 h-4" />
            {isSubmitting ? 'Отправка...' : 'Проверить'}
          </button>
        )}

        {submission?.comments?.length > 0 && (
          <div className="mt-2 space-y-1">
            {submission.comments.map((c, i) => (
              <div key={i} className="p-2 bg-primary-500/10 rounded text-xs">
                <span className="text-primary-400">{c.author}:</span>{' '}
                <span className="text-gray-300">{c.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Отдельный компонент карточки домашки с ленивой загрузкой задач
function HomeworkCard({ 
  hw, 
  isCompleted, 
  isExpanded, 
  onToggle, 
  onTaskSubmit, 
  showLint,
  user 
}) {
  const taskIds = hw.task_ids || []
  const taskCount = taskIds.length
  
  const submittedCount = hw.submissions?.length || 0
  const totalScore = hw.submissions?.reduce((sum, s) => sum + (s.score || 0), 0) || 0
  const correctCount = hw.submissions?.filter(s => s.is_correct).length || 0
  const isOverdue = hw.is_overdue

  // Ленивая загрузка ПОЛНЫХ задач только при развороте
  const { data: tasks, isLoading: tasksLoading } = useQuery({
    queryKey: ['homework-full-tasks-v2', hw.id],
    queryFn: async () => {
      if (taskIds.length === 0) return []
      const promises = taskIds.map(id => tasksApi.getTask(id).then(r => r.data))
      return Promise.all(promises)
    },
    enabled: isExpanded && taskIds.length > 0,
    staleTime: 5 * 60 * 1000, // кэш 5 мин
  })

  // Вычисляем maxScore из загруженных задач (после первого разворота будет кэширован)
  const maxScore = tasks?.reduce((sum, t) => sum + (t.max_score || 0), 0) || 0

  return (
    <div className={`bg-dark-surface rounded-xl border overflow-hidden ${isCompleted ? 'border-green-500/20' : isOverdue ? 'border-red-500/30' : 'border-dark-border/50'}`}>
      <div className="p-4 cursor-pointer hover:bg-dark-bg/30 transition-colors" onClick={() => onToggle(hw.id)}>
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-white font-semibold">{hw.title}</h3>
              {isOverdue && hw.deadline && (
                <span className="px-2 py-0.5 bg-red-500/20 text-red-400 text-xs rounded font-medium">
                  Просрочено {new Date(hw.deadline).toLocaleDateString('ru-RU')} {new Date(hw.deadline).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} МСК
                </span>
              )}
              {hw.deadline && !isOverdue && !isCompleted && (
                <span className="text-xs text-gray-500">до {new Date(hw.deadline).toLocaleDateString('ru-RU')} МСК</span>
              )}
            </div>
            {isCompleted ? (
              <p className="text-green-400 text-sm mt-1">
                {correctCount}/{taskCount} правильных · {totalScore}/{maxScore || '—'} баллов
              </p>
            ) : (
              <>
                {hw.description && <p className="text-gray-400 text-sm mt-1">{hw.description}</p>}
                <div className="text-sm text-gray-400 mt-1">
                  {submittedCount}/{taskCount} задач · {totalScore}/{maxScore || '—'} баллов
                </div>
              </>
            )}
          </div>
          {isExpanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
        </div>
        {!isCompleted && taskCount > 0 && (
          <div className="mt-3 h-2 bg-dark-bg rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-primary-500 to-green-500 transition-all" style={{ width: `${(submittedCount / taskCount * 100)}%` }} />
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="border-t border-dark-border/50 p-4 space-y-3">
          {tasksLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 border-3 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            </div>
          ) : tasks && tasks.length > 0 ? (
            tasks.map(task => {
              const sub = hw.submissions?.find(s => s.task_id === task.id)
              return isCompleted ? (
                <div key={task.id} className={`p-4 rounded-lg border ${sub?.is_correct ? 'border-green-500/30 bg-green-500/5' : (sub?.score || 0) > 0 ? 'border-amber-500/30 bg-amber-500/5' : 'border-red-500/30 bg-red-500/5'}`}>
                  {/* Заголовок */}
                  <div className="flex items-center gap-2 mb-3">
                    <span className="px-2 py-1 bg-gray-500/20 text-gray-400 text-xs rounded font-mono">#{task.id}</span>
                    <span className="px-2 py-1 bg-primary-500/20 text-primary-400 text-xs rounded">Задание {task.number >= 19 && task.number <= 21 ? '19-21' : task.number}</span>
                    {task.topic && <span className="px-2 py-1 bg-dark-bg text-gray-400 text-xs rounded">{task.topic}</span>}
                    <span className="text-sm text-white flex-1">{task.title}</span>
                    <span className={`text-sm font-medium ${sub?.is_correct ? 'text-green-400' : (sub?.score || 0) > 0 ? 'text-amber-400' : 'text-red-400'}`}>
                      {sub?.score ?? 0} б.
                    </span>
                  </div>

                  {/* Условие задания */}
                  <div className="mb-3">
                    <MarkdownRenderer content={task.description} />
                  </div>

                  {/* Изображения задания */}
                  {task.images?.length > 0 && (
                    <div className="mb-3 flex gap-2 flex-wrap">
                      {task.images.map((img, i) => (
                        <img key={i} src={img} alt="" className="max-h-32 rounded-lg border border-dark-border/50" />
                      ))}
                    </div>
                  )}

                  {/* Файлы задания */}
                  {task.attachments?.length > 0 && (
                    <div className="mb-3 space-y-1">
                      {task.attachments.map((att, i) => (
                        <a key={i} href={att.path} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                          <FileText className="w-4 h-4" />{att.filename}
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Ответ ученика */}
                  {sub?.answers?.length > 0 && (
                    <div className="mb-2 p-2 bg-dark-bg rounded-lg">
                      <span className="text-xs text-gray-500">Ваш ответ: </span>
                      <span className={`text-sm font-medium ${sub.is_correct ? 'text-green-400' : 'text-red-400'}`}>{sub.answers.join(', ')}</span>
                    </div>
                  )}

                  {/* Правильный ответ (если неправильно) */}
                  {!sub?.is_correct && task.correct_answers?.length > 0 && (
                    <div className="mb-2 p-2 bg-green-500/10 border border-green-500/30 rounded-lg">
                      <span className="text-xs text-gray-500">Правильный ответ: </span>
                      <span className="text-sm text-green-400 font-medium">{task.correct_answers.join(', ')}</span>
                    </div>
                  )}

                  {/* Код ученика */}
                  {sub?.code && (
                    <div className="mb-2">
                      <p className="text-xs text-gray-500 mb-1">Код:</p>
                      <div className="rounded-lg overflow-hidden border border-dark-border">
                        <SyntaxHighlighter language="python" style={oneDark} customStyle={{margin: 0, fontSize: '12px', maxHeight: '300px'}}>
                          {sub.code}
                        </SyntaxHighlighter>
                      </div>
                    </div>
                  )}

                  {/* Файл ученика */}
                  {sub?.file_url && (
                    <div className="mb-2">
                      <a href={sub.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                        <FileText className="w-4 h-4" />{sub.file_name || 'Файл'}
                      </a>
                    </div>
                  )}

                  {/* Комментарий ученика */}
                  {sub?.student_comment && (
                    <div className="mt-2 p-2 bg-dark-surface rounded text-xs">
                      <span className="text-gray-500">Комментарий:</span>{' '}
                      <span className="text-gray-300">{sub.student_comment}</span>
                    </div>
                  )}
                </div>
              ) : (
                <TaskItem key={task.id} task={task} submission={sub}
                  onSubmit={(taskId, data) => onTaskSubmit(hw.assignment_id, taskId, data)}
                  showLint={showLint} isOverdue={false} />
              )
            })
          ) : (
            <p className="text-gray-500 text-sm text-center py-4">В этом задании нет задач</p>
          )}
          {hw.comments?.length > 0 && (
            <div className="mt-4 p-4 bg-dark-bg rounded-lg border border-dark-border/50">
              <h4 className="text-sm font-medium text-gray-400 mb-3 flex items-center gap-2"><MessageSquare className="w-4 h-4" />Комментарии</h4>
              {hw.comments.map((c, i) => (
                <div key={i} className="flex items-start gap-2 mb-1">
                  <span className="text-xs text-gray-500">Задача #{c.task_id}</span>
                  <span className="text-sm text-primary-400">{c.author}:</span>
                  <span className="text-sm text-gray-300">{c.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function StudentHomeworkPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const showLint = user?.pep8_check_enabled ?? false
  const [expandedIds, setExpandedIds] = useState({})
  const [displayLimit, setDisplayLimit] = useState(20)
  const observerTarget = useRef(null)

  // Только список домашних заданий - никаких дополнительных запросов при загрузке страницы
  const { data: homeworks, isLoading: homeworksLoading } = useQuery({
    queryKey: ['myActiveHomeworks'],
    queryFn: () => homeworkApi.getMyActive().then(res => res.data),
  })

  const activeHomeworks = homeworks?.filter(h => h.status !== 'completed') || []
  const completedHomeworks = homeworks?.filter(h => h.status === 'completed') || []

  const paginatedActive = activeHomeworks.slice(0, displayLimit)
  const paginatedCompleted = completedHomeworks.slice(0, displayLimit)

  const totalActive = activeHomeworks.length
  const totalCompleted = completedHomeworks.length
  const hasMoreActive = displayLimit < totalActive
  const hasMoreCompleted = displayLimit < totalCompleted
  const hasMore = hasMoreActive || hasMoreCompleted

  const toggleExpanded = useCallback((id) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const handleTaskSubmit = useCallback(async (assignmentId, taskId, data) => {
    await homeworkApi.submitTask(assignmentId, {
      task_id: taskId,
      answers: data.answers || null,
      code: data.code || null,
      student_comment: data.student_comment || null,
      file_url: data.file_url || null,
      file_name: data.file_name || null,
    })
    queryClient.invalidateQueries({ queryKey: ['myActiveHomeworks'] })
    queryClient.invalidateQueries({ queryKey: ['homework-full-tasks-v2', assignmentId] })
  }, [queryClient])

  useEffect(() => {
    setDisplayLimit(20)
  }, [])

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

  if (homeworksLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Мои домашние задания</h1>
      {activeHomeworks.length === 0 && completedHomeworks.length === 0 && (
        <div className="text-center py-12"><BookOpen className="w-16 h-16 text-gray-500 mx-auto mb-4" /><p className="text-gray-400">Нет назначенных домашних заданий</p></div>
      )}
      {activeHomeworks.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2"><Clock className="w-5 h-5 text-yellow-400" />Активные</h2>
          {paginatedActive.map(hw => (
            <HomeworkCard
              key={hw.id}
              hw={hw}
              isCompleted={false}
              isExpanded={expandedIds[hw.id]}
              onToggle={toggleExpanded}
              onTaskSubmit={handleTaskSubmit}
              showLint={showLint}
              user={user}
            />
          ))}
        </div>
      )}
      {completedHomeworks.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2"><CheckCircle className="w-5 h-5 text-green-400" />Выполненные</h2>
          {paginatedCompleted.map(hw => (
            <HomeworkCard
              key={hw.id}
              hw={hw}
              isCompleted={true}
              isExpanded={expandedIds[hw.id]}
              onToggle={toggleExpanded}
              onTaskSubmit={handleTaskSubmit}
              showLint={showLint}
              user={user}
            />
          ))}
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
        ) : (activeHomeworks.length + completedHomeworks.length) > 0 ? (
          <span className="text-gray-500 text-sm">Все домашние задания загружены</span>
        ) : null}
      </div>
    </div>
  )
}