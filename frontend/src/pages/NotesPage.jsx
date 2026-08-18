import { useState, useEffect, useCallback, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { notesApi } from '../api/api'
import { StickyNote, ChevronDown, ChevronRight, Save, FileText } from 'lucide-react'
import MarkdownRenderer from '../components/MarkdownRenderer'
import toast from 'react-hot-toast'

const PLACEHOLDER_TEXT = "Заметки по заданию...\n\n```python\nprint(\"hello\")\n```\n\n$x^2$"

function NoteBlock({ number, content, isCollapsed, onToggle, onChange }) {
  const [isEditing, setIsEditing] = useState(false)
  const lastTapRef = useRef(0)

  const handleTap = (e) => {
    e.stopPropagation()
    const now = Date.now()
    if (now - lastTapRef.current < 300) {
      setIsEditing(true)
      lastTapRef.current = 0
    } else {
      lastTapRef.current = now
    }
  }

  return (
    <div className="card">
      <div className="flex items-center gap-3 cursor-pointer" onClick={onToggle}>
        <span className="w-8 h-8 bg-primary-500/20 text-primary-400 rounded-lg flex items-center justify-center text-sm font-bold text-center leading-tight flex-shrink-0">{number}</span>
        <span className="text-sm font-medium text-white flex-1">Задание {number === '19-21' ? '19-21' : number}</span>
        {content && <span className="text-xs text-green-400">Есть шаблон</span>}
        {isCollapsed ? <ChevronRight className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
      </div>
      {!isCollapsed && (
        <div className="mt-3 pt-3 border-t border-dark-border/50">
          {isEditing ? (
            <div>
              <textarea value={content || ''} onChange={(e) => onChange(e.target.value)} rows={6}
                placeholder={PLACEHOLDER_TEXT}
                className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
              <button onClick={() => setIsEditing(false)} className="mt-2 px-3 py-1 bg-primary-500/20 text-primary-400 rounded text-xs hover:bg-primary-500/30">
                Готово
              </button>
            </div>
          ) : (
            <div onClick={handleTap} className="cursor-pointer min-h-[40px] p-2 rounded-lg hover:bg-dark-bg/50 transition-colors select-none">
              {content ? (
                <MarkdownRenderer content={content} />
              ) : (
                <p className="text-gray-500 text-sm italic">Двойное нажатие для редактирования</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function NotesPage({ studentId = null }) {
  const queryClient = useQueryClient()
  const [notes, setNotes] = useState({})
  const [collapsed, setCollapsed] = useState({})
  const [generalNote, setGeneralNote] = useState('')
  const [generalCollapsed, setGeneralCollapsed] = useState(true)
  const [generalEditing, setGeneralEditing] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const lastGeneralTapRef = useRef(0)

  const handleGeneralTap = () => {
    const now = Date.now()
    if (now - lastGeneralTapRef.current < 300) {
      setGeneralEditing(true)
      lastGeneralTapRef.current = 0
    } else {
      lastGeneralTapRef.current = now
    }
  }

  const queryKey = studentId ? ['studentNotes', studentId] : ['myNotes']

  const { data: savedNotes, isLoading } = useQuery({
    queryKey,
    queryFn: () => {
      if (studentId) return notesApi.getStudentNotes(studentId).then(res => res.data)
      return notesApi.getMyNotes().then(res => res.data)
    },
  })

  useEffect(() => {
    if (savedNotes) {
      const notesMap = {}
      const collapsedMap = {}
      const taskNums = [...Array.from({ length: 18 }, (_, i) => i + 1), ...Array.from({ length: 6 }, (_, i) => i + 22)]                                                                                                
      for (const num of taskNums) {                                                                                                                                                                                    
        const saved = savedNotes.notes?.find(n => n.task_number === num)                                                                                                                                               
        notesMap[num] = saved?.content || ''                                                                                                                                                                           
        collapsedMap[num] = saved?.is_collapsed ?? true                                                                                                                                                                
      }                                                                                                                                                                                                                
      // For combined 19-21, use task 19's data                                                                                                                                                                        
      notesMap['19-21'] = notesMap[19] || ''                                                                                                                                                                           
      collapsedMap['19-21'] = collapsedMap[19] ?? true
      setNotes(notesMap)
      setCollapsed(collapsedMap)
      setGeneralNote(savedNotes.general?.content || '')
    }
  }, [savedNotes])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const notesList = Object.entries(notes).map(([num, content]) => {                                                                                                                                                
        const taskNumber = num === '19-21' ? 19 : parseInt(num)                                                                                                                                                        
        return {                                                                                                                                                                                                       
          task_number: taskNumber,                                                                                                                                                                                     
          content: content || null,                                                                                                                                                                                    
          is_collapsed: collapsed[taskNumber] ?? true,                                                                                                                                                                 
        }                                                                                                                                                                                                              
      })                                                                                                                                                                                                               
      // Deduplicate by task_number                                                                                                                                                                                    
      const uniqueNotes = Object.values(notesList.reduce((acc, n) => {                                                                                                                                                 
        if (!acc[n.task_number] || acc[n.task_number].content === '') {                                                                                                                                                
          acc[n.task_number] = n                                                                                                                                                                                       
        }                                                                                                                                                                                                              
        return acc                                                                                                                                                                                                     
      }, {}))
      const data = { notes: notesList, general: { content: generalNote || null } }
      if (studentId) await notesApi.saveStudentNotes(studentId, data)
      else await notesApi.saveMyNotes(data)
    },
    onSuccess: () => { queryClient.invalidateQueries(queryKey); setHasChanges(false); toast.success('Шаблоны сохранены!') },
    onError: () => toast.error('Ошибка сохранения'),
  })

  const handleNoteChange = useCallback((number, content) => {
    setNotes(prev => ({ ...prev, [number]: content }))
    setHasChanges(true)
  }, [])

  const handleToggle = useCallback((number) => {
    setCollapsed(prev => ({ ...prev, [number]: !prev[number] }))
  }, [])

  if (isLoading) return <div className="flex items-center justify-center py-20"><div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" /></div>

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Шаблоны</h1>
          <p className="text-gray-400 text-sm">{studentId ? 'Редактирование шаблонов ученика' : 'Ваши шаблоны заметок по каждому заданию'}</p>
        </div>
        <button onClick={() => saveMutation.mutate()} disabled={!hasChanges || saveMutation.isPending}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${hasChanges ? 'bg-primary-500 hover:bg-primary-600 text-white' : 'bg-dark-bg text-gray-500 cursor-not-allowed'}`}>
          <Save className="w-4 h-4" />
          {saveMutation.isPending ? 'Сохранение...' : 'Сохранить'}
        </button>
      </div>

      <div className="space-y-2">
        {(() => {                                                                                                                                                                                                      
          const taskNums = [...Array.from({ length: 18 }, (_, i) => i + 1), '19-21', ...Array.from({ length: 6 }, (_, i) => i + 22)]                                                                                   
          return taskNums.map(num => {                                                                                                                                                                                 
            const isCombined = num === '19-21'                                                                                                                                                                         
            const templateKey = isCombined ? 19 : num                                                                                                                                                                  
            return (                                                                                                                                                                                                   
              <NoteBlock key={num} number={isCombined ? '19-21' : num} content={notes[templateKey]} isCollapsed={collapsed[templateKey] ?? true}                                                                       
                onToggle={() => handleToggle(templateKey)} onChange={(content) => handleNoteChange(templateKey, content)} />                                                                                           
            )                                                                                                                                                                                                          
          })                                                                                                                                                                                                           
        })()}
      </div>

      <div className="card">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => setGeneralCollapsed(!generalCollapsed)}>
          <div className="w-8 h-8 bg-yellow-500/20 text-yellow-400 rounded-lg flex items-center justify-center"><FileText className="w-4 h-4" /></div>
          <span className="text-sm font-medium text-white flex-1">Общие заметки</span>
          {generalNote && <span className="text-xs text-green-400">Есть заметка</span>}
          {generalCollapsed ? <ChevronRight className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
        </div>
        {!generalCollapsed && (
          <div className="mt-3 pt-3 border-t border-dark-border/50">
            {generalEditing ? (
              <div>
                <textarea value={generalNote} onChange={(e) => { setGeneralNote(e.target.value); setHasChanges(true) }} rows={6}
                  placeholder="Общие заметки..." className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />
                <button onClick={() => setGeneralEditing(false)} className="mt-2 px-3 py-1 bg-primary-500/20 text-primary-400 rounded text-xs">Готово</button>
              </div>
            ) : (
              <div onClick={handleGeneralTap} className="cursor-pointer min-h-[40px] p-2 rounded-lg hover:bg-dark-bg/50 transition-colors select-none">
                {generalNote ? <MarkdownRenderer content={generalNote} /> : <p className="text-gray-500 text-sm italic">Двойное нажатие для редактирования</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
