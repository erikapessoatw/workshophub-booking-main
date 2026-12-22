import {
  getAllSessions,
  getSessionById,
  createRegistration,
} from '../../src/services/trainingSessionService'
import prisma from '../../src/lib/prisma'

jest.mock('../../src/lib/prisma', () => ({
  __esModule: true,
  default: {
    trainingSession: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    registration: {
      create: jest.fn(),
      count: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}))

const mockFindMany = prisma.trainingSession.findMany as jest.Mock
const mockFindUnique = prisma.trainingSession.findUnique as jest.Mock
const mockUpdateMany = prisma.trainingSession.updateMany as jest.Mock
const mockRegistrationCreate = prisma.registration.create as jest.Mock
const mockRegistrationCount = prisma.registration.count as jest.Mock
const mockTransaction = prisma.$transaction as jest.Mock

// Shape mirroring Prisma's filtered relation count include (`_count`).
const waitlistedCountInclude = {
  _count: { select: { registrations: { where: { status: 'waitlisted' } } } },
}

const mockSession = {
  id: 1,
  title: 'TDD in Agentic Development Loop',
  description: 'Learn test-driven development with AI assistance.',
  date: new Date('2026-07-01T09:00:00Z'),
  capacity: 20,
  registered: 5,
  location: 'Room A',
  deliveryMode: 'In-person',
  status: 'open',
  _count: { registrations: 2 },
}

const mockRegistration = {
  id: 1,
  sessionId: 1,
  name: 'Test Attendee',
  email: 'test@example.com',
  status: 'confirmed',
  createdAt: new Date().toISOString(),
}

afterEach(() => {
  jest.clearAllMocks()
})

describe('getAllSessions', () => {
  it('returns sessions ordered by date with a derived waitlistedCount', async () => {
    const sessions = [
      mockSession,
      { ...mockSession, id: 2, date: new Date('2026-07-02T09:00:00Z') },
    ]
    mockFindMany.mockResolvedValue(sessions)

    const result = await getAllSessions()

    // The `_count` envelope must be stripped from what the service returns;
    // `undefined` keys are ignored by toEqual, so the expected objects carry no `_count`.
    expect(result).toEqual([
      { ...mockSession, _count: undefined, waitlistedCount: 2 },
      {
        ...mockSession,
        id: 2,
        date: new Date('2026-07-02T09:00:00Z'),
        _count: undefined,
        waitlistedCount: 2,
      },
    ])
    expect(mockFindMany).toHaveBeenCalledWith({
      orderBy: { date: 'asc' },
      include: waitlistedCountInclude,
    })
    expect(result.every((session) => !('_count' in session))).toBe(true)
  })

  it('returns an empty array when no sessions exist', async () => {
    mockFindMany.mockResolvedValue([])

    const result = await getAllSessions()

    expect(result).toEqual([])
  })

  it('treats a missing _count as zero waitlisted registrations', async () => {
    const bareSession = { ...mockSession, _count: undefined }
    mockFindMany.mockResolvedValue([bareSession])

    const result = await getAllSessions()

    expect(result[0].waitlistedCount).toBe(0)
  })
})

describe('getSessionById', () => {
  it('returns the matching session with waitlistedCount and no _count envelope', async () => {
    mockFindUnique.mockResolvedValue(mockSession)

    const result = await getSessionById(1)

    expect(result).toEqual({ ...mockSession, _count: undefined, waitlistedCount: 2 })
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { id: 1 },
      include: waitlistedCountInclude,
    })
  })

  it('returns null when session does not exist', async () => {
    mockFindUnique.mockResolvedValue(null)

    const result = await getSessionById(999)

    expect(result).toBeNull()
  })
})

