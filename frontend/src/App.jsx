import { Routes, Route, Navigate } from 'react-router-dom'
import { Suspense, lazy } from 'react'
import { useAuthStore } from './store/useStore'
import Layout from './components/Layout'
import LoginPage from './pages/LoginPage'
import PythonInterpreterButton from './components/PythonInterpreter/PythonInterpreterButton'

const HomePage = lazy(() => import('./pages/HomePage'))
const VariantsPage = lazy(() => import('./pages/VariantsPage'))
const AttemptPage = lazy(() => import('./pages/AttemptPage'))
const TasksPage = lazy(() => import('./pages/TasksPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const TeacherHomeworkPage = lazy(() => import('./pages/TeacherHomeworkPage'))
const TeacherVariantPage = lazy(() => import('./pages/TeacherVariantPage'))
const NotesPage = lazy(() => import('./pages/NotesPage'))
const TeacherManagePage = lazy(() => import('./pages/TeacherManagePage'))
const StudentHomeworkPage = lazy(() => import('./pages/StudentHomeworkPage'))
const TeacherLessonsPage = lazy(() => import('./pages/TeacherLessonsPage'))
const StudentLessonsPage = lazy(() => import('./pages/StudentLessonsPage'))
const TeacherLoginPage = lazy(() => import('./pages/TeacherLoginPage'))
const TeacherRegisterPage = lazy(() => import('./pages/TeacherRegisterPage'))

function PageLoader() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
        <p className="text-gray-400 text-sm">Загрузка...</p>
      </div>
    </div>
  )
}

function ProtectedRoute({ children }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return children
}

function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/teacher/login" element={<Suspense fallback={<PageLoader />}><TeacherLoginPage /></Suspense>} />
        <Route path="/teacher/register" element={<Suspense fallback={<PageLoader />}><TeacherRegisterPage /></Suspense>} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Suspense fallback={<PageLoader />}><HomePage /></Suspense>} />
          <Route path="variants" element={<Suspense fallback={<PageLoader />}><VariantsPage /></Suspense>} />
          <Route path="attempt/:attemptId" element={<Suspense fallback={<PageLoader />}><AttemptPage /></Suspense>} />
          <Route path="tasks" element={<Suspense fallback={<PageLoader />}><TasksPage /></Suspense>} />
          <Route path="settings" element={<Suspense fallback={<PageLoader />}><SettingsPage /></Suspense>} />
          <Route path="teacher/manage" element={<Suspense fallback={<PageLoader />}><TeacherManagePage /></Suspense>} />
          <Route path="teacher/homework" element={<Suspense fallback={<PageLoader />}><TeacherHomeworkPage /></Suspense>} />
          <Route path="teacher/variants" element={<Suspense fallback={<PageLoader />}><TeacherVariantPage /></Suspense>} />
          <Route path="notes" element={<Suspense fallback={<PageLoader />}><NotesPage /></Suspense>} />
          <Route path="homework" element={<Suspense fallback={<PageLoader />}><StudentHomeworkPage /></Suspense>} />
          <Route path="lessons" element={<Suspense fallback={<PageLoader />}><StudentLessonsPage /></Suspense>} />
          <Route path="teacher/lessons" element={<Suspense fallback={<PageLoader />}><TeacherLessonsPage /></Suspense>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <PythonInterpreterButton />
    </>
  )
}

export default App
