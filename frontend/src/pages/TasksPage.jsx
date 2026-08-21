import { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FileText, Search, X, CheckCircle, Code, ExternalLink, Send, Clock } from 'lucide-react'
import { tasksApi, submissionsApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import MarkdownRenderer from '../components/MarkdownRenderer'
import CodeEditor from '../components/CodeEditor'
import AnswerTable from '../components/AnswerTable'
import toast from 'react-hot-toast'

function TaskModal({ task, lastSubmission, onClose }) {
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const showLint = user?.pep8_check_enabled ?? false
  const [answer, setAnswer] = useState(lastSubmission?.answers?.[0] || '')
  const [tableAnswers, setTableAnswers] = useState(() => {
    if (task?.answer_table_rows > 0 && lastSubmission?.answers) {
      const flat = lastSubmission.answers
      const rows = task.answer_table_rows
      return Array.from({ length: rows }, (_, r) => [flat[r * 2] || '', flat[r * 2 + 1] || ''])
    }
    return []
  })
  const [code, setCode] = useState(lastSubmission?.code || '')
  const [resultSubmission, setResultSubmission] = useState(lastSubmission)

  const submitMutation = useMutation({
    mutationFn: (data) => submissionsApi.createSubmission(data),
    onSuccess: (res) => {
      const result = res.data
      setResultSubmission(result)
      setAnswer(result.answers?.[0] || answer)
      setCode(result.code || code)
      queryClient.invalidateQueries(['mySubmissions'])
      if (result.is_correct) {
        toast.success('Правильно!')
      } else {
        toast.error('Неправильно. Попробуйте ещё раз.')
      }
    },
    onError: () => toast.error('Ошибка при отправке'),
  })

  const handleSubmit = () => {
    if (task.answer_table_rows > 0) {
      const flat = tableAnswers.flat()
      if (!flat.some(v => v.trim())) {
        toast.error('Заполните таблицу ответов')
        return
      }
      submitMutation.mutate({
        task_id: task.id,
        answers: flat,
        code: code || null,
      })
    } else if (!answer.trim() && !code.trim()) {
      toast.error('Введите ответ или код')
      return
    } else {
      submitMutation.mutate({
        task_id: task.id,
        answers: answer ? [answer] : null,
        code: code || null,
      })
    }
  }

  if (!task) return null

  return (
    <div className="fixed inset-0 !mt-0 bg-black/70 flex items-center justify-center z-[100] p-2 sm:p-4" onClick={onClose}>
      <div className="bg-dark-surface rounded-2xl max-w-5xl w-full h-[95vh] sm:h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-3 sm:p-4 border-b border-dark-border/50 flex-shrink-0">
          <div className="flex items-center gap-3">
            <span className="px-2 py-1 bg-gray-500/20 text-gray-400 rounded font-mono text-xs">
              #{task.id}
            </span>
            <span className="px-2 py-1 bg-primary-500/20 text-primary-400 rounded font-medium text-sm">
              Задание {task.number >= 19 && task.number <= 21 ? '19-21' : task.number}
            </span>
            <span className={`px-2 py-1 rounded text-xs ${
              task.difficulty === 'easy' ? 'bg-green-500/20 text-green-400' :
              task.difficulty === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
              'bg-red-500/20 text-red-400'
            }`}>
              {task.difficulty === 'easy' ? 'Лёгкое' : task.difficulty === 'medium' ? 'Среднее' : 'Сложное'}
            </span>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Two-column layout */}
        <div className="flex flex-col md:flex-row flex-1 min-h-0">
          {/* Left: Task content */}
          <div className="flex-1 p-3 sm:p-5 overflow-y-auto border-b md:border-b-0 md:border-r border-dark-border/50 max-h-[40vh] md:max-h-none">
            <h2 className="text-lg font-bold text-white mb-2">{task.title}</h2>
            <p className="text-sm text-gray-400 mb-4">{task.topic}</p>

            <div className="bg-dark-bg rounded-xl p-4 mb-4">
              <MarkdownRenderer content={task.description} />
            </div>

            {/* Images */}
            {task.images && task.images.length > 0 && (
              <div className="mb-4">
                <h4 className="text-sm font-medium text-gray-400 mb-2">Изображения</h4>
                <div className="flex gap-2 flex-wrap">
                  {task.images.map((img, i) => (
                    <img key={i} src={img} alt="" className="max-h-40 rounded-lg" />
                  ))}
                </div>
              </div>
            )}

            {/* Files */}
            {task.attachments && task.attachments.length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-gray-400 mb-2">Файлы</h4>
                <div className="space-y-2">
                  {task.attachments.map((att, i) => (
                    <a key={i} href={att.path} target="_blank" rel="noreferrer"
                      className="flex items-center gap-2 text-primary-400 hover:text-primary-300 text-sm">
                      <ExternalLink className="w-4 h-4" />
                      {att.filename}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Sub-questions (19-21) */}
            {task.sub_questions?.length > 0 && (
              <div className="mt-4 space-y-4">
                <h4 className="text-sm font-medium text-gray-400">Подпункты:</h4>
                {task.sub_questions.map((sub, i) => (
                  <div key={i} className="bg-dark-bg rounded-xl p-4 border border-dark-border/50">
                    <p className="text-xs text-gray-500 mb-1">Пункт {i+1}{sub.number ? ` (№${sub.number})` : ''}</p>
                    <MarkdownRenderer content={sub.description || ''} />
                    {sub.images?.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        {sub.images.map((img, j) => (
                          <img key={j} src={img.path || img} alt="" className="rounded-lg max-h-48 object-cover" />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Input */}
          <div className="w-full md:w-96 flex flex-col flex-shrink-0">
            <div className="p-3 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3">
            {/* Submission status */}
            {resultSubmission && (
              <div className={`flex items-center gap-2 p-3 rounded-lg border ${
                resultSubmission.is_correct
                  ? 'bg-green-500/10 border-green-500/30'
                  : resultSubmission.status === 'partial'
                    ? 'bg-amber-500/10 border-amber-500/30'
                    : 'bg-yellow-500/10 border-yellow-500/30'
              }`}>
                {resultSubmission.is_correct ? (
                  <>
                    <CheckCircle className="w-5 h-5 text-green-500" />
                    <span className="text-green-400 font-medium">
                      Правильно! {resultSubmission.score} б.
                    </span>
                  </>
                ) : resultSubmission.status === 'partial' ? (
                  <>
                    <Clock className="w-5 h-5 text-amber-500" />
                    <span className="text-amber-400 font-medium">
                      Частично: {resultSubmission.score} из {task.max_score} б.
                    </span>
                  </>
                ) : (
                  <>
                    <Clock className="w-5 h-5 text-yellow-500" />
                    <span className="text-yellow-400">
                      Последняя попытка: {resultSubmission.score} б.
                    </span>
                  </>
                )}
                {resultSubmission.submitted_at && (
                  <span className="text-xs text-gray-500 ml-auto">
                    {new Date(resultSubmission.submitted_at).toLocaleString('ru-RU')} МСК
                  </span>
                )}
              </div>
            )}

            {/* Answer */}
            {task.answer_table_rows > 0 ? (
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2">Ответы</label>
                <AnswerTable
                  rows={task.answer_table_rows}
                  values={tableAnswers}
                  onChange={setTableAnswers}
                  readOnly={false}
                />
              </div>
            ) : (
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2">Ответ</label>
                <input
                  type="text"
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Введите ответ..."
                  className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500"
                />
              </div>
            )}

            {/* Code (only for code tasks) */}
            {task.is_code_task && (
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2">Код (Python)</label>
                <CodeEditor
                  value={code}
                  onChange={(val) => setCode(val)}
                  placeholder="# Ваш код..."
                  rows={8}
                  showLint={showLint}
                />
              </div>
            )}
          </div>

            {/* Submit - всегда видна */}
            <div className="p-3 sm:p-4 border-t border-dark-border/50 flex-shrink-0">
              <button
                onClick={handleSubmit}
                disabled={submitMutation.isPending}
                className="w-full px-4 py-3 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                {submitMutation.isPending ? 'Проверка...' : 'Проверить'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function TasksPage() {
  const [selectedNumber, setSelectedNumber] = useState(null)
  const [selectedTopic, setSelectedTopic] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTask, setSelectedTask] = useState(null)
  const observerTarget = useRef(null)

  const { data: countData } = useQuery({
    queryKey: ['tasksCount', selectedNumber, selectedTopic],
    queryFn: async () => {
      const params = {}
      if (selectedNumber) params.number = selectedNumber
      if (selectedTopic) params.topic = selectedTopic
      const response = await tasksApi.getTasksCount(params)
      return response.data.total
    },
  })

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
  } = useInfiniteQuery({
    queryKey: ['tasks', selectedNumber, selectedTopic],
    queryFn: async ({ pageParam = 0 }) => {
      const params = { skip: pageParam * 20, limit: 20 }
      if (selectedNumber) params.number = selectedNumber
      if (selectedTopic) params.topic = selectedTopic
      const response = await tasksApi.getTasks(params)
      return response.data
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage || lastPage.length < 20) return undefined
      return allPages.length
    },
  })

  const allTasks = useMemo(() => {
    if (!data?.pages) return []
    const seen = new Set()
    const result = []
    for (const page of data.pages) {
      for (const task of page) {
        if (!seen.has(task.id)) {
          seen.add(task.id)
          result.push(task)
        }
      }
    }
    return result
  }, [data])

  const { data: topics } = useQuery({
    queryKey: ['topics'],
    queryFn: async () => {
      const response = await tasksApi.getTopics()
      return response.data
    },
  })

  const { data: mySubmissions } = useQuery({
    queryKey: ['mySubmissions'],
    queryFn: async () => {
      try {
        const response = await submissionsApi.getSubmissions({})
        return response.data
      } catch {
        return []
      }
    },
  })

  // Группируем submissions по task_id для отображения последнего результата
  const latestSubmissionsByTask = useMemo(() => {
    const map = {}
    mySubmissions?.forEach((s) => {
      if (!map[s.task_id] || new Date(s.submitted_at) > new Date(map[s.task_id].submitted_at)) {
        map[s.task_id] = s
      }
    })
    return map
  }, [mySubmissions])

  // Галочка ставится только если ПОСЛЕДНЕЕ решение правильное
  const completedTaskIds = useMemo(() => {
    return new Set(
      Object.values(latestSubmissionsByTask)
        .filter((s) => s.is_correct)
        .map((s) => s.task_id)
    )
  }, [latestSubmissionsByTask])

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return allTasks
    return allTasks.filter((task) => {
      return (
        task.id.toString().includes(q) ||
        task.title.toLowerCase().includes(q) ||
        task.description.toLowerCase().includes(q) ||
        task.topic.toLowerCase().includes(q)
      )
    })
  }, [allTasks, searchQuery])

  const totalCount = countData ?? 0

  useEffect(() => {
    const target = observerTarget.current
    if (!target) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { rootMargin: '300px' }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])



  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h1 className="text-3xl font-bold mb-2">Задания</h1>
        <p className="text-gray-400">{totalCount} заданий доступно</p>
      </div>

      {/* Filters */}
      <div className="card">
        <div className="flex flex-wrap gap-4">
          <div className="flex-1 min-w-[300px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                placeholder="Поиск по ID, названию или теме..."
                className="input pl-10"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <select
            className="input min-w-[200px]"
            value={selectedTopic}
            onChange={(e) => setSelectedTopic(e.target.value)}
          >
            <option value="">Все темы</option>
            {topics?.map((topic) => (
              <option key={topic} value={topic}>{topic}</option>
            ))}
          </select>
        </div>

        <div className="mt-4">
          <p className="text-sm text-gray-400 mb-3">Фильтр по номеру:</p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSelectedNumber(null)}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                selectedNumber === null ? 'bg-primary-600 text-white' : 'bg-dark-surface hover:bg-dark-hover'
              }`}
            >
              Все
            </button>
            {Array.from({ length: 27 }, (_, i) => i + 1).map((num) => {
              if (num >= 19 && num <= 21) {
                // 19-21 объединены в одну кнопку (показываем только для num === 19)
                if (num === 19) {
                  return (
                    <button
                      key="19-21"
                      onClick={() => setSelectedNumber(19)}
                      className={`px-3 h-10 rounded-lg font-medium transition-colors ${
                        selectedNumber === 19 || selectedNumber === 20 || selectedNumber === 21 ? 'bg-primary-600 text-white' : 'bg-dark-surface hover:bg-dark-hover'
                      }`}
                    >
                      19-21
                    </button>
                  )
                }
                return null
              }
              return (
                <button
                  key={num}
                  onClick={() => setSelectedNumber(num)}
                  className={`w-10 h-10 rounded-lg font-medium transition-colors ${
                    selectedNumber === num ? 'bg-primary-600 text-white' : 'bg-dark-surface hover:bg-dark-hover'
                  }`}
                >
                  {num}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Tasks list */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
        </div>
      ) : !filteredTasks || filteredTasks.length === 0 ? (
        <div className="card text-center py-12">
          <FileText className="w-16 h-16 mx-auto mb-4 text-gray-600" />
          <h3 className="text-xl font-semibold mb-2">Заданий не найдено</h3>
          <p className="text-gray-400">Попробуйте изменить фильтры</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
            const completed = completedTaskIds.has(task.id)
            const lastSub = latestSubmissionsByTask[task.id]
            return (
              <div
                key={task.id}
                onClick={() => setSelectedTask(task)}
                className="card hover:border-primary-500/50 transition-all cursor-pointer group"
              >
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-primary-600 rounded-lg flex items-center justify-center font-bold text-lg text-center leading-tight flex-shrink-0">
                    {task.number >= 19 && task.number <= 21 ? '19-21' : task.number}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs text-gray-500 font-mono">#{task.id}</span>
                      <h3 className="font-semibold text-white group-hover:text-primary-400 transition-colors truncate">
                        {task.title}
                      </h3>
                    </div>
                    <p className="text-sm text-gray-400 mb-2">{task.topic}</p>
                    <p className="text-sm text-gray-500 line-clamp-2">
                      {task.description.substring(0, 150)}...
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    {completed ? (
                      <CheckCircle className="w-6 h-6 text-green-500" />
                    ) : lastSub ? (
                      <span className={`text-xs font-medium ${lastSub.is_correct ? 'text-green-400' : 'text-yellow-400'}`}>
                        {lastSub.score} б.
                      </span>
                    ) : null}
                    <div className="flex items-center gap-2">
                      {task.is_code_task && (
                        <span className="px-2 py-1 bg-green-500/20 text-green-400 rounded text-xs">
                          <Code className="w-3 h-3 inline mr-1" />Код
                        </span>
                      )}
                      <span className={`px-2 py-1 rounded text-xs ${
                        task.difficulty === 'easy' ? 'bg-green-500/20 text-green-400' :
                        task.difficulty === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                        'bg-red-500/20 text-red-400'
                      }`}>
                        {task.difficulty === 'easy' ? 'Легко' : task.difficulty === 'medium' ? 'Средне' : 'Сложно'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}

          {/* Bottom sentinel and loading indicator */}
          <div ref={observerTarget} className="text-center py-6 min-h-[50px] flex items-center justify-center">
            {isFetchingNextPage ? (
              <div className="flex items-center justify-center gap-2 text-gray-400 text-sm">
                <div className="w-5 h-5 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
                <span>Загрузка следующих заданий...</span>
              </div>
            ) : hasNextPage ? (
              <button
                type="button"
                onClick={() => fetchNextPage()}
                className="text-sm text-primary-400 hover:text-primary-300 transition-colors py-2 px-4 rounded-lg bg-dark-surface hover:bg-dark-hover"
              >
                Загрузить ещё
              </button>
            ) : allTasks.length > 0 ? (
              <span className="text-gray-500 text-sm">Все задания загружены</span>
            ) : null}
          </div>
        </div>
      )}

      {/* Task modal */}
      {selectedTask && (
        <TaskModal
          task={selectedTask}
          lastSubmission={latestSubmissionsByTask[selectedTask.id] || null}
          onClose={() => setSelectedTask(null)}
        />
      )}
    </div>
  )
}

export default TasksPage
