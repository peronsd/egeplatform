import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/useStore'
import {
  Home,
  FileText,
  BookOpen,
  BarChart3,
  Settings,
  LogOut,
  User,
  Menu,
  X,
  LayoutDashboard,
  ClipboardList,
  Target,
  StickyNote,
  Calendar
} from 'lucide-react'
import { useState } from 'react'

function Header() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout } = useAuthStore()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const isTeacher = user?.role === 'teacher'

  const navItems = [
    { path: '/', icon: Home, label: 'Главная' },
    ...(!isTeacher ? [
      { path: '/tasks', icon: BookOpen, label: 'Задания' },
      { path: '/variants', icon: FileText, label: 'Варианты' },
      { path: '/homework', icon: ClipboardList, label: 'Домашки' },
      { path: '/lessons', icon: Calendar, label: 'Занятия' },
      { path: '/notes', icon: StickyNote, label: 'Шаблоны' },
    ] : []),
    ...(isTeacher ? [
      { path: '/tasks', icon: BookOpen, label: 'Задания' },
      { path: '/teacher/manage', icon: Settings, label: 'Управление' },
      { path: '/teacher/homework', icon: ClipboardList, label: 'Выдать ДЗ' },
      { path: '/teacher/variants', icon: Target, label: 'Выдать вариант' },
      { path: '/teacher/lessons', icon: Calendar, label: 'Занятия' },
    ] : []),
    { path: '/settings', icon: Settings, label: 'Настройки' },
  ]

  const isActive = (path) => {
    return location.pathname === path
  }

  return (
    <header className="sticky top-0 z-50 bg-dark-surface/80 backdrop-blur-xl border-b border-dark-border">
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-xl flex items-center justify-center shadow-lg group-hover:shadow-primary-500/50 transition-all duration-300">
              <span className="text-lg font-bold">ЕГЭ</span>
            </div>
            <div className="hidden sm:block">
              <h1 className="text-lg font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent">
                Информатика
              </h1>
              <p className="text-xs text-gray-400">Подготовка к экзамену</p>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = isActive(item.path)

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`
                    flex items-center gap-2 px-4 py-2 rounded-lg transition-all duration-200
                    ${active
                      ? 'bg-primary-500/20 text-primary-400 font-medium'
                      : 'text-gray-400 hover:text-white hover:bg-dark-bg/50'
                    }
                  `}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-sm">{item.label}</span>
                </Link>
              )
            })}
          </nav>

          {/* User Menu */}
          <div className="flex items-center gap-3">
            {/* User Info */}
            <div className="hidden lg:flex items-center gap-3 px-3 py-2 bg-dark-bg/50 rounded-lg border border-dark-border">
              <div className="w-8 h-8 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div className="text-sm">
                <p className="font-medium text-white">{user?.full_name || 'Ученик'}</p>
                <p className="text-xs text-gray-400">ID: {user?.id}</p>
              </div>
            </div>

            {/* Logout Button */}
            <button
              onClick={handleLogout}
              className="hidden md:flex items-center gap-2 px-4 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-all duration-200"
            >
              <LogOut className="w-4 h-4" />
              <span>Выйти</span>
            </button>

            {/* Mobile Menu Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 text-gray-400 hover:text-white hover:bg-dark-bg/50 rounded-lg transition-colors"
            >
              {mobileMenuOpen ? (
                <X className="w-6 h-6" />
              ) : (
                <Menu className="w-6 h-6" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden py-4 border-t border-dark-border animate-fadeIn">
            {/* User Info Mobile */}
            <div className="flex items-center gap-3 px-3 py-3 mb-4 bg-dark-bg/50 rounded-lg border border-dark-border">
              <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center">
                <User className="w-5 h-5" />
              </div>
              <div className="text-sm">
                <p className="font-medium text-white">{user?.full_name || 'Ученик'}</p>
                <p className="text-xs text-gray-400">ID: {user?.id}</p>
              </div>
            </div>

            {/* Mobile Navigation */}
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const active = isActive(item.path)

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`
                      flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200
                      ${active
                        ? 'bg-primary-500/20 text-primary-400 font-medium'
                        : 'text-gray-400 hover:text-white hover:bg-dark-bg/50'
                      }
                    `}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{item.label}</span>
                  </Link>
                )
              })}

              {/* Logout Mobile */}
              <button
                onClick={() => {
                  handleLogout()
                  setMobileMenuOpen(false)
                }}
                className="w-full flex items-center gap-3 px-4 py-3 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-all duration-200"
              >
                <LogOut className="w-5 h-5" />
                <span>Выйти</span>
              </button>
            </nav>
          </div>
        )}
      </div>
    </header>
  )
}

export default Header
