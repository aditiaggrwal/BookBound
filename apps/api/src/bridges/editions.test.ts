import { describe, expect, it } from 'vitest'
import { editionsOf, sameBook } from '@bookbound/shared'

const moscow = { title: 'A Gentleman in Moscow', authors: ['Amor Towles'] }

describe('sameBook', () => {
  it('matches other editions of a book', () => {
    for (const title of ['A Gentleman in Moscow', 'Gentleman in Moscow: A Novel', 'A Gentleman in Moscow (Large Print)', 'A Gentleman in Moscow [Paperback]', 'A Gentleman in Moscow A Novel']) {
      expect(sameBook(moscow, { title, authors: ['Towles, Amor'] }), title).toBe(true)
    }
    expect(sameBook({ title: 'Pride & Prejudice', authors: ['Jane Austen'] }, { title: 'Pride and Prejudice', authors: ['Austen'] })).toBe(true)
    expect(sameBook({ title: 'The Hobbit', authors: ['J.R.R. Tolkien'] }, { title: 'The Hobbit', authors: ['J. R. R. Tolkien', 'Alan Lee'] })).toBe(true)
    expect(sameBook({ title: 'Chronicle', authors: ['Gabriel García Márquez'] }, { title: 'Chronicle', authors: ['Gabriel Garcia Marquez'] })).toBe(true)
  })

  it('goes by the title when a record has no author', () => {
    expect(sameBook(moscow, { title: 'A Gentleman in Moscow', authors: ['Unknown'] })).toBe(true)
  })

  it('keeps different books apart', () => {
    expect(sameBook(moscow, { title: 'The Lincoln Highway', authors: ['Amor Towles'] })).toBe(false)
    expect(sameBook({ title: 'Outlander', authors: ['Diana Gabaldon'] }, { title: 'Outlander', authors: ['Matt Keefe'] })).toBe(false)
    expect(sameBook({ title: '挪威的森林', authors: ['村上春树'] }, { title: '海边的卡夫卡', authors: ['村上春树'] })).toBe(false)
  })
})

describe('editionsOf', () => {
  it('finds a book among many, and nothing in an empty list', () => {
    const has = editionsOf([{ title: 'Circe', authors: ['Madeline Miller'] }, moscow])
    expect(has({ title: 'A Gentleman in Moscow', authors: ['Amor Towles'] })).toBe(true)
    expect(has({ title: 'Rules of Civility', authors: ['Amor Towles'] })).toBe(false)
    expect(editionsOf([])(moscow)).toBe(false)
  })
})
