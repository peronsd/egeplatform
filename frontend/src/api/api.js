import axios from 'axios'
import { useAuthStore } from '../store/useStore'

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
})

// Флаг и очередь для избежания множественных refresh-запросов
let isRefreshing = false
let failedQueue = []

// Ключ в localStorage для межвкладочной блокировки refresh
const REFRESH_LOCK_KEY = 'auth-refresh-lock'

function processQueue(error, token = null) {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error)
    } else {
      prom.resolve(token)
    }
  })
  failedQueue = []
}

/**
 * Получить актуальный refresh токен.
 * Сначала из localStorage — zustand persist пишет туда синхронно при каждом setTokens,
 * поэтому это самый свежий источник при ротации токена в другой вкладке.
 * Стор — резервный источник (обычно синхронизирован через storage event).
 */
function getLatestRefreshToken() {
  try {
    const raw = localStorage.getItem('auth-storage')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.state?.refreshToken) return parsed.state.refreshToken
    }
  } catch {
    // ignore
  }
  return useAuthStore.getState().refreshToken
}

/**
 * Межвкладочная блокировка: если другая вкладка только что обновила токен,
 * пропускаем собственный refresh (её токен уже в localStorage, storage event подтянет его).
 */
function tryAcquireRefreshLock() {
  try {
    const now = Date.now()
    const raw = localStorage.getItem(REFRESH_LOCK_KEY)
    if (raw) {
      const ts = parseInt(raw, 10)
      // Если другая вкладка обновляла токен менее 8 секунд назад — не обновляем параллельно
      if (now - ts < 8000) return false
    }
    localStorage.setItem(REFRESH_LOCK_KEY, String(now))
    return true
  } catch {
    return true // localStorage недоступен — не блокируем
  }
}

function releaseRefreshLock() {
  try {
    localStorage.removeItem(REFRESH_LOCK_KEY)
  } catch {
    // ignore
  }
}

/**
 * Декодировать JWT (base64url payload) без проверки подписи.
 * Нужно только для чтения exp (времени истечения).
 */
function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(
      atob(base64).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
    )
    return JSON.parse(json)
  } catch {
    return null
  }
}

/**
 * Выполнить refresh-запрос с актуальным refresh токеном.
 * Возвращает { access_token, refresh_token } или null при ошибке.
 */
async function performRefresh() {
  const refreshToken = getLatestRefreshToken()
  if (!refreshToken) return null

  try {
    const response = await axios.post('/api/auth/refresh', {
      refresh_token: refreshToken,
    })
    const { access_token, refresh_token: newRefreshToken } = response.data
    if (!access_token || !newRefreshToken) return null
    useAuthStore.getState().setTokens(access_token, newRefreshToken)
    return { access_token, refresh_token: newRefreshToken }
  } catch {
    return null
  }
}

/**
 * Попытаться обновить токен, переживая ротацию в другой вкладке.
 * Если первая попытка провалилась — ждём, пока storage event дойдёт,
 * и пробуем с актуальным токеном ещё несколько раз.
 */
async function refreshWithRetries(maxAttempts = 4) {
  let tokens = await performRefresh()
  let attempt = 0
  while (!tokens && attempt < maxAttempts) {
    await new Promise((r) => setTimeout(r, 500))
    tokens = await performRefresh()
    attempt++
  }
  return tokens
}

// Планируем упреждающее обновление access токена
let refreshTimer = null
let refreshInited = false

function scheduleProactiveRefresh() {
  if (refreshInited) return
  refreshInited = true

  const check = () => {
    const { accessToken } = useAuthStore.getState()
    if (!accessToken) return

    const payload = decodeJwtPayload(accessToken)
    if (!payload?.exp) return

    // Обновляем, если до истечения осталось меньше 2 минут
    const expiresInMs = payload.exp * 1000 - Date.now()
    if (expiresInMs < 2 * 60 * 1000) {
      // Не запускаем параллельный refresh, если уже идёт
      if (!isRefreshing) {
        isRefreshing = true
        // Межвкладочная блокировка: если другая вкладка только что обновила — пропускаем
        if (tryAcquireRefreshLock()) {
          performRefresh()
            .then((tokens) => {
              if (tokens) {
                processQueue(null, tokens.access_token)
              }
            })
            .catch(() => {
              // Не смогли обновить — перелогинимся при следующем 401
            })
            .finally(() => {
              isRefreshing = false
              releaseRefreshLock()
            })
        } else {
          isRefreshing = false
        }
      }
    }
  }

  // Проверяем сразу при инициализации
  check()
  refreshTimer = setInterval(check, 60 * 1000)

  // При возврате на вкладку тоже проверяем
  window.addEventListener('focus', check)

  // Чистим таймер при размонтировании приложения (не критично для SPA)
  window.addEventListener('beforeunload', () => {
    if (refreshTimer) clearInterval(refreshTimer)
  })
}

