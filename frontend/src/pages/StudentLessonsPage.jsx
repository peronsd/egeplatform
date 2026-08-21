import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { lessonsApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import {
  Calendar, Clock, CheckCircle, ChevronDown, ChevronUp, Users,
  StickyNote, Paperclip, FileText, Send, Trash2, BookOpen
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

export default function StudentLessonsPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const [expandedId, setExpandedId] = useState(null)
  const [noteText, setNoteText] = useState({})
  const [filter, setFilter] = useState('all')
  const [confirmDeleteNote, setConfirmDeleteNote] = useState(null)
  const [displayLimit, setDisplayLimit] = useState(20)
  const observerTarget = useRef(null)

  const { data: lessons, isLoading } = useQuery({
    queryKey: ['myLessons'],
    queryFn: () => lessonsApi.getMy().then(res => res.data),
  })

  const filteredLessons = lessons?.filter(l => {
    if (filter === 'all') return true
    return l.status === filter
  }) || []

  const paginatedLessons = filteredLessons.slice(0, displayLimit)

  const totalLessons = filteredLessons.length
  const hasMore = displayLimit < totalLessons

  const hasTeacherComments = (lesson) => {
    return lesson.notes?.some(n => n.author_role === 'teacher') || false
  }

  const hasOtherStudentComments = (lesson) => {
    return lesson.notes?.some(n => n.author_role === 'student' && n.author_id !== user?.id) || false
  }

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
  }, [hasMore, displayLimit, filter])

  const addNoteMutation = useMutation({
    mutationFn: ({ lessonId, text }) => lessonsApi.addMyNote(lessonId, { text }),
    onSuccess: () => {
      queryClient.invalidateQueries(['myLessons'])
      toast.success('Заметка добавлена')
    },
  })

  const deleteNoteMutation = useMutation({
    mutationFn: ({ lessonId, noteId }) => lessonsApi.deleteMyNote(lessonId, noteId),
    onSuccess: () => {
      queryClient.invalidateQueries(['myLessons'])
      toast.success('Заметка удалена')
    },
  })

  const upcomingCount = lessons?.filter(l => l.status === 'upcoming').length || 0
  const pastCount = lessons?.filter(l => l.status === 'past').length || 0

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Мои занятия</h1>
        <p className="text-gray-400 text-sm">Занятия, назначенные вам преподавателем</p>
      </div>

      {/* Фильтр */}
      <div className="flex gap-1 bg-dark-bg rounded-lg p-1 w-fit">
        {[
          { key: 'all', label: `Все (${lessons?.length || 0})` },
          { key: 'upcoming', label: `Предстоящие (${upcomingCount})`, icon: Clock },
          { key: 'past', label: `Прошедшие (${pastCount})`, icon: CheckCircle },
        ].map(item => (
          <button
            key={item.key}
            onClick={() => setFilter(item.key)}
            className={`flex items-center gap-1 px-3 py-1 rounded text-xs transition-colors ${
              filter === item.key
                ? 'bg-primary-500/20 text-primary-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {item.icon && <item.icon className="w-3 h-3" />}
            {item.label}
          </button>
        ))}
      </div>

      {/* Список занятий */}
      {filteredLessons.length === 0 ? (
        <div className="card text-center py-12">
          <Calendar className="w-16 h-16 text-gray-500 mx-auto mb-4" />
          <p className="text-gray-400">
            {filter === 'all' ? 'Нет назначенных занятий' : `Нет ${filter === 'upcoming' ? 'предстоящих' : 'прошедших'} занятий`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {paginatedLessons.map(lesson => {
            const isExpanded = expandedId === lesson.id
            const dayInfo = getDayOfWeek(lesson.scheduled_at)
            return (
              <div
                key={lesson.id}
                className={`bg-dark-surface rounded-2xl border transition-all ${
                  lesson.status === 'past' ? 'border-gray-500/20' : 'border-dark-border/60 hover:border-primary-500/30 shadow-sm'
                }`}
              >
                {/* Заголовок */}
                <div
                  className="p-4 sm:p-5 cursor-pointer hover:bg-dark-bg/20 transition-colors"
                  onClick={() => setExpandedId(isExpanded ? null : lesson.id)}
                >
                  <div className="flex items-start gap-4">
                    {/* Дата-бейдж */}
                    <div className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center flex-shrink-0 shadow-inner ${
                      lesson.status === 'past'
                        ? 'bg-gray-500/10 border border-gray-500/20 text-gray-400'
                        : 'bg-gradient-to-br from-primary-500/20 to-primary-700/20 border border-primary-500/30 text-primary-400'
                    }`}>
                      <span className="text-[10px] uppercase font-semibold text-gray-400 leading-none">{dayInfo.short}</span>
                      <span className="text-xl font-bold leading-tight my-0.5">
                        {new Date(lesson.scheduled_at).getDate()}
                      </span>
                      <span className="text-[10px] uppercase text-gray-400 leading-none">{new Date(lesson.scheduled_at).toLocaleDateString('ru-RU', { month: 'short' })}</span>
                    </div>

                    {/* Инфо */}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <h3 className="text-white font-semibold text-base sm:text-lg break-words">{lesson.title}</h3>
                        <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                          lesson.status === 'past'
                            ? 'bg-gray-500/10 text-gray-400 border border-gray-500/20'
                            : 'bg-green-500/10 text-green-400 border border-green-500/20'
                        }`}>
                          {lesson.status === 'past' ? 'Прошедшее' : 'Предстоящее'}
                        </span>
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-300 mt-2">
                        <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                          <Clock className="w-3.5 h-3.5 text-primary-400" />
                          {new Date(lesson.scheduled_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} МСК ({dayInfo.full})
                        </span>
                        <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40 truncate max-w-xs">
                          <Users className="w-3.5 h-3.5 text-primary-400" />
                          Преподаватель: {lesson.teacher_name}
                        </span>
                        <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                          <StickyNote className="w-3.5 h-3.5 text-primary-400" />
                          {lesson.notes?.length || 0} заметок
                          {hasTeacherComments(lesson) && <span className="w-2 h-2 bg-primary-400 rounded-full ml-0.5" title="Есть комментарий от преподавателя" />}
                          {hasOtherStudentComments(lesson) && <span className="w-2 h-2 bg-green-400 rounded-full ml-0.5" title="Есть комментарий от ученика" />}
                        </span>
                        {lesson.attachments?.length > 0 && (
                          <span className="flex items-center gap-1.5 bg-dark-bg px-2.5 py-1 rounded-lg border border-dark-border/40">
                            <Paperclip className="w-3.5 h-3.5 text-primary-400" />
                            {lesson.attachments.length} файлов
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center self-center pl-2">
                      <div className={`w-8 h-8 rounded-full bg-dark-bg border border-dark-border flex items-center justify-center text-gray-400 transition-transform ${isExpanded ? 'rotate-180 bg-primary-500/20 text-primary-400 border-primary-500/30' : ''}`}>
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Развёрнутые детали */}
                {isExpanded && (
                  <div className="border-t border-dark-border/60 p-4 sm:p-5 space-y-4 bg-dark-bg/20">
                    {/* Дата и время */}
                    <div className="p-3 bg-dark-bg rounded-lg">
                      <p className="text-gray-500 text-xs">Дата и время</p>
                      <p className="font-medium text-sm">
                        {new Date(lesson.scheduled_at).toLocaleDateString('ru-RU')}{' '}
                        {new Date(lesson.scheduled_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} МСК
                      </p>
                      <p className="text-xs text-primary-400 mt-0.5">{getDayOfWeek(lesson.scheduled_at).full}</p>
                    </div>
                    {/* Описание */}
                    {lesson.description && (
                      <div className="p-3 bg-dark-bg rounded-lg border border-dark-border/50">
                        <h4 className="text-xs text-gray-500 mb-2 flex items-center gap-1">
                          <BookOpen className="w-3 h-3" /> Описание
                        </h4>
                        <MarkdownRenderer content={lesson.description} />
                      </div>
                    )}

                    {/* Файлы от преподавателя */}
                    {lesson.attachments?.length > 0 && (
                      <div>
                        <h4 className="text-xs text-gray-500 mb-2 flex items-center gap-1">
                          <Paperclip className="w-3 h-3" /> Файлы преподавателя
                        </h4>
                        <div className="space-y-1">
                          {lesson.attachments.map(att => (
                            <a
                              key={att.id}
                              href={att.file_path}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 p-2 bg-dark-bg rounded hover:bg-dark-surface transition-colors"
                            >
                              <FileText className="w-4 h-4 text-primary-400" />
                              <span className="text-sm text-primary-400 hover:text-primary-300">{att.filename}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Список заметок */}
                    <div>
                      <h4 className="text-xs text-gray-500 mb-2 flex items-center gap-1">
                        <StickyNote className="w-3 h-3" /> Заметки
                      </h4>
                      {lesson.notes?.length === 0 ? (
                        <p className="text-gray-500 text-xs">Пока нет заметок</p>
                      ) : (
                        <div className="space-y-2">
                          {lesson.notes?.map(note => {
                            const isMy = note.author_id === user?.id
                            return (
                              <div
                                key={note.id}
                                className={`p-3 rounded-lg border ${
                                  note.author_role === 'teacher'
                                    ? 'bg-primary-500/5 border-primary-500/20'
                                    : 'bg-dark-bg border-dark-border/50'
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-xs px-1.5 py-0.5 rounded ${
                                      note.author_role === 'teacher'
                                        ? 'bg-primary-500/20 text-primary-400'
                                        : 'bg-green-500/20 text-green-400'
                                    }`}>
                                      {note.author_role === 'teacher' ? 'Преподаватель' : 'Ученик'}
                                    </span>
                                    <span className="text-xs text-gray-500">{note.author_name}</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-gray-600">
                                      {new Date(note.created_at).toLocaleString('ru-RU')} МСК
                                    </span>
                                    {isMy && (
                                      <button
                                        onClick={() => setConfirmDeleteNote({ lessonId: lesson.id, noteId: note.id })}
                                        className="text-gray-400 hover:text-red-400"
                                        title="Удалить"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <MarkdownRenderer content={note.text} />
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>

                    {/* Добавление заметки */}
                    <div>
                      <h4 className="text-xs text-gray-500 mb-2">Ваша заметка</h4>
                      <div className="flex gap-2">
                        <textarea
                          value={noteText[lesson.id] || ''}
                          onChange={(e) => setNoteText(prev => ({ ...prev, [lesson.id]: e.target.value }))}
                          rows={2}
                          placeholder="Добавить заметку к занятию..."
                          className="flex-1 bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none"
                        />
                        <button
                          onClick={() => {
                            const text = noteText[lesson.id]
                            if (!text?.trim()) return
                            addNoteMutation.mutate({ lessonId: lesson.id, text: text.trim() })
                            setNoteText(prev => ({ ...prev, [lesson.id]: '' }))
                          }}
                          disabled={!noteText[lesson.id]?.trim() || addNoteMutation.isPending}
                          className="self-end px-3 py-2 bg-primary-500/20 text-primary-400 rounded-lg text-sm hover:bg-primary-500/30 disabled:opacity-50"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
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
