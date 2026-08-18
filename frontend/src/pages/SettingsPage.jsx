import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { User, Code, FileText, ChevronDown, ChevronRight, Save, X, Send } from 'lucide-react'
import { api, authApiExtended, notesApi } from '../api/api'
import { useAuthStore } from '../store/useStore'
import MarkdownRenderer from '../components/MarkdownRenderer'
import toast from 'react-hot-toast'

function TemplateEditor({ onSave }) {
  const queryClient = useQueryClient()
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingNumber, setEditingNumber] = useState(null)
  const [editContent, setEditContent] = useState('')
  const [showExport, setShowExport] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [importJson, setImportJson] = useState('')

  const { data: savedTemplates } = useQuery({
    queryKey: ['templates'],
    queryFn: () => notesApi.getTemplates().then(res => res.data),
  })

  useEffect(() => {
    if (savedTemplates) {
      const map = {}
      savedTemplates.forEach(t => { map[t.task_number] = t })
      setTemplates(map)
      setLoading(false)
    }
  }, [savedTemplates])

  const pushMutation = useMutation({
    mutationFn: (data) => notesApi.pushUpdate(data.task_number, data.content),
    onSuccess: (res) => {
      queryClient.invalidateQueries(['templates'])
      toast.success(`Обновлено у ${res.data.updated} учеников`)
      setEditingNumber(null)
    },
    onError: () => toast.error('Ошибка обновления'),
  })

  const handlePush = (taskNumber, content) => {
    pushMutation.mutate({ task_number: taskNumber, content })
  }

  const pushGeneralMutation = useMutation({
    mutationFn: (content) => notesApi.pushGeneral(content),
    onSuccess: (res) => {
      queryClient.invalidateQueries(['templates'])
      toast.success(`Общая заметка обновлена у ${res.data.updated} учеников`)
      setEditingNumber(null)
    },
    onError: () => toast.error('Ошибка обновления'),
  })

  const handlePushGeneral = (content) => {
    pushGeneralMutation.mutate(content)
  }

  const importMutation = useMutation({
    mutationFn: (data) => notesApi.importTemplates(data),
    onSuccess: (res) => {
      queryClient.invalidateQueries(['templates'])
      toast.success(`Импортировано ${res.data.created} шаблонов`)
      setShowImport(false)
    },
    onError: () => toast.error('Ошибка импорта'),
  })

  const handleExport = () => {
    const templatesList = Object.values(templates).map(t => ({
      name: t.name || `Задание ${t.task_number}`,
      task_number: t.task_number,
      content: t.content || '',
      is_default: true,
    }))
    const json = JSON.stringify({ templates: templatesList }, null, 2)
    navigator.clipboard.writeText(json)
    toast.success('JSON скопирован в буфер обмена')
  }

  const handleImport = () => {
    try {
      const data = JSON.parse(importJson)
      if (!data.templates || !Array.isArray(data.templates)) {
        throw new Error('JSON должен содержать массив "templates"')
      }
      importMutation.mutate({ templates: data.templates })
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (loading) return <div className="text-center py-4 text-gray-400">Загрузка...</div>

  return (
    <div className="space-y-2">
      {/* Кнопки экспорта/импорта */}
      <div className="flex gap-2 mb-3">
        <button onClick={handleExport}
          className="flex items-center gap-2 px-3 py-1.5 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg text-xs border border-dark-border">
          <FileText className="w-3 h-3" /> Экспорт JSON
        </button>
        <button onClick={() => setShowImport(!showImport)}
          className="flex items-center gap-2 px-3 py-1.5 bg-dark-surface hover:bg-dark-bg text-gray-400 rounded-lg text-xs border border-dark-border">
          <FileText className="w-3 h-3" /> Импорт JSON
        </button>
      </div>

      {/* Форма импорта */}
      {showImport && (
        <div className="card border-primary-500/30">
          <p className="text-sm text-gray-400 mb-2">Вставьте JSON:</p>
          <textarea value={importJson} onChange={(e) => setImportJson(e.target.value)}
            rows={6} placeholder='{"templates": [...]}'
            className="w-full bg-dark-bg border border-dark-border rounded-lg px-3 py-2 text-white font-mono text-xs mb-2" />
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowImport(false)} className="px-3 py-1.5 text-gray-400 hover:text-white text-xs">Отмена</button>
            <button onClick={handleImport} disabled={importMutation.isPending}
              className="px-3 py-1.5 bg-primary-500 hover:bg-primary-600 text-white rounded text-xs disabled:opacity-50">
              {importMutation.isPending ? 'Импорт...' : 'Импортировать'}
            </button>
          </div>
        </div>
      )}

      {(() => {                                                                                                                                                                                                        
        const taskNums = [...Array.from({ length: 18 }, (_, i) => i + 1), '19-21', ...Array.from({ length: 6 }, (_, i) => i + 22)]                                                                                     
        return taskNums.map(num => {                                                                                                                                                                                   
          const isCombined = num === '19-21'                                                                                                                                                                           
          const templateKey = isCombined ? 19 : num                                                                                                                                                                    
          const t = templates[templateKey]                                                                                                                                                                             
          const isEditing = editingNumber === num                                                                                                                                                                      
          return (                                                                                                                                                                                                     
            <div key={num} className="card">                                                                                                                                                                           
              <div className="flex items-center gap-3">                                                                                                                                                                
                <span className="w-8 h-8 bg-primary-500/20 text-primary-400 rounded-lg flex items-center justify-center text-sm font-bold text-center leading-tight flex-shrink-0">{isCombined ? '19-21' : num}</span>                                         
                <span className="text-sm font-medium text-white flex-1">Задание {isCombined ? '19-21' : num}</span>                                                                                            
                {t ? (                                                                                                                                                                                                 
                  <span className="text-xs text-green-400">Есть шаблон</span>                                                                                                                                          
                ) : (                                                                                                                                                                                                  
                  <span className="text-xs text-gray-500">Пусто</span>                                                                                                                                                 
                )}                                                                                                                                                                                                     
                {isEditing ? (                                                                                                                                                                                         
                  <button onClick={() => setEditingNumber(null)} className="p-1 text-gray-400 hover:text-white">                                                                                                       
                    <X className="w-4 h-4" />                                                                                                                                                                          
                  </button>                                                                                                                                                                                            
                ) : (                                                                                                                                                                                                  
                  <button onClick={() => { setEditingNumber(num); setEditContent(t?.content || '') }}                                                                                                                  
                    className="p-1 text-gray-400 hover:text-primary-400">                                                                                                                                              
                    <ChevronDown className="w-4 h-4" />                                                                                                                                                                
                  </button>                                                                                                                                                                                            
                )}                                                                                                                                                                                                     
              </div>                                                                                                                                                                                                   
                                                                                                                                                                                                                        
              {isEditing && (                                                                                                                                                                                          
                <div className="mt-3 pt-3 border-t border-dark-border/50 space-y-3">                                                                                                                                   
                  <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)}                                                                                                                       
                    rows={6} placeholder={isCombined ? "Общий шаблон для заданий 19-21 (Markdown + LaTeX)..." : "Шаблон для задания (Markdown + LaTeX)..."}                                                            
                    className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />          
                                                                                                                                                                                                                        
                  {editContent && (                                                                                                                                                                                    
                    <div className="p-3 bg-dark-surface rounded-lg">                                                                                                                                                   
                      <MarkdownRenderer content={editContent} />                                                                                                                                                       
                    </div>                                                                                                                                                                                             
                  )}                                                                                                                                                                                                   
                                                                                                                                                                                                                        
                  <div className="flex justify-end">                                                                                                                                                                   
                    <button onClick={() => handlePush(templateKey, editContent)} disabled={pushMutation.isPending}                                                                                                     
                      className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm transition-colors disabled:opacity-50">                                           
                      <Send className="w-4 h-4" />                                                                                                                                                                     
                      {pushMutation.isPending ? 'Обновление...' : 'Обновить у всех учеников'}                                                                                                                          
                    </button>                                                                                                                                                                                          
                  </div>                                                                                                                                                                                               
                </div>                                                                                                                                                                                                 
              )}                                                                                                                                                                                                       
            </div>                                                                                                                                                                                                     
          )                                                                                                                                                                                                            
        })                                                                                                                                                                                                             
      })()}

      {/* Общий шаблон */}
      <div className="card">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-yellow-500/20 text-yellow-400 rounded-lg flex items-center justify-center">
            <FileText className="w-4 h-4" />
          </div>
          <span className="text-sm font-medium text-white flex-1">Общий шаблон</span>
          {templates[null] ? (
            <span className="text-xs text-green-400">Есть шаблон</span>
          ) : (
            <span className="text-xs text-gray-500">Пусто</span>
          )}
          {editingNumber === 'general' ? (
            <button onClick={() => setEditingNumber(null)} className="p-1 text-gray-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button onClick={() => { setEditingNumber('general'); setEditContent(templates[null]?.content || '') }}
              className="p-1 text-gray-400 hover:text-primary-400">
              <ChevronDown className="w-4 h-4" />
            </button>
          )}
        </div>

        {editingNumber === 'general' && (
          <div className="mt-3 pt-3 border-t border-dark-border/50 space-y-3">
            <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)}
              rows={6} placeholder="Общий шаблон (Markdown + LaTeX)..."
              className="w-full bg-dark-bg border border-dark-border rounded-lg px-4 py-3 text-white font-mono text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none" />

            {editContent && (
              <div className="p-3 bg-dark-surface rounded-lg">
                <MarkdownRenderer content={editContent} />
              </div>
            )}

            <div className="flex justify-end">
              <button onClick={() => handlePushGeneral(editContent)} disabled={pushGeneralMutation.isPending}
                className="flex items-center gap-2 px-4 py-2 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-sm transition-colors disabled:opacity-50">
                <Send className="w-4 h-4" />
                {pushGeneralMutation.isPending ? 'Обновление...' : 'Обновить у всех учеников'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function SettingsPage() {
  const { user, updateUser, logout } = useAuthStore()
  const [pep8Enabled, setPep8Enabled] = useState(user?.pep8_check_enabled ?? true)
  const [templatesCollapsed, setTemplatesCollapsed] = useState(true)
  const [editName, setEditName] = useState(user?.full_name || '')
  const [editEmail, setEditEmail] = useState(user?.email || '')
  const [isEditing, setIsEditing] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordCollapsed, setPasswordCollapsed] = useState(true)

  // Синхронизируем переключатель PEP8 со стором
  useEffect(() => {
    setPep8Enabled(user?.pep8_check_enabled ?? true)
  }, [user?.pep8_check_enabled])

  const updateMutation = useMutation({
    mutationFn: (data) => authApiExtended.updateMe(data),
    onSuccess: (res) => {
      updateUser(res.data)
      toast.success('Профиль обновлён')
      setIsEditing(false)
    },
    onError: (err) => {
      toast.error(err?.response?.data?.detail || 'Ошибка обновления профиля')
    },
  })

  const changePasswordMutation = useMutation({
    mutationFn: (data) => authApiExtended.changePassword(data),
    onSuccess: () => {
      toast.success('Пароль успешно изменён')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    },
    onError: (err) => {
      toast.error(err?.response?.data?.detail || 'Ошибка смены пароля')
    },
  })

  const handleChangePassword = () => {
    if (!currentPassword || !newPassword) {
      toast.error('Заполните все поля')
      return
    }
    if (newPassword.length < 4) {
      toast.error('Новый пароль должен быть минимум 4 символа')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('Новый пароль и подтверждение не совпадают')
      return
    }
    changePasswordMutation.mutate({
      current_password: currentPassword,
      new_password: newPassword,
    })
  }

  const handleSaveProfile = () => {
    const data = {}
    if (editName !== (user?.full_name || '')) data.full_name = editName
    // Email — это логин преподавателя; у учеников его не храним
    if (user?.role === 'teacher' && editEmail !== (user?.email || '')) data.email = editEmail
    if (Object.keys(data).length === 0) {
      setIsEditing(false)
      return
    }
    updateMutation.mutate(data)
  }

  // Синхронизируем данные пользователя при заходе на страницу
  useEffect(() => {
    api.get('/auth/me')
      .then(res => {
        const freshUser = res.data
        const store = useAuthStore.getState()
        if (store.user) {
          store.updateUser({ ...store.user, ...freshUser })
        }
      })
      .catch(() => {})
  }, [])

  const handleTogglePep8 = () => {
    const newValue = !pep8Enabled
    setPep8Enabled(newValue)
    toast.success(newValue ? 'Проверка PEP8 включена' : 'Проверка PEP8 отключена')
    // Оптимистичное обновление стора + сохранение на бэкенде
    updateUser({ pep8_check_enabled: newValue })
    authApiExtended.updateMe({ pep8_check_enabled: newValue })
      .then(res => updateUser(res.data))
      .catch(() => {
        // Откат при ошибке
        setPep8Enabled(!newValue)
        updateUser({ pep8_check_enabled: !newValue })
        toast.error('Не удалось сохранить настройку')
      })
  }

  return (
    <div className="space-y-6 animate-fadeIn max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold mb-2">Настройки</h1>
        <p className="text-gray-400">Управление вашим профилем и предпочтениями</p>
      </div>

      {/* Профиль */}
      <div className="card">
        <div className="flex items-center gap-3 mb-6">
          <User className="w-6 h-6 text-primary-500" />
          <h2 className="text-xl font-bold">Профиль</h2>
          {!isEditing ? (
            <button onClick={() => { setEditName(user?.full_name || ''); setEditEmail(user?.email || ''); setIsEditing(true) }}
              className="ml-auto px-3 py-1.5 text-sm bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors">
              Редактировать
            </button>
          ) : (
            <div className="ml-auto flex gap-2">
              <button onClick={() => setIsEditing(false)}
                className="px-3 py-1.5 text-sm bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition-colors">
                Отмена
              </button>
              <button onClick={handleSaveProfile} disabled={updateMutation.isPending}
                className="flex items-center gap-1 px-3 py-1.5 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors disabled:opacity-50">
                <Save className="w-3.5 h-3.5" />
                {updateMutation.isPending ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-2">Имя</label>
            {isEditing ? (
              <input type="text" className="input" value={editName} onChange={(e) => setEditName(e.target.value)} />
            ) : (
              <input type="text" className="input" value={user?.full_name || ''} readOnly disabled />
            )}
          </div>
          {user?.role === 'teacher' && (
            <div>
              <label className="block text-sm font-medium mb-2">Email (логин для входа)</label>
              {isEditing ? (
                <input type="email" className="input" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="Не указан" />
              ) : (
                <input type="email" className="input" value={user?.email || 'Не указан'} readOnly disabled />
              )}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-2">Роль</label>
            <input type="text" className="input"
              value={user?.role === 'teacher' ? 'Преподаватель' : 'Ученик'} readOnly disabled />
          </div>
        </div>
      </div>

      {/* Смена пароля (только для преподавателя) */}
      {user?.role === 'teacher' && (
        <div className="card">
          <div className="flex items-center gap-3 cursor-pointer"
            onClick={() => setPasswordCollapsed(!passwordCollapsed)}>
            <Code className="w-6 h-6 text-yellow-500" />
            <h2 className="text-xl font-bold flex-1">Смена пароля</h2>
            {passwordCollapsed ? <ChevronRight className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
          </div>
          {!passwordCollapsed && (
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Текущий пароль</label>
                <input type="password" className="input" value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Введите текущий пароль" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Новый пароль</label>
                <input type="password" className="input" value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)} placeholder="Минимум 4 символа" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Подтвердите новый пароль</label>
                <input type="password" className="input" value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Повторите новый пароль" />
              </div>
              <div className="flex justify-end">
                <button onClick={handleChangePassword} disabled={changePasswordMutation.isPending}
                  className="flex items-center gap-2 px-4 py-2 bg-yellow-600 hover:bg-yellow-700 text-white rounded-lg text-sm transition-colors disabled:opacity-50">
                  <Save className="w-4 h-4" />
                  {changePasswordMutation.isPending ? 'Сохранение...' : 'Сменить пароль'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Шаблоны (только для преподавателя) */}
      {user?.role === 'teacher' && (
        <div className="card">
          <div className="flex items-center gap-3 cursor-pointer"
            onClick={() => setTemplatesCollapsed(!templatesCollapsed)}>
            <FileText className="w-6 h-6 text-primary-500" />
            <h2 className="text-xl font-bold flex-1">Шаблоны для учеников</h2>
            {templatesCollapsed ? <ChevronRight className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
          </div>
          {!templatesCollapsed && (
            <div className="mt-4">
              <p className="text-sm text-gray-400 mb-4">
                Создавайте шаблоны по каждому заданию. Нажмите «Обновить у всех учеников» чтобы разослать.
                Если ученик уже редактировал шаблон — обе версии сохраняются.
              </p>
              <TemplateEditor />
            </div>
          )}
        </div>
      )}

      {/* Проверка кода */}
      <div className="card">
        <div className="flex items-center gap-3 mb-6">
          <Code className="w-6 h-6 text-primary-500" />
          <h2 className="text-xl font-bold">Проверка кода</h2>
        </div>
        <div className="flex items-center justify-between p-4 bg-dark-surface rounded-lg">
          <div>
            <h3 className="font-medium mb-1">Проверка PEP8</h3>
            <p className="text-sm text-gray-400">Автоматически проверять код на соответствие PEP8</p>
          </div>
          <button onClick={handleTogglePep8}
            className={`relative w-14 h-8 rounded-full transition-colors ${pep8Enabled ? 'bg-primary-600' : 'bg-dark-border'}`}>
            <div className={`absolute top-1 left-1 w-6 h-6 bg-white rounded-full transition-transform ${pep8Enabled ? 'translate-x-6' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* Выход */}
      <div className="card">
        <button onClick={() => { logout(); window.location.href = '/login' }}
          className="w-full px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors">
          Выйти из аккаунта
        </button>
      </div>
    </div>
  )
}

export default SettingsPage
