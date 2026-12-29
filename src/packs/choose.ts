import { DOC_TYPES, type DocType } from '../library/types'
import type { PackDocument, SavedPack } from './db'

/** The documents of these types and of this year ("" for every year), in the order of the folders. */
export function chooseDocuments(documents: PackDocument[], types: DocType[], year: string) {
  return documents
    .filter((doc) => types.includes(doc.type) && (year === '' || doc.academic_year === year))
    .sort((a, b) => DOC_TYPES.indexOf(a.type) - DOC_TYPES.indexOf(b.type))
}

export const totalSize = (documents: PackDocument[]) =>
  documents.reduce((sum, doc) => sum + doc.file_size, 0)

/** What must still be downloaded. */
export const missingFrom = (pack: Pick<SavedPack, 'documents' | 'saved'>) =>
  pack.documents.filter((doc) => !pack.saved.includes(doc.file_path))