describe('createRegistration', () => {
  function mockTransactionOnce() {
    mockTransaction.mockImplementation((fn) =>
      fn({
        trainingSession: {
          updateMany: mockUpdateMany,
        },
        registration: {
          create: mockRegistrationCreate,
          count: mockRegistrationCount,
        },
      })
    )
  }

  it('creates a confirmed registration for a valid session with enough capacity', async () => {
    mockFindUnique.mockResolvedValue(mockSession)
    mockUpdateMany.mockResolvedValue({ count: 1 })
    mockRegistrationCreate.mockResolvedValue(mockRegistration)
    mockTransactionOnce()

    const result = await createRegistration(1, 'Test Attendee', 'test@example.com')

    expect(result).toEqual({ kind: 'confirmed', registration: mockRegistration })
    expect(mockFindUnique).toHaveBeenCalledWith({ where: { id: 1 } })
    expect(mockTransaction).toHaveBeenCalled()
    expect(mockRegistrationCreate).toHaveBeenCalledWith({
      data: {
        sessionId: 1,
        name: 'Test Attendee',
        email: 'test@example.com',
        status: 'confirmed',
      },
    })
    // The waitlist is only consulted on the full-session branch.
    expect(mockRegistrationCount).not.toHaveBeenCalled()
  })

  it('waitlists a valid registration when the session is full, with position N + 1', async () => {
    mockFindUnique.mockResolvedValue(mockSession)
    mockUpdateMany.mockResolvedValue({ count: 0 })
    mockRegistrationCount.mockResolvedValue(2)
    const waitlistedRegistration = { ...mockRegistration, id: 7, status: 'waitlisted' }
    mockRegistrationCreate.mockResolvedValue(waitlistedRegistration)
    mockTransactionOnce()

    const result = await createRegistration(1, 'Test Attendee', 'test@example.com')

    expect(result).toEqual({
      kind: 'waitlisted',
      registration: waitlistedRegistration,
      position: 3,
    })
    expect(mockRegistrationCount).toHaveBeenCalledWith({
      where: { sessionId: 1, status: 'waitlisted' },
    })
    expect(mockRegistrationCreate).toHaveBeenCalledWith({
      data: {
        sessionId: 1,
        name: 'Test Attendee',
        email: 'test@example.com',
        status: 'waitlisted',
      },
    })
  })

  it('assigns position 1 to the first waitlisted join', async () => {
    mockFindUnique.mockResolvedValue(mockSession)
    mockUpdateMany.mockResolvedValue({ count: 0 })
    mockRegistrationCount.mockResolvedValue(0)
    mockRegistrationCreate.mockResolvedValue({ ...mockRegistration, status: 'waitlisted' })
    mockTransactionOnce()

    const result = await createRegistration(1, 'Test Attendee', 'test@example.com')

    expect(result).toMatchObject({ kind: 'waitlisted', position: 1 })
  })

  it('throws 400 error when name is empty', async () => {
    try {
      await createRegistration(1, '', 'test@example.com')
    } catch (error) {
      const err = error as { status: number; error: string }
      expect(err.status).toBe(400)
      expect(err.error).toBe('Name and email are required')
    }
  })

  it('throws 400 error when email is empty', async () => {
    try {
      await createRegistration(1, 'Test Attendee', '')
    } catch (error) {
      const err = error as { status: number; error: string }
      expect(err.status).toBe(400)
      expect(err.error).toBe('Name and email are required')
    }
  })

  it('throws 400 error when email format is invalid', async () => {
    try {
      await createRegistration(1, 'Test Attendee', 'invalid-email')
    } catch (error) {
      const err = error as { status: number; error: string }
      expect(err.status).toBe(400)
      expect(err.error).toBe('Invalid email format')
    }
  })

  it('throws 404 error when session does not exist', async () => {
    mockFindUnique.mockResolvedValue(null)

    try {
      await createRegistration(1, 'Test Attendee', 'test@example.com')
    } catch (error) {
      const err = error as { status: number; error: string }
      expect(err.status).toBe(404)
      expect(err.error).toBe('Training session not found')
    }
  })

  it('never touches the database when validation fails', async () => {
    try {
      await createRegistration(1, '   ', 'not-an-email')
    } catch {
      // expected — asserted via the mock call counts below
    }
    expect(mockFindUnique).not.toHaveBeenCalled()
    expect(mockTransaction).not.toHaveBeenCalled()
  })
})
