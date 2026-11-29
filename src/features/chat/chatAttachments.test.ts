import { describe, expect, it } from 'vitest'
import {
  chatAttachmentKind,
  chatAttachmentLimitBytes,
  validateChatAttachment,
  voiceNoteFileName,
} from '@/features/chat/chatAttachments'

describe('chatAttachments', () => {
  it('classifies mime kinds', () => {
    expect(chatAttachmentKind('image/jpeg')).toBe('image')
    expect(chatAttachmentKind('audio/webm')).toBe('audio')
    expect(chatAttachmentKind('application/pdf')).toBe('document')
    expect(chatAttachmentKind('application/zip')).toBe('other')
  })

  it('enforces per-kind size limits', () => {
    expect(chatAttachmentLimitBytes('image')).toBe(5 * 1024 * 1024)
    expect(chatAttachmentLimitBytes('audio')).toBe(5 * 1024 * 1024)
    expect(chatAttachmentLimitBytes('document')).toBe(10 * 1024 * 1024)
  })

  it('rejects empty or oversized files', () => {
    expect(validateChatAttachment(new File([], 'empty.png', { type: 'image/png' }))).toMatch(
      /empty/i,
    )
    const hugePhoto = new File([new Uint8Array(6 * 1024 * 1024)], 'big.png', {
      type: 'image/png',
    })
    expect(validateChatAttachment(hugePhoto)).toMatch(/Photos must be/i)
  })

  it('accepts gallery images, docs, and voice notes', () => {
    expect(
      validateChatAttachment(new File([new Uint8Array(8)], 'shot.jpg', { type: 'image/jpeg' })),
    ).toBeNull()
    expect(
      validateChatAttachment(
        new File([new Uint8Array(8)], 'brief.pdf', { type: 'application/pdf' }),
      ),
    ).toBeNull()
    expect(
      validateChatAttachment(
        new File([new Uint8Array(8)], 'voice.webm', { type: 'audio/webm' }),
      ),
    ).toBeNull()
  })

  it('names voice files from mime', () => {
    expect(voiceNoteFileName('audio/webm')).toMatch(/\.webm$/)
    expect(voiceNoteFileName('audio/ogg;codecs=opus')).toMatch(/\.ogg$/)
    expect(voiceNoteFileName('audio/mp4')).toMatch(/\.m4a$/)
  })
})
