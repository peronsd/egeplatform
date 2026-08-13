import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

export function formatTime(seconds) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60

  const parts = []
  if (hours > 0) parts.push(`${hours}ч`)
  if (minutes > 0) parts.push(`${minutes}м`)
  if (secs > 0 || parts.length === 0) parts.push(`${secs}с`)

  return parts.join(' ')
}

export function formatDate(date) {
  return new Date(date).toLocaleDateString('ru-RU', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function convertPrimaryToSecondary(primaryScore) {
  const table = {
    0: 0, 1: 7, 2: 14, 3: 20, 4: 27, 5: 34,
    6: 40, 7: 43, 8: 46, 9: 48, 10: 51,
    11: 54, 12: 56, 13: 59, 14: 62, 15: 64,
    16: 67, 17: 70, 18: 72, 19: 75, 20: 78,
    21: 80, 22: 83, 23: 85, 24: 88, 25: 90,
    26: 93, 27: 95, 28: 98, 29: 100,
  }
  return table[primaryScore] || 0
}
