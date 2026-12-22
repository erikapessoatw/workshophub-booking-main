import prisma from '../lib/prisma'
import type { Registration } from '@prisma/client'

// Service-to-route transport type: the route maps 'confirmed' to 201 and
// 'waitlisted' to 202 without re-deciding anything.
export type RegistrationResult =
  | { kind: 'confirmed'; registration: Registration }
  | { kind: 'waitlisted'; registration: Registration; position: number }

// Prisma's filtered relation count arrives as `_count`; the API exposes it as a
// plain derived field so no consumer needs to know Prisma's envelope shape.
function withWaitlistedCount<T extends { _count?: { registrations: number } | null }>(
  session: T
): Omit<T, '_count'> & { waitlistedCount: number } {
  const { _count, ...rest } = session
  return { ...rest, waitlistedCount: _count?.registrations ?? 0 }
}

export async function getAllSessions() {
  const sessions = await prisma.trainingSession.findMany({
    orderBy: { date: 'asc' },
    include: {
      _count: { select: { registrations: { where: { status: 'waitlisted' } } } },
    },
  })
  return sessions.map(withWaitlistedCount)
}

export async function getSessionById(id: number) {
  const session = await prisma.trainingSession.findUnique({
    where: { id },
    include: {
      _count: { select: { registrations: { where: { status: 'waitlisted' } } } },
    },
  })
  return session ? withWaitlistedCount(session) : null
}

export async function createRegistration(
  sessionId: number,
  name: string,
  email: string
): Promise<RegistrationResult> {
  // Validate before any DB access so a rejected request never touches state.
  const trimmedName = typeof name === 'string' ? name.trim() : ''
  const trimmedEmail = typeof email === 'string' ? email.trim() : ''

  if (trimmedName === '' || trimmedEmail === '') {
    throw { status: 400, error: 'Name and email are required' }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    throw { status: 400, error: 'Invalid email format' }
  }

  // Existence pre-check: a missing session must be 404, never a capacity response.
  const session = await prisma.trainingSession.findUnique({ where: { id: sessionId } })
  if (!session) {
    throw { status: 404, error: 'Training session not found' }
  }

  // The conditional update is the fork: its affected-row count decides confirmed
  // vs waitlisted, so the counter can never exceed capacity and a full session
  // never bumps it. Everything below runs inside one transaction.
  return prisma.$transaction(async (tx) => {
    const updated = await tx.trainingSession.updateMany({
      where: { id: sessionId, registered: { lt: session.capacity } },
      data: { registered: { increment: 1 } },
    })

    if (updated.count > 0) {
      const registration = await tx.registration.create({
        data: {
          sessionId,
          name: trimmedName,
          email: trimmedEmail,
          status: 'confirmed',
        },
      })
      return { kind: 'confirmed', registration } as const
    }

    // Session exists but is full: waitlist the join without touching any session
    // row. Position is computed here (existing waitlisted rows + 1) and returned;
    // it is never persisted, so future promotions cannot leave gaps.
    const waitlistedCount = await tx.registration.count({
      where: { sessionId, status: 'waitlisted' },
    })
    const registration = await tx.registration.create({
      data: {
        sessionId,
        name: trimmedName,
        email: trimmedEmail,
        status: 'waitlisted',
      },
    })
    return { kind: 'waitlisted', registration, position: waitlistedCount + 1 } as const
  })
}
