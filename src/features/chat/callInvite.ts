/** Embedded in chat so peers can join the same in-portal Jitsi room. */
export const PORTAL_CALL_MARKER = '::portal-call::'

export function buildPortalCallInvite(roomKey: string, title: string): string {
  const safeKey = roomKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  return `${PORTAL_CALL_MARKER}${safeKey}${PORTAL_CALL_MARKER}\nVoice / video call started — ${title}. Tap Join call to enter.`
}

export function parsePortalCallRoomKey(body: string | null | undefined): string | null {
  if (!body) return null
  const match = body.match(/::portal-call::([a-zA-Z0-9_-]{1,64})::portal-call::/)
  return match?.[1] ?? null
}

export function jitsiRoomSrc(roomKey: string, displayName: string): string {
  const roomName = `sashacrush-${roomKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`
  return `https://meet.jit.si/${roomName}#userInfo.displayName="${encodeURIComponent(displayName)}"`
}
