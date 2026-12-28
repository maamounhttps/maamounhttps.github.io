import { APP_NAME } from '../config'
import { en } from './en'
import { fr, type MessageKey, type Messages } from './fr'

export type Language = 'fr' | 'en'

export const messages: Record<Language, Messages> = { fr, en }

/** Finds a text and replaces {name} with the given values. {app} is always the site name. */
export function translate(
  language: Language,
  key: MessageKey,
  values: Record<string, string> = {},
): string {
  const all: Record<string, string> = { app: APP_NAME, ...values }
  return messages[language][key].replace(/\{(\w+)\}/g, (whole, name: string) => all[name] ?? whole)
}