export function initTokenRefresh() {
  scheduleProactiveRefresh()
}

// Request interceptor для добавления access token
api.interceptors.request.use(
  (config) => {
    const { accessToken, token } = useAuthStore.getState()
    const authToken = accessToken || token
    if (authToken) {
      config.headers.Authorization = `Bearer ${authToken}`
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// Response interceptor для автоматического обновления токена при 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config

    // Если не 401 или уже пробовали обновить — пропускаем
    if (error.response?.status !== 401 || originalRequest._retry) {
      return Promise.reject(error)
    }

    // Не пытаемся обновить токен на самом endpoint refresh
    if (originalRequest.url?.includes('/auth/refresh')) {
      useAuthStore.getState().logout()
      window.location.href = '/login'
      return Promise.reject(error)
    }

    const { refreshToken } = useAuthStore.getState()
    const effectiveRefreshToken = refreshToken || getLatestRefreshToken()
    if (!effectiveRefreshToken) {
      useAuthStore.getState().logout()
      window.location.href = '/login'
      return Promise.reject(error)
    }

    // Если уже идёт refresh — ставим в очередь
    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({ resolve, reject })
      })
        .then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`
          return api(originalRequest)
        })
        .catch((err) => Promise.reject(err))
    }

    originalRequest._retry = true
    isRefreshing = true

    try {
      // Если другая вкладка только что ротировала токен — ждём и берём актуальный
      let tokens = null
      if (tryAcquireRefreshLock()) {
        tokens = await refreshWithRetries()
        releaseRefreshLock()
      } else {
        // Другая вкладка уже обновила токен — дождёмся её результата и возьмём из стора
        await new Promise((r) => setTimeout(r, 1200))
        tokens = await performRefresh()
      }

      if (tokens) {
        // Обрабатываем очередь ожидающих запросов
        processQueue(null, tokens.access_token)

        // Повторяем исходный запрос с новым токеном
        originalRequest.headers.Authorization = `Bearer ${tokens.access_token}`
        return api(originalRequest)
      }

      // Не удалось обновить — логинимся заново
      processQueue(error, null)
      useAuthStore.getState().logout()
      window.location.href = '/login'
      return Promise.reject(error)
    } catch (refreshError) {
      // Не удалось обновить — логинимся заново
      processQueue(refreshError, null)
      useAuthStore.getState().logout()
      window.location.href = '/login'
      return Promise.reject(refreshError)
    } finally {
      isRefreshing = false
    }
  }
)

// Auth API
export const authApi = {
  getMe: () => api.get('/auth/me'),
}

// Access Codes API
export const accessCodesApi = {
  validateCode: (code) => api.get(`/access-codes/validate/${code}`),
  authenticateWithCode: (data) => api.post('/access-codes/auth', data),
  generateCodes: (data) => api.post('/access-codes/generate', data),
  getCodes: (params) => api.get('/access-codes', { params }),
  deactivateCode: (id) => api.delete(`/access-codes/${id}`),
  regenerateStudentCode: (studentId) => api.post(`/access-codes/student/${studentId}/regenerate`),
}

// Tasks API
export const tasksApi = {
  getTasks: (params) => api.get('/tasks/', { params }),
  getTasksCount: (params) => api.get('/tasks/count', { params }),
  getTask: (id) => api.get(`/tasks/${id}`),
  createTask: (data) => api.post('/tasks/', data),
  updateTask: (id, data) => api.put(`/tasks/${id}`, data),
  deleteTask: (id) => api.delete(`/tasks/${id}`),
  getTopics: () => api.get('/tasks/topics/list'),
}

// Uploads API
export const uploadsApi = {
  uploadImage: (file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post('/uploads/upload/image', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
  },
  uploadDocument: (file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post('/uploads/upload/document', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
  },
  uploadMultiple: (files) => {
    const formData = new FormData()
    files.forEach(file => formData.append('files', file))
    return api.post('/uploads/upload/multiple', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
  },
  deleteFile: (path) => api.delete(`/uploads/delete/${path}`),
}

// Variants API
export const variantsApi = {
  getVariants: (params) => api.get('/variants/', { params }),
  getVariant: (id) => api.get(`/variants/${id}`),
  // Teacher assignment
  assignVariant: (data) => api.post('/variants/assign', data),
  getAssignments: () => api.get('/variants/assignments'),
  getAttemptDetails: (attemptId) => api.get(`/variants/attempt/${attemptId}/details`),
  getStudentStats: (studentId) => api.get(`/variants/student/${studentId}/stats`),
  // Student
  getMyAssigned: () => api.get('/variants/my-assigned'),
}

// Submissions API
export const submissionsApi = {
  createSubmission: (data) => api.post('/submissions/', data),
  getSubmission: (id) => api.get(`/submissions/${id}`),
  getSubmissions: (params) => api.get('/submissions/', { params }),
  getUserSubmissions: (userId, params) => api.get(`/submissions/user/${userId}`, { params }),
}

// Attempts API
export const attemptsApi = {
  createAttempt: (variantId, attemptId) => {
    let url = `/attempts/?variant_id=${variantId}`
    if (attemptId) url += `&attempt_id=${attemptId}`
    return api.post(url)
  },
  getAttempt: (id) => api.get(`/attempts/${id}`),
  getAttempts: (params) => api.get('/attempts/', { params }),
  pauseAttempt: (id, timeSpent = 0) => api.post(`/attempts/${id}/pause?time_spent=${timeSpent}`),
  resumeAttempt: (id) => api.post(`/attempts/${id}/resume`),
  completeAttempt: (id, timeSpent = 0) => api.post(`/attempts/${id}/complete?time_spent=${timeSpent}`),
  getTimer: (id) => api.get(`/attempts/${id}/timer`),
  extendDeadline: (id, data) => api.put(`/attempts/${id}/deadline`, data),
}

// Statistics API
export const statisticsApi = {
  getMyStats: () => api.get('/statistics/me'),
  getUserStats: (userId) => api.get(`/statistics/user/${userId}`),
  getTeacherDashboard: () => api.get('/statistics/teacher/dashboard'),
  updateStudentName: (studentId, fullName) => api.put(`/statistics/teacher/students/${studentId}`, { full_name: fullName }),
  deleteStudent: (studentId) => api.delete(`/statistics/teacher/students/${studentId}`),
  restoreStudent: (studentId) => api.post(`/statistics/teacher/students/${studentId}/restore`),
}

// Reports API (PDF-отчёты)
export const reportsApi = {
  // Преподаватель: отчёт по ученику
  getStudentPdf: (userId, params) => api.get(`/reports/student/${userId}/pdf`, { params, responseType: 'blob' }),
  // Итоговый комментарий преподавателя (появляется в отчёте, если заполнен)
  getComment: (userId) => api.get(`/reports/student/${userId}/comment`),
  setComment: (userId, text) => api.put(`/reports/student/${userId}/comment`, { text }),
}

// Скачивание файла из blob-ответа
// filename: имя файла для сохранения (с расширением)
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// Checklist API (чек-лист заданий по ученикам — только преподаватель)
export const checklistApi = {
  getChecklist: () => api.get('/checklist/'),
  setItem: (studentId, taskNumber, data) => api.put(`/checklist/${studentId}/${taskNumber}`, data),
}

// Homework API
export const homeworkApi = {
  // Преподаватель
  create: (data) => api.post('/homework/', data),
  getMyHomeworks: () => api.get('/homework/'),
  getMyAssignments: () => api.get('/homework/assignments'),
  getSubmissions: (homeworkId) => api.get(`/homework/${homeworkId}/submissions`),
  addComment: (homeworkId, submissionId, data) => api.post(`/homework/${homeworkId}/submissions/${submissionId}/comment`, data),
  extendDeadline: (homeworkId, data) => api.put(`/homework/${homeworkId}/deadline`, data),
  extendAssignmentDeadline: (homeworkId, assignmentId, data) => api.put(`/homework/${homeworkId}/assignments/${assignmentId}/deadline`, data),

  // Ученик
  getMyAssigned: () => api.get('/homework/my'),
  getMyActive: () => api.get('/homework/my/active'),
  submitTask: (assignmentId, data) => api.post(`/homework/my/${assignmentId}/submit`, data),
  getMyComments: (assignmentId) => api.get(`/homework/my/${assignmentId}/comments`),
}

// Auth API extensions
export const authApiExtended = {
  teacherRegister: (data) => api.post('/auth/teacher/register', data),
  teacherLoginEmail: (data) => api.post('/auth/teacher/login-email', data),
  updateMe: (data) => api.put('/auth/me', data),
  changePassword: (data) => api.put('/auth/change-password', data),
  refreshToken: (refreshToken) => api.post('/auth/refresh', { refresh_token: refreshToken }),
  logout: (refreshToken) => api.post('/auth/logout', { refresh_token: refreshToken }),
  // Коды приглашений для новых преподавателей (только первый преподаватель)
  getMe: () => api.get('/auth/me'),
  getTeacherInvites: () => api.get('/auth/teacher/invites'),
  createTeacherInvite: () => api.post('/auth/teacher/invites'),
  revokeTeacherInvite: (id) => api.delete(`/auth/teacher/invites/${id}`),
  listTeachers: () => api.get('/auth/teacher/list'),
  getTeacherDetail: (id) => api.get(`/auth/teacher/${id}`),
  deleteTeacher: (id) => api.delete(`/auth/teacher/${id}`),
  makeTeacherRoot: (id) => api.post(`/auth/teacher/${id}/make-root`),
  removeTeacherRoot: (id) => api.post(`/auth/teacher/${id}/remove-root`),
}

// Whiteboard API
export const whiteboardApi = {
  getMyLink: () => api.get('/whiteboard/my'),
  getStudentLink: (studentId) => api.get(`/whiteboard/student/${studentId}`),
  setLink: (data) => api.post('/whiteboard/', data),
  deleteLink: (studentId) => api.delete(`/whiteboard/student/${studentId}`),
}

// Teacher Presets API
export const teacherPresetsApi = {
  getHomeworkPresets: () => api.get('/teacher/homework-presets/'),
  createHomeworkPreset: (data) => api.post('/teacher/homework-presets/', data),
  updateHomeworkPreset: (id, data) => api.put(`/teacher/homework-presets/${id}`, data),
  deleteHomeworkPreset: (id) => api.delete(`/teacher/homework-presets/${id}`),
  importHomeworkPreset: (data) => api.post('/teacher/import-homework/', data),

  getVariantPresets: () => api.get('/teacher/variant-presets/'),
  createVariantPreset: (data) => api.post('/teacher/variant-presets/', data),
  updateVariantPreset: (id, data) => api.put(`/teacher/variant-presets/${id}`, data),
  deleteVariantPreset: (id) => api.delete(`/teacher/variant-presets/${id}`),
  importVariantPreset: (data) => api.post('/teacher/import-variant/', data),

  getLessonPresets: () => api.get('/teacher/lesson-presets/'),
  createLessonPreset: (data) => api.post('/teacher/lesson-presets/', data),
  updateLessonPreset: (id, data) => api.put(`/teacher/lesson-presets/${id}`, data),
  deleteLessonPreset: (id) => api.delete(`/teacher/lesson-presets/${id}`),
}

// Teacher Tasks API (enhanced)
export const teacherTasksApi = {
  getAll: (params) => api.get('/teacher/tasks/', { params }),
  create: (data) => api.post('/teacher/tasks/', data),
  update: (id, data) => api.put(`/teacher/tasks/${id}`, data),
  delete: (id) => api.delete(`/teacher/tasks/${id}`),
  bulkCreate: (data) => api.post('/teacher/tasks/bulk', data),
}

// Notes API
export const notesApi = {
  getMyNotes: () => api.get('/notes/my'),
  saveMyNotes: (data) => api.post('/notes/my', data),
  getStudentNotes: (studentId) => api.get(`/notes/student/${studentId}`),
  saveStudentNotes: (studentId, data) => api.post(`/notes/student/${studentId}`, data),
  getTemplates: () => api.get('/notes/templates'),
  createTemplate: (data) => api.post('/notes/templates', data),
  updateTemplate: (id, data) => api.put(`/notes/templates/${id}`, data),
  deleteTemplate: (id) => api.delete(`/notes/templates/${id}`),
  importTemplates: (data) => api.post('/notes/templates/import', data),
  pushUpdate: (taskNumber, content) => api.post(`/notes/push-update/${taskNumber}`, null, { params: { content } }),
  pushGeneral: (content) => api.post('/notes/push-general', null, { params: { content } }),
}

// Lessons API
export const lessonsApi = {
  create: (data) => api.post('/lessons/', data),
  getAll: () => api.get('/lessons/'),
  getDetail: (id) => api.get(`/lessons/${id}`),
  update: (id, data) => api.put(`/lessons/${id}`, data),
  delete: (id) => api.delete(`/lessons/${id}`),
  addNote: (lessonId, data) => api.post(`/lessons/${lessonId}/notes`, data),
  deleteNote: (lessonId, noteId) => api.delete(`/lessons/${lessonId}/notes/${noteId}`),
  uploadAttachment: (lessonId, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post(`/lessons/${lessonId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
  },
  deleteAttachment: (lessonId, attachmentId) => api.delete(`/lessons/${lessonId}/attachments/${attachmentId}`),
  getMy: () => api.get('/lessons/my'),
  getMyDetail: (id) => api.get(`/lessons/my/${id}`),
  addMyNote: (lessonId, data) => api.post(`/lessons/${lessonId}/notes`, data),
  deleteMyNote: (lessonId, noteId) => api.delete(`/lessons/${lessonId}/notes/${noteId}`),
}

// Lint API
export const lintApi = {
  check: (code, filename) => api.post('/lint/check', { code, filename: filename || 'solution.py' }),
}

export default api
