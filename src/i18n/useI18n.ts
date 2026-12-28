import { useSyncExternalStore } from 'react'
import type { MessageKey } from './fr'
import { translate, type Language } from './translate'

const STORAGE_KEY = 'language'
const listeners = new Set<() => void>()
let current: Language = readSaved()
document.documentElement.lang = current

function readSaved(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'fr'
  } catch {
    return 'fr' // Some private browsing modes block localStorage.
  }
}

function setLanguage(language: Language): void {
  current = language
  document.documentElement.lang = language
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // The choice still works until the page is closed.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Gives `t`, the function that returns a text in the current language. */
export function useI18n() {
  const language = useSyncExternalStore(subscribe, () => current)
  return {
    language,
    setLanguage,
    t: (key: MessageKey, values?: Record<string, string>) => translate(language, key, values),
  }
}
