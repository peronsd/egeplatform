import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/useStore'
import { Key, User, CheckCircle, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'

function LoginPage() {
  const navigate = useNavigate()
  const { setAuth, isAuthenticated } = useAuthStore()
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState('code') // 'code' | 'register'

  const [code, setCode] = useState('')
  const [fullName, setFullName] = useState('')
  const [codeValid, setCodeValid] = useState(null)
  const [userRole, setUserRole] = useState(null)

  // Если уже авторизован
  if (isAuthenticated) {
    navigate('/')
    return null
  }

  const validateCode = async () => {
    if (code.length !== 8) {
      toast.error('Код должен состоять из 8 символов')
      return
    }

    setLoading(true)
    try {
      const response = await fetch(`/api/access-codes/validate/${code.toUpperCase()}`)
      const data = await response.json()

      if (data.valid) {
        setCodeValid(true)
        if (data.is_used && data.can_login) {
          // Код уже использован - можно сразу войти
          setUserRole(data.role)
          toast.success('Код валидный! Входим...')
          await handleLogin(data.role)
        } else {
          // Код не использован - нужна регистрация
          toast.success('Код валидный! Заполните данные профиля')
          setStep('register')
        }
      } else {
        setCodeValid(false)
        if (data.reason === 'expired') {
          toast.error('Код истёк. Получите новый у преподавателя')
        } else {
          toast.error('Неверный код доступа')
        }
      }
    } catch (error) {
      console.error('Validation error:', error)
      toast.error('Ошибка при проверке кода')
      setCodeValid(false)
    } finally {
      setLoading(false)
    }
  }

  const handleLogin = async (role) => {
    setLoading(true)
    try {
      const response = await fetch('/api/access-codes/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.toUpperCase(),
          full_name: fullName || 'Ученик',
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.detail || 'Ошибка авторизации')
      }

      const data = await response.json()
      setAuth(data.access_token, data.refresh_token, data.user)
      toast.success('Добро пожаловать!')

      // Редирект по роли
      const userRole = role || data.user.role
      if (userRole === 'teacher') {
        navigate('/teacher')
      } else {
        navigate('/')
      }
    } catch (error) {
      console.error('Auth error:', error)
      toast.error(error.message || 'Ошибка авторизации')
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (step === 'code') {
      validateCode()
    } else {
      handleLogin(userRole)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-dark-bg via-[#1a2847] to-dark-bg relative overflow-hidden">
      {/* Декоративные элементы фона */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary-500/10 rounded-full blur-3xl animate-pulse-slow"></div>
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-accent-purple/10 rounded-full blur-3xl animate-pulse-slow delay-1000"></div>
      </div>

      <div className="card max-w-md w-full space-y-6 animate-fadeIn relative z-10 shadow-2xl backdrop-blur-sm bg-dark-surface/90">
        {/* Логотип */}
        <div className="text-center">
          <div className="w-24 h-24 bg-gradient-to-br from-primary-500 via-primary-600 to-primary-700 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-glow-lg hover:shadow-glow transition-all duration-300 hover:scale-105">
            <span className="text-4xl font-bold">ЕГЭ</span>
          </div>
          <h1 className="text-3xl font-bold mb-2 bg-gradient-to-r from-white via-primary-200 to-white bg-clip-text text-transparent">
            ЕГЭ Информатика
          </h1>
          <p className="text-gray-400 text-lg">Платформа для подготовки к экзамену</p>
        </div>

        {/* Форма входа */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {step === 'code' ? (
            <>
              {/* Ввод кода */}
              <div>
                <label className="block text-sm font-medium mb-2">
                  Код доступа
                </label>
                <div className="relative">
                  <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase())
                      setCodeValid(null)
                    }}
                    placeholder="XXXXXXXX"
                    maxLength={8}
                    className={`input pl-10 text-center text-xl tracking-widest font-mono ${
                      codeValid === true
                        ? 'border-green-500 focus:ring-green-500'
                        : codeValid === false
                        ? 'border-red-500 focus:ring-red-500'
                        : ''
                    }`}
                    required
                  />
                  {codeValid !== null && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      {codeValid ? (
                        <CheckCircle className="w-5 h-5 text-green-500" />
                      ) : (
                        <AlertCircle className="w-5 h-5 text-red-500" />
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-gray-400 mt-2">
                  Введите 8-значный код доступа, полученный от преподавателя
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || code.length !== 8}
                className="btn btn-primary w-full"
              >
                {loading ? (
                  <div className="loader mx-auto" />
                ) : (
                  'Проверить код'
                )}
              </button>
            </>
          ) : (
            <>
              {/* Регистрация */}
              <div className="p-4 bg-green-600/10 border border-green-600/30 rounded-xl flex items-center gap-3 animate-fadeIn">
                <div className="w-10 h-10 bg-green-500/20 rounded-full flex items-center justify-center flex-shrink-0">
                  <CheckCircle className="w-6 h-6 text-green-400" />
                </div>
                <p className="text-sm text-green-300 font-medium">
                  Код подтверждён! Заполните ваши данные
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">
                  Полное имя *
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Иван Иванов"
                    className="input pl-10"
                    required
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStep('code')
                    setCodeValid(null)
                  }}
                  className="btn btn-secondary flex-1"
                >
                  Назад
                </button>
                <button
                  type="submit"
                  disabled={loading || !fullName.trim()}
                  className="btn btn-primary flex-1"
                >
                  {loading ? (
                    <div className="loader mx-auto" />
                  ) : (
                    'Войти'
                  )}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Дополнительная информация */}
        <div className="pt-6 border-t border-dark-border/50 space-y-4">
          <div className="bg-dark-bg/50 rounded-xl p-4 border border-dark-border/50">
            <p className="font-semibold mb-3 flex items-center gap-2 text-white">
              <Key className="w-4 h-4 text-primary-400" />
              Как получить код?
            </p>
            <ul className="space-y-2 text-sm text-gray-400">
              <li className="flex items-start gap-2">
                <span className="text-primary-400 mt-0.5">•</span>
                <span>Попросите у преподавателя</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Информация о системе */}
        <div className="text-center pt-2 space-y-2">
          <a href="/teacher/login" className="text-xs text-primary-400 hover:text-primary-300 transition-colors">
            Вход для преподавателя
          </a>
        </div>
      </div>
    </div>
  )
}

export default LoginPage
