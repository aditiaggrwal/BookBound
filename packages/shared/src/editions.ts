import { authorListed, normalizeAuthor, normalizeTitle } from './text'

export type Titled = { title: string; authors: string[] }

// The catalog can hold several records of one book (a hardback, a large print, a film tie-in), each with its own
// id. For a reader they are the same book, so they are compared by title and author.
export function editionTitle(title: string): string {
  const bare = title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/&/g, ' and ')
  const key = (normalizeTitle(bare) || normalizeTitle(title)).replace(/(?<=\S) a novel$/, '')
  // A title in another script has no Latin letters to compare, so it is matched as written.
  return key || title.trim().toLowerCase()
}

function surname(author: string): string {
  const [last, first] = author.split(',')
  const parts = nameParts(first === undefined ? author : (last ?? ''))
  while (parts.length > 1 && /^(jr|sr|ii|iii|iv|phd|md)$/.test(parts[parts.length - 1] ?? '')) parts.pop()
  return parts[parts.length - 1] ?? ''
}

function nameParts(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

const known = (authors: string[]) => authors.filter((author) => author.trim() && author.trim().toLowerCase() !== 'unknown')

// Authors are often spelled another way ("J.R.R.", "J. R. R.", "Tolkien, J. R. R."), so a shared surname is
// enough once the titles match. A record with no known author goes by its title.
function shareAuthor(left: string[], right: string[]): boolean {
  const a = known(left)
  const b = known(right)
  if (a.length === 0 || b.length === 0) return true
  return a.some((one) =>
    b.some((other) => {
      if (one.trim().toLowerCase() === other.trim().toLowerCase()) return true
      const name = surname(one)
      if (name.length > 1 && name === surname(other)) return true
      const key = normalizeAuthor(one)
      return key !== '' && (key === normalizeAuthor(other) || authorListed(one, other) || authorListed(other, one))
    }),
  )
}

export function sameBook(left: Titled, right: Titled): boolean {
  return editionTitle(left.title) === editionTitle(right.title) && shareAuthor(left.authors, right.authors)
}

/** Answers whether a book is one of these, counting other editions of them. */
export function editionsOf(books: Titled[]): (book: Titled) => boolean {
  const byTitle = new Map<string, string[][]>()
  for (const book of books) {
    const key = editionTitle(book.title)
    byTitle.set(key, [...(byTitle.get(key) ?? []), book.authors])
  }
  return (book) => byTitle.get(editionTitle(book.title))?.some((authors) => shareAuthor(authors, book.authors)) ?? false
}
