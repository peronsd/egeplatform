import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/useStore'
import { authApiExtended } from '../api/api'
import { Mail, Lock } from 'lucide-react'
import toast from 'react-hot-toast'

export default function TeacherLoginPage() {
  const navigate = useNavigate()
  const { setAuth } = useAuthStore()
  const [loading, setLoading] = useState(false)

  const [form, setForm] = useState({
    email: '',
    password: '',
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const response = await authApiExtended.teacherLoginEmail(form)
      setAuth(response.data.access_token, response.data.refresh_token, response.data.user)
      toast.success('Добро пожаловать!')
      navigate('/teacher')
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Неверный email или пароль')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-dark-bg via-[#1a2847] to-dark-bg">
      <div className="card max-w-md w-full space-y-6">
        <div className="text-center">
          <div className="w-16 h-16 bg-gradient-to-br from-purple-500 to-purple-700 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <span className="text-2xl font-bold">П</span>
          </div>
          <h1 className="text-2xl font-bold">Вход для преподавателя</h1>
          <p className="text-gray-400 mt-2">Управляйте учениками и заданиями</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-2">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="teacher@school.ru"
                className="input pl-10"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">Пароль</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Ваш пароль"
                className="input pl-10"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary w-full"
          >
            {loading ? 'Вход...' : 'Войти'}
          </button>
        </form>

        <div className="text-center text-sm text-gray-400">
          Нет аккаунта?{' '}
          <a href="/teacher/register" className="text-primary-400 hover:text-primary-300">
            Зарегистрироваться
          </a>
        </div>

        <div className="text-center text-sm text-gray-500">
          <a href="/login" className="hover:text-gray-400">
            Войти как ученик
          </a>
        </div>
      </div>
    </div>
  )
}
