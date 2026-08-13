import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const useAuthStore = create(
  persist(
    (set, get) => ({
      token: null,          // access token (для совместимости с существующим кодом)
      accessToken: null,    // явный access token
      refreshToken: null,   // refresh token (долгоживущий)
      user: null,
      isAuthenticated: false,

      setAuth: (accessToken, refreshToken, user) =>
        set({
          token: accessToken,
          accessToken,
          refreshToken,
          user,
          isAuthenticated: true,
        }),

      setTokens: (accessToken, refreshToken) =>
        set({
          token: accessToken,
          accessToken,
          refreshToken,
        }),

      logout: () =>
        set({
          token: null,
          accessToken: null,
          refreshToken: null,
          user: null,
          isAuthenticated: false,
        }),

      updateUser: (userData) =>
        set((state) => ({
          user: { ...state.user, ...userData },
        })),
    }),
    {
      name: 'auth-storage',
    }
  )
)

export const useTimerStore = create((set, get) => ({
  attemptId: null,
  seconds: 0,
  isRunning: false,
  intervalId: null,
  _initialized: false,

  startTimer: (attemptId, initialSeconds = 0) => {
    const state = get()

    // Уже запущен для той же попытки — не создаём дубликат
    if (state.intervalId && state.attemptId === attemptId) {
      return
    }

    // Очищаем старый интервал
    if (state.intervalId) {
      clearInterval(state.intervalId)
    }

    const intervalId = setInterval(() => {
      set((s) => ({ seconds: s.seconds + 1 }))
    }, 1000)

    set({ attemptId, seconds: initialSeconds, isRunning: true, intervalId, _initialized: true })
  },

  pauseTimer: () => {
    const { intervalId } = get()
    if (intervalId) {
      clearInterval(intervalId)
    }
    set({ isRunning: false, intervalId: null })
  },

  resumeTimer: () => {
    const state = get()
    if (state.intervalId) {
      clearInterval(state.intervalId)
    }

    const intervalId = setInterval(() => {
      set((s) => ({ seconds: s.seconds + 1 }))
    }, 1000)

    set({ isRunning: true, intervalId })
  },

  resetTimer: () => {
    const { intervalId } = get()
    if (intervalId) {
      clearInterval(intervalId)
    }
    set({ attemptId: null, seconds: 0, isRunning: false, intervalId: null, _initialized: false })
  },

  setSeconds: (seconds) => set({ seconds }),
}))
