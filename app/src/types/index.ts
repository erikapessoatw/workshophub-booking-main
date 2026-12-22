export interface TrainingSession {
  id: number
  title: string
  description: string
  date: string
  capacity: number
  registered: number
  location: string
  deliveryMode: string
  status: string
  createdAt: string
  updatedAt: string
  // Derived on read by the API: number of waitlisted registrations for this session.
  waitlistedCount: number
}

export interface Registration {
  id: number
  sessionId: number
  name: string
  email: string
  status: string
  createdAt: string
}

export interface WaitlistedRegistration extends Registration {
  position: number
}
