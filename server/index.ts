import 'dotenv/config'
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import jwt from 'jsonwebtoken'
import mongoose, { Schema, Types } from 'mongoose'

const app = express()
const port = Number(process.env.PORT || process.env.API_PORT || 3001)
const jwtSecret = process.env.JWT_SECRET ?? ''
const production = process.env.NODE_ENV === 'production'
const adminCookieName = 'aarovee_admin_session'
const memberCookieName = 'aarovee_member_session'
const groupPasswordKey = Buffer.from(process.env.GROUP_PASSWORD_ENCRYPTION_KEY ?? '', 'base64')
let databaseConnection: Promise<void> | null = null
let winnerScheduleWork: Promise<void> | null = null

if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required')
if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
if (groupPasswordKey.length !== 32) throw new Error('GROUP_PASSWORD_ENCRYPTION_KEY must be a base64-encoded 32-byte key')

const memberSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, trim: true, maxlength: 40, default: '' },
  sponsorMemberId: { type: Schema.Types.ObjectId, default: null },
  points: { type: Number, min: 0, default: 0, validate: Number.isInteger },
  pointsReachedAt: { type: Date, default: null },
  pointAwards: { type: [{ referralMemberId: { type: Schema.Types.ObjectId, required: true }, points: { type: Number, required: true, min: 1, max: 30 }, awardedAt: { type: Date, required: true, default: Date.now } }], default: [] },
  sponsorMemberNames: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
  isSystemMember: { type: Boolean, default: false },
  // Retained for compatibility with data written by the earlier sponsor-count version.
  sponsorMembers: { type: Number, min: 0, default: 0, validate: Number.isInteger },
}, { timestamps: true })

const groupWinnerSchema = new Schema({
  memberId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  monthNumber: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['published'], default: 'published', required: true },
  publishedAt: { type: Date, required: true },
}, { timestamps: true })

const winnerDraftSchema = new Schema({
  memberId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  monthNumber: { type: Number, required: true, min: 1 },
}, { _id: false })

const winnerSpinSchema = new Schema({
  spinId: { type: String, required: true },
  memberId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  monthNumber: { type: Number, required: true, min: 1 },
  startedAt: { type: Date, required: true },
  durationMs: { type: Number, required: true, min: 1000, max: 30000 },
}, { _id: false })

const winnerCorrectionSchema = new Schema({
  winnerId: { type: Schema.Types.ObjectId, required: true },
  fromMemberId: { type: Schema.Types.ObjectId, required: true },
  fromName: { type: String, required: true, trim: true, maxlength: 120 },
  toMemberId: { type: Schema.Types.ObjectId, required: true },
  toName: { type: String, required: true, trim: true, maxlength: 120 },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  correctedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  correctedAt: { type: Date, required: true },
}, { timestamps: true })

const groupSchema = new Schema({
  adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  amount: { type: Number, required: true, min: 0 },
  winningAmount: { type: Number, required: true, min: 0 },
  type: { type: String, required: true, trim: true, maxlength: 80 },
  startDate: { type: String, required: true },
  duration: { type: Number, required: true, min: 1, max: 120 },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  rules: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [] },
  status: { type: String, enum: ['Active', 'Upcoming', 'Completed'], default: 'Upcoming' },
  passwordIv: { type: String, select: false },
  passwordAuthTag: { type: String, select: false },
  passwordCiphertext: { type: String, select: false },
  passwordLookup: { type: String, unique: true, sparse: true, select: false },
  passwordVersion: { type: Number, default: 1 },
  members: { type: [memberSchema], default: [] },
  winnerDraft: { type: winnerDraftSchema, default: undefined },
  winnerScheduleAt: { type: Date, default: undefined },
  activeWinnerSpin: { type: winnerSpinSchema, default: undefined },
  winners: { type: [groupWinnerSchema], default: [] },
  winnerCorrections: { type: [winnerCorrectionSchema], default: [] },
}, { timestamps: true })

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'member'], default: 'member' },
}, { timestamps: true })

const Group = mongoose.model('BCGroup', groupSchema)
const User = mongoose.model('User', userSchema)

function recalculateReferralPoints(group: InstanceType<typeof Group>) {
  const awardsByMember = new Map<string, Array<{ referralMemberId: Types.ObjectId; points: number; awardedAt: Date }>>()
  for (const member of group.members) awardsByMember.set(member._id.toString(), [])

  for (const referral of group.members) {
    let ancestor = referral.sponsorMemberId ? group.members.id(referral.sponsorMemberId) : null
    const visited = new Set<string>()
    for (const points of [30, 20, 10]) {
      if (!ancestor || visited.has(ancestor._id.toString())) break
      const ancestorId = ancestor._id.toString()
      visited.add(ancestorId)
      awardsByMember.get(ancestorId)?.push({ referralMemberId: referral._id, points, awardedAt: referral.createdAt ?? new Date() })
      ancestor = ancestor.sponsorMemberId ? group.members.id(ancestor.sponsorMemberId) : null
    }
  }

  for (const member of group.members) {
    const awards = awardsByMember.get(member._id.toString()) ?? []
    member.pointAwards.splice(0, member.pointAwards.length)
    member.pointAwards.push(...awards)
    member.points = awards.reduce((total, award) => total + award.points, 0)
    member.pointsReachedAt = awards.reduce<Date | null>((latest, award) => !latest || award.awardedAt > latest ? award.awardedAt : latest, null)
  }
}

async function backfillReferralPoints() {
  const groups = await Group.find({})
  for (const group of groups) {
    let changed = false
    // Older records kept the relationship only as a referrer's list of referred member names.
    for (const member of group.members) {
      if (member.sponsorMemberId) continue
      const legacySponsor = group.members.find(candidate =>
        candidate._id.toString() !== member._id.toString() &&
        candidate.sponsorMemberNames.some(name => name.toLocaleLowerCase() === member.name.toLocaleLowerCase()),
      )
      if (legacySponsor) {
        member.sponsorMemberId = legacySponsor._id
        changed = true
      }
    }

    const previousTotals = group.members.map(member => member.points ?? 0)
    const previousAwards = group.members.map(member => (member.pointAwards ?? []).map(award => `${award.referralMemberId}:${award.points}:${award.awardedAt?.toISOString?.() ?? ''}`).join(','))
    const previousReachedAt = group.members.map(member => member.pointsReachedAt?.toISOString?.() ?? '')
    recalculateReferralPoints(group)
    changed ||= group.members.some((member, index) => previousTotals[index] !== member.points || previousAwards[index] !== member.pointAwards.map(award => `${award.referralMemberId}:${award.points}:${award.awardedAt?.toISOString?.() ?? ''}`).join(',') || previousReachedAt[index] !== (member.pointsReachedAt?.toISOString?.() ?? ''))
    if (changed) await group.save()
  }
}

async function initializeDatabase() {
  await mongoose.connect(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 10000 })
  const indexes = await Group.collection.indexes()
  const legacyTokenIndex = indexes.find(index =>
    index.name === 'token_1' && index.unique === true && index.key.token === 1,
  )
  if (legacyTokenIndex) await Group.collection.dropIndex('token_1')
  await Group.collection.updateMany(
    { $or: [{ token: { $exists: true } }, { invitationEnabled: { $exists: true } }] },
    { $unset: { token: '', invitationEnabled: '' } },
  )
  await backfillReferralPoints()

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const adminPassword = process.env.ADMIN_PASSWORD
  const adminName = process.env.ADMIN_NAME?.trim()
  if (adminEmail && adminPassword && adminName) {
    if (adminPassword.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters')
    const existing = await User.findOne({ email: adminEmail })
    if (!existing) {
      await User.create({ email: adminEmail, name: adminName, passwordHash: await bcrypt.hash(adminPassword, 12), role: 'admin' })
      console.info(`Created initial administrator ${adminEmail}`)
    }
  } else {
    console.warn('Initial admin not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD, and ADMIN_NAME to create one.')
  }
}

function connectToDatabase() {
  if (mongoose.connection.readyState === 1) return Promise.resolve()
  if (!databaseConnection) {
    databaseConnection = initializeDatabase().catch(error => {
      databaseConnection = null
      throw error
    })
  }
  return databaseConnection
}

type AuthRequest = Request & { auth?: { userId: string; role: string } }
function routeParam(req: Request, key: string) {
  const value = req.params[key]
  return Array.isArray(value) ? value[0] : value
}

app.disable('x-powered-by')
app.use(helmet())
app.use(cors({ origin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(origin => origin.trim()), credentials: true }))
app.use(cookieParser())
app.use(express.json({ limit: '100kb' }))
app.use('/api', (_req, _res, next) => {
  connectToDatabase().then(() => processWinnerSchedules()).then(() => next()).catch(next)
})

function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies[adminCookieName] as string | undefined
  if (!token) return res.status(401).json({ error: 'Authentication required' })
  try {
    const payload = jwt.verify(token, jwtSecret)
    if (typeof payload === 'string' || typeof payload.userId !== 'string' || typeof payload.role !== 'string') {
      return res.status(401).json({ error: 'Invalid session token' })
    }
    req.auth = { userId: payload.userId, role: payload.role }
    return next()
  } catch {
    return res.status(401).json({ error: 'Session expired; please sign in again' })
  }
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.auth?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' })
  return next()
}

function encryptGroupPassword(password: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', groupPasswordKey, iv)
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()])
  return {
    passwordIv: iv.toString('base64'),
    passwordAuthTag: cipher.getAuthTag().toString('base64'),
    passwordCiphertext: ciphertext.toString('base64'),
  }
}

function decryptGroupPassword(group: InstanceType<typeof Group>) {
  if (!group.passwordIv || !group.passwordAuthTag || !group.passwordCiphertext) return ''
  const decipher = createDecipheriv('aes-256-gcm', groupPasswordKey, Buffer.from(group.passwordIv, 'base64'))
  decipher.setAuthTag(Buffer.from(group.passwordAuthTag, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(group.passwordCiphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

function groupPasswordLookup(password: string) {
  const lookupKey = createHmac('sha256', groupPasswordKey).update('aarovee-group-password-index').digest()
  return createHmac('sha256', lookupKey).update(password, 'utf8').digest('hex')
}

async function matchesAdminPassword(password: string, adminId?: string) {
  const admin = await User.findOne({ ...(adminId ? { _id: adminId } : {}), role: 'admin' }).select('+passwordHash')
  return Boolean(admin && await bcrypt.compare(password, admin.passwordHash))
}

function validGroupInput(body: Record<string, unknown>) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const { name, amount, winningAmount, type, startDate, duration, description, groupPassword } = body
  const parsedDate = typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
    ? new Date(`${startDate}T00:00:00.000Z`)
    : null
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 120
    && Number.isFinite(Number(amount)) && Number(amount) >= 0
    && Number.isFinite(Number(winningAmount)) && Number(winningAmount) >= 0
    && typeof type === 'string' && type.trim().length > 0 && type.length <= 80
    && parsedDate !== null && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === startDate
    && Number.isInteger(Number(duration)) && Number(duration) > 0 && Number(duration) <= 120
    && typeof groupPassword === 'string' && groupPassword.length >= 6 && groupPassword.length <= 128
    && (description === undefined || (typeof description === 'string' && description.length <= 2000))
}

function groupFieldsFromInput(body: Record<string, unknown>): {
  name: string
  amount: number
  winningAmount: number
  type: string
  startDate: string
  duration: number
  description: string
} {
  return {
    name: body.name as string,
    amount: Number(body.amount),
    winningAmount: Number(body.winningAmount),
    type: body.type as string,
    startDate: body.startDate as string,
    duration: Number(body.duration),
    description: (body.description as string | undefined) ?? '',
  }
}

function groupDto(group: InstanceType<typeof Group>) {
  const start = new Date(`${group.startDate}T00:00:00.000Z`)
  const today = new Date()
  const startMonth = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)
  const endMonth = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + group.duration, 1)
  const currentMonth = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
  const status = currentMonth < startMonth ? 'Upcoming' : currentMonth >= endMonth ? 'Completed' : 'Active'
  const monthNumber = currentGroupMonthNumber(group)
  const winners = group.winners.map(winner => winnerDto(group, winner))
  const currentWinner = [...group.winners].filter(winner => winner.monthNumber === monthNumber).sort((a,b)=>b.publishedAt.getTime()-a.publishedAt.getTime())[0]
  const latestWinner = [...group.winners].sort((a,b)=>b.monthNumber-a.monthNumber || b.publishedAt.getTime()-a.publishedAt.getTime())[0]
  const winnerCorrections = group.winnerCorrections.map(correction => ({
    id: correction._id.toString(),
    winnerId: correction.winnerId.toString(),
    fromMemberId: correction.fromMemberId.toString(),
    fromName: correction.fromName,
    toMemberId: correction.toMemberId.toString(),
    toName: correction.toName,
    reason: correction.reason,
    correctedBy: correction.correctedBy.toString(),
    correctedAt: correction.correctedAt.toISOString(),
  }))
  const excludedMemberIds = [...new Set([
    ...group.winners.map(winner => winner.memberId.toString()),
    ...group.winnerCorrections.map(correction => correction.toMemberId.toString()),
  ])]
  return {
    id: group.id,
    name: group.name,
    amount: group.amount,
    winningAmount: group.winningAmount,
    type: group.type,
    startDate: group.startDate,
    duration: group.duration,
    currentMonthNumber: monthNumber,
    description: group.description,
    rules: Array.isArray(group.rules) ? group.rules : (group.rules ? String(group.rules).split('\n').filter(Boolean) : []),
    status,
    groupPassword: decryptGroupPassword(group),
    members: group.members.map(member => ({
      id: member._id.toString(),
      name: member.name,
      phone: member.phone,
      points: member.points ?? 0,
      pointsReachedAt: member.pointsReachedAt?.toISOString?.() ?? null,
      joinedAt: member.createdAt?.toISOString?.() ?? new Date(0).toISOString(),
      sponsorMemberId: member.sponsorMemberId?.toString() ?? null,
      sponsorMemberNames: member.sponsorMemberNames ?? [],
      isSystemMember: member.isSystemMember ?? false,
    })),
    winnerDraft: group.winnerDraft ? {
      memberId: group.winnerDraft.memberId.toString(),
      name: group.winnerDraft.name,
      monthNumber: group.winnerDraft.monthNumber,
    } : null,
    activeWinnerSpin: group.activeWinnerSpin ? {
      id: group.activeWinnerSpin.spinId,
      memberId: group.activeWinnerSpin.memberId.toString(),
      monthNumber: group.activeWinnerSpin.monthNumber,
      startedAt: group.activeWinnerSpin.startedAt.toISOString(),
      durationMs: group.activeWinnerSpin.durationMs,
    } : null,
    winnerScheduleAt: group.winnerScheduleAt?.toISOString() ?? null,
    winners,
    winnerCorrections,
    excludedMemberIds,
    currentWinner: currentWinner ? winnerDto(group, currentWinner) : null,
    latestWinner: latestWinner ? winnerDto(group, latestWinner) : null,
  }
}

function ensureAltraverseMember(group: InstanceType<typeof Group>) {
  let member = group.members.find(item => item.isSystemMember || item.name.toLocaleLowerCase() === 'altraverse')
  if (!member) {
    group.members.unshift({ name: 'Altraverse', phone: '', sponsorMemberId: null, points: 0, sponsorMemberNames: [], isSystemMember: true })
    return true
  }
  const changed = !member.isSystemMember || member.name !== 'Altraverse'
  member.name = 'Altraverse'
  member.isSystemMember = true
  return changed
}

function winnerDto(group: InstanceType<typeof Group>, winner: InstanceType<typeof Group>['winners'][number]) {
  const correction = [...group.winnerCorrections]
    .filter(item => item.winnerId.toString() === winner._id.toString())
    .sort((a,b)=>a.correctedAt.getTime()-b.correctedAt.getTime())
    .at(-1)
  return {
    id: winner._id.toString(),
    memberId: correction?.toMemberId.toString() ?? winner.memberId.toString(),
    name: correction?.toName ?? winner.name,
    originalMemberId: winner.memberId.toString(),
    originalName: winner.name,
    corrected: Boolean(correction),
    monthNumber: winner.monthNumber,
    status: winner.status,
    publishedAt: winner.publishedAt.toISOString(),
  }
}

function currentGroupMonthNumber(group: InstanceType<typeof Group>) {
  return groupMonthNumberAt(group, new Date())
}

function groupMonthNumberAt(group: InstanceType<typeof Group>, date: Date) {
  const start = new Date(`${group.startDate}T00:00:00.000Z`)
  const elapsed = (date.getUTCFullYear() - start.getUTCFullYear()) * 12 + date.getUTCMonth() - start.getUTCMonth() + 1
  return Math.max(1, Math.min(group.duration, elapsed))
}

function memberHasWon(group: InstanceType<typeof Group>, memberId: string) {
  return group.winners.some(winner => winner.memberId.toString() === memberId)
    || group.winnerCorrections.some(correction => correction.toMemberId.toString() === memberId)
}

async function finishWinnerSpin(group: InstanceType<typeof Group>) {
  const spin = group.activeWinnerSpin
  if (!spin || Date.now() < spin.startedAt.getTime() + spin.durationMs) return group
  const updated = await Group.findOneAndUpdate({
    _id: group._id,
    'activeWinnerSpin.spinId': spin.spinId,
  }, {
    $push: { winners: { memberId: spin.memberId, name: spin.name, monthNumber: spin.monthNumber, status: 'published', publishedAt: new Date() } },
    $unset: { activeWinnerSpin: 1, winnerDraft: 1 },
  }, { new: true, runValidators: true }).select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')
  if (updated) return updated
  const latest = await Group.findById(group._id).select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')
  return latest ?? group
}

async function processWinnerSchedules() {
  if (winnerScheduleWork) return winnerScheduleWork
  winnerScheduleWork = (async () => {
    const now = new Date()
    const due = await Group.find({ winnerScheduleAt: { $lte: now }, 'winnerDraft.memberId': { $exists: true }, activeWinnerSpin: { $exists: false } })
    await Promise.all(due.map(async group => {
      const draft = group.winnerDraft
      const scheduledAt = group.winnerScheduleAt
      if (!draft || !scheduledAt) return
      await Group.findOneAndUpdate({
        _id: group._id,
        'winnerDraft.memberId': draft.memberId,
        winnerScheduleAt: scheduledAt,
        activeWinnerSpin: { $exists: false },
      }, {
        $set: { activeWinnerSpin: {
          spinId: randomBytes(12).toString('hex'),
          memberId: draft.memberId,
          name: draft.name,
          monthNumber: draft.monthNumber,
          startedAt: scheduledAt,
          durationMs: 10000,
        } },
        $unset: { winnerDraft: 1, winnerScheduleAt: 1 },
      })
    }))

    const active = await Group.find({ 'activeWinnerSpin.startedAt': { $lte: new Date(Date.now() - 10000) } })
    await Promise.all(active.map(group => finishWinnerSpin(group)))
  })().finally(() => { winnerScheduleWork = null })
  return winnerScheduleWork
}

function publicGroupDto(group: InstanceType<typeof Group>) {
  const currentMonthNumber = currentGroupMonthNumber(group)
  const latestWinner = [...group.winners].filter(winner => winner.monthNumber === currentMonthNumber).sort((a,b)=>b.publishedAt.getTime()-a.publishedAt.getTime())[0]
  return {
    id: group.id,
    name: group.name,
    amount: group.amount,
    winningAmount: group.winningAmount,
    type: group.type,
    startDate: group.startDate,
    duration: group.duration,
    status: group.status,
    description: group.description,
    rules: Array.isArray(group.rules) ? group.rules : (group.rules ? String(group.rules).split('\n').filter(Boolean) : []),
    activeWinnerSpin: group.activeWinnerSpin ? {
      id: group.activeWinnerSpin.spinId,
      memberId: group.activeWinnerSpin.memberId.toString(),
      monthNumber: group.activeWinnerSpin.monthNumber,
      startedAt: group.activeWinnerSpin.startedAt.toISOString(),
      durationMs: group.activeWinnerSpin.durationMs,
    } : null,
    winnerScheduleAt: group.winnerScheduleAt?.toISOString() ?? null,
    memberCount: group.members.length,
    excludedMemberIds: [...new Set([
      ...group.winners.map(winner => winner.memberId.toString()),
      ...group.winnerCorrections.map(correction => correction.toMemberId.toString()),
    ])],
    latestWinner: latestWinner ? {
      name: winnerDto(group, latestWinner).name,
      monthNumber: latestWinner.monthNumber,
      publishedAt: latestWinner.publishedAt.toISOString(),
    } : null,
  }
}

async function ownedGroup(req: AuthRequest, res: Response) {
  const id = routeParam(req, 'id')
  if (!id || !Types.ObjectId.isValid(id)) {
    res.status(404).json({ error: 'Group not found' })
    return null
  }
  const group = await Group.findOne({ _id: id, adminId: req.auth?.userId })
    .select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')
  if (!group) res.status(404).json({ error: 'Group not found' })
  else if (ensureAltraverseMember(group)) await group.save()
  return group
}

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(adminCookieName, { httpOnly: true, secure: production, sameSite: 'strict', path: '/' })
  return res.status(204).end()
})

app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1
  return res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'unavailable' })
})

app.get('/api/auth/me', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  const user = await User.findById(req.auth?.userId)
  if (!user) return res.status(401).json({ error: 'Account no longer exists' })
  return res.json({ id: user.id, name: user.name, email: user.email, role: user.role })
})

app.get('/api/auth/session', async (req, res) => {
  const token = req.cookies[adminCookieName] as string | undefined
  if (!token) return res.json({ user: null })
  try {
    const payload = jwt.verify(token, jwtSecret)
    if (typeof payload === 'string' || payload.role !== 'admin' || typeof payload.userId !== 'string') {
      return res.json({ user: null })
    }
    const user = await User.findOne({ _id: payload.userId, role: 'admin' })
    return res.json({ user: user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null })
  } catch {
    return res.json({ user: null })
  }
})

function memberSession(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies[memberCookieName] as string | undefined
  if (!token) return res.status(401).json({ error: 'Member sign-in required' })
  try {
    const payload = jwt.verify(token, jwtSecret)
    if (typeof payload === 'string' || payload.role !== 'member' || typeof payload.groupId !== 'string' || typeof payload.passwordVersion !== 'number') {
      return res.status(401).json({ error: 'Invalid member session' })
    }
    res.locals.memberSession = { groupId: payload.groupId, passwordVersion: payload.passwordVersion }
    return next()
  } catch {
    return res.status(401).json({ error: 'Member session expired; please sign in again' })
  }
}

app.post('/api/member/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 }), async (req, res) => {
  const password = typeof req.body.password === 'string' ? req.body.password : ''
  if (!password || password.length > 128) return res.status(401).json({ error: 'Incorrect password' })
  const admin = await User.findOne({ role: 'admin' }).select('+passwordHash')
  if (admin && await bcrypt.compare(password, admin.passwordHash)) {
    const session = jwt.sign({ userId: admin.id, role: 'admin' }, jwtSecret, { expiresIn: '8h' })
    res.clearCookie(memberCookieName, { httpOnly: true, secure: production, sameSite: 'strict', path: '/' })
    res.cookie(adminCookieName, session, { httpOnly: true, secure: production, sameSite: 'strict', maxAge: 8 * 60 * 60 * 1000, path: '/' })
    return res.json({ signedIn: true, role: 'admin' })
  }
  if (password.length < 6) return res.status(401).json({ error: 'Incorrect password' })
  const group = await Group.findOne({ passwordLookup: groupPasswordLookup(password) })
  if (!group) return res.status(401).json({ error: 'Incorrect password' })
  const session = jwt.sign({ role: 'member', groupId: group.id, passwordVersion: group.passwordVersion }, jwtSecret, { expiresIn: '24h' })
  res.clearCookie(adminCookieName, { httpOnly: true, secure: production, sameSite: 'strict', path: '/' })
  res.cookie(memberCookieName, session, { httpOnly: true, secure: production, sameSite: 'strict', maxAge: 24 * 60 * 60 * 1000, path: '/' })
  return res.json({ signedIn: true, role: 'member' })
})

app.post('/api/member/logout', (_req, res) => {
  res.clearCookie(memberCookieName, { httpOnly: true, secure: production, sameSite: 'strict', path: '/' })
  return res.status(204).end()
})

app.get('/api/member/group', memberSession, async (_req, res) => {
  const session = res.locals.memberSession as { groupId: string; passwordVersion: number }
  let group = await Group.findById(session.groupId)
  if (!group || group.passwordVersion !== session.passwordVersion) return res.status(403).json({ error: 'Group password has changed; sign in again' })
  group = await finishWinnerSpin(group)
  if (ensureAltraverseMember(group)) await group.save()
  const publishedWinner = [...group.winners].filter(winner => winner.monthNumber === currentGroupMonthNumber(group)).sort((a,b)=>b.publishedAt.getTime()-a.publishedAt.getTime())[0]
  return res.json({
    ...publicGroupDto(group),
    latestWinner: publishedWinner ? winnerDto(group, publishedWinner) : null,
    members: group.members.map(item => ({ id: item._id.toString(), name: item.name, points: item.isSystemMember ? undefined : item.points ?? 0, pointsReachedAt: item.pointsReachedAt?.toISOString?.() ?? null, joinedAt: item.createdAt?.toISOString?.() ?? new Date(0).toISOString(), sponsorMemberId: item.sponsorMemberId?.toString() ?? null, sponsorMemberNames: item.sponsorMemberNames ?? [], isSystemMember: item.isSystemMember ?? false })),
  })
})

app.get('/api/member/session', async (req, res) => {
  const token = req.cookies[memberCookieName] as string | undefined
  if (!token) return res.json({ group: null })
  try {
    const payload = jwt.verify(token, jwtSecret)
    if (typeof payload === 'string' || payload.role !== 'member' || typeof payload.groupId !== 'string' || typeof payload.passwordVersion !== 'number') {
      return res.json({ group: null })
    }
    const group = await Group.findById(payload.groupId)
    if (!group || group.passwordVersion !== payload.passwordVersion) return res.json({ group: null })
    if (ensureAltraverseMember(group)) await group.save()
    return res.json({
      group: {
        ...publicGroupDto(group),
        latestWinner: (() => {
          const publishedWinner = [...group.winners].filter(winner => winner.monthNumber === currentGroupMonthNumber(group)).sort((a,b)=>b.publishedAt.getTime()-a.publishedAt.getTime())[0]
          return publishedWinner ? winnerDto(group, publishedWinner) : null
        })(),
        members: group.members.map(item => ({ id: item._id.toString(), name: item.name, points: item.isSystemMember ? undefined : item.points ?? 0, pointsReachedAt: item.pointsReachedAt?.toISOString?.() ?? null, joinedAt: item.createdAt?.toISOString?.() ?? new Date(0).toISOString(), sponsorMemberId: item.sponsorMemberId?.toString() ?? null, sponsorMemberNames: item.sponsorMemberNames ?? [], isSystemMember: item.isSystemMember ?? false })),
      },
    })
  } catch {
    return res.json({ group: null })
  }
})

app.use('/api', authenticate, requireAdmin)

app.put('/api/groups/:id/winner-draft', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  if (group.activeWinnerSpin) return res.status(409).json({ error: 'A live winner spin is already in progress' })
  const memberId = typeof req.body.memberId === 'string' ? req.body.memberId : ''
  if (!Types.ObjectId.isValid(memberId)) return res.status(400).json({ error: 'Select a valid group member' })
  const member = group.members.id(memberId)
  if (!member) return res.status(400).json({ error: 'Winner must belong to this group' })
  if (memberHasWon(group, memberId)) {
    return res.status(409).json({ error: 'This member has already won in this group' })
  }
  const monthNumber = currentGroupMonthNumber(group)
  if (group.winnerScheduleAt && groupMonthNumberAt(group, group.winnerScheduleAt) !== monthNumber) {
    return res.status(409).json({ error: 'The scheduled spin is for a different group month. Update the schedule first.' })
  }

  const updated = await Group.findOneAndUpdate({
    _id: group._id,
    adminId: req.auth?.userId,
    members: { $elemMatch: { _id: member._id } },
    'winners.memberId': { $ne: member._id },
    'winnerCorrections.toMemberId': { $ne: member._id },
  }, {
    $set: { winnerDraft: { memberId: member._id, name: member.name, monthNumber } },
  }, { new: true, runValidators: true })
    .select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')

  if (!updated) return res.status(409).json({ error: 'Winner eligibility changed. Refresh and choose an eligible member.' })
  return res.json(groupDto(updated))
})

app.put('/api/groups/:id/winner-schedule', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  if (group.activeWinnerSpin) return res.status(409).json({ error: 'A live winner spin is already in progress' })
  if (req.body.scheduledAt === null) {
    const updated = await Group.findOneAndUpdate({ _id: group._id, adminId: req.auth?.userId, activeWinnerSpin: { $exists: false } }, {
      $unset: { winnerScheduleAt: 1 },
    }, { new: true, runValidators: true }).select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')
    if (!updated) return res.status(409).json({ error: 'The group changed. Refresh and try again.' })
    return res.json(groupDto(updated))
  }
  const scheduledAtValue = typeof req.body.scheduledAt === 'string' ? req.body.scheduledAt : ''
  const scheduledAt = new Date(scheduledAtValue)
  if (!scheduledAtValue || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
    return res.status(400).json({ error: 'Choose a future date and time for the winner spin' })
  }
  if (groupMonthNumberAt(group, scheduledAt) !== currentGroupMonthNumber(group)) {
    return res.status(400).json({ error: 'Schedule the spin within the current group month' })
  }
  const updated = await Group.findOneAndUpdate({
    _id: group._id,
    adminId: req.auth?.userId,
    activeWinnerSpin: { $exists: false },
  }, { $set: { winnerScheduleAt: scheduledAt } }, { new: true, runValidators: true })
    .select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')
  if (!updated) return res.status(409).json({ error: 'The group changed. Refresh and schedule again.' })
  return res.json(groupDto(updated))
})

app.post('/api/groups/:id/winner-spin', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  if (group.activeWinnerSpin) return res.status(409).json({ error: 'A live winner spin is already in progress' })
  const draft = group.winnerDraft
  if (!draft?.memberId) return res.status(400).json({ error: 'Select a winner before starting the spin' })
  const memberId = draft.memberId.toString()
  const member = group.members.id(memberId)
  const monthNumber = currentGroupMonthNumber(group)
  if (!member) return res.status(409).json({ error: 'The selected member is no longer in this group' })
  if (draft.monthNumber !== monthNumber) return res.status(409).json({ error: 'This draft is for a different month. Choose the winner again.' })
  if (memberHasWon(group, memberId)) return res.status(409).json({ error: 'This member has already won in this group' })
  group.activeWinnerSpin = { spinId: randomBytes(12).toString('hex'), memberId: member._id, name: member.name, monthNumber, startedAt: new Date(), durationMs: 10000 }
  await group.save()
  return res.json(groupDto(group))
})

app.post('/api/groups/:id/winner-publish', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const spin = group.activeWinnerSpin
  if (!spin) {
    if (group.winners.some(winner => winner.monthNumber === currentGroupMonthNumber(group))) return res.json(groupDto(group))
    return res.status(400).json({ error: 'Start the live spin before publishing its winner' })
  }
  if (Date.now() < spin.startedAt.getTime() + spin.durationMs) return res.status(409).json({ error: 'The live spin is still in progress' })
  const completed = await finishWinnerSpin(group)
  return res.json(groupDto(completed))
})

app.post('/api/groups/:id/winner-correction', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const winnerId = typeof req.body.winnerId === 'string' ? req.body.winnerId : ''
  const replacementMemberId = typeof req.body.replacementMemberId === 'string' ? req.body.replacementMemberId : ''
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  if (!Types.ObjectId.isValid(winnerId)) return res.status(400).json({ error: 'Select a published winner to correct' })
  if (!Types.ObjectId.isValid(replacementMemberId)) return res.status(400).json({ error: 'Select a valid replacement member' })
  if (reason.length < 5 || reason.length > 500) return res.status(400).json({ error: 'Enter a correction reason between 5 and 500 characters' })

  const winner = group.winners.id(winnerId)
  if (!winner) return res.status(404).json({ error: 'Published winner not found in this group' })
  const replacement = group.members.id(replacementMemberId)
  if (!replacement) return res.status(400).json({ error: 'Replacement must belong to this group' })
  if (memberHasWon(group, replacementMemberId)) return res.status(409).json({ error: 'Replacement member has already won in this group' })

  const previousCorrection = [...group.winnerCorrections]
    .filter(item => item.winnerId.toString() === winner._id.toString())
    .sort((a,b)=>a.correctedAt.getTime()-b.correctedAt.getTime())
    .at(-1)
  const fromMemberId = previousCorrection?.toMemberId ?? winner.memberId
  const fromName = previousCorrection?.toName ?? winner.name
  const correctedAt = new Date()
  const updated = await Group.findOneAndUpdate({
    _id: group._id,
    adminId: req.auth?.userId,
    'winners._id': winner._id,
    members: { $elemMatch: { _id: replacement._id } },
    'winners.memberId': { $ne: replacement._id },
    'winnerCorrections.toMemberId': { $ne: replacement._id },
  }, {
    $push: { winnerCorrections: {
      winnerId: winner._id,
      fromMemberId,
      fromName,
      toMemberId: replacement._id,
      toName: replacement.name,
      reason,
      correctedBy: req.auth?.userId,
      correctedAt,
    } },
  }, { new: true, runValidators: true })
    .select('+passwordIv +passwordAuthTag +passwordCiphertext +passwordLookup')

  if (!updated) return res.status(409).json({ error: 'Winner history changed or replacement is no longer eligible. Refresh and try again.' })
  return res.json(groupDto(updated))
})

app.delete('/api/groups/:id/winners/:winnerId', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const winnerId = routeParam(req, 'winnerId')
  if (!Types.ObjectId.isValid(winnerId)) return res.status(400).json({ error: 'Select a valid winner to remove' })
  const winner = group.winners.id(winnerId)
  if (!winner) return res.status(404).json({ error: 'Winner not found in this group' })

  const affectedMemberIds = new Set([
    winner.memberId.toString(),
    ...group.winnerCorrections
      .filter(correction => correction.winnerId.toString() === winner._id.toString())
      .map(correction => correction.toMemberId.toString()),
  ])
  const correctionsToRemove = group.winnerCorrections.filter(
    correction => correction.winnerId.toString() === winner._id.toString(),
  )
  group.winners.pull(winner._id)
  for (const correction of correctionsToRemove) group.winnerCorrections.pull(correction._id)
  if (group.winnerDraft && affectedMemberIds.has(group.winnerDraft.memberId.toString())) group.winnerDraft = undefined
  await group.save()
  return res.json(groupDto(group))
})

app.post('/api/auth/change-password', async (req: AuthRequest, res) => {
  const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : ''
  const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : ''
  if (newPassword.length < 12 || newPassword.length > 128) {
    return res.status(400).json({ error: 'Choose a password between 12 and 128 characters' })
  }
  if (await Group.exists({ passwordLookup: groupPasswordLookup(newPassword) })) {
    return res.status(400).json({ error: 'Administrator password must not match a group password' })
  }
  const user = await User.findById(req.auth?.userId).select('+passwordHash')
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: 'Current password is incorrect' })
  }
  user.passwordHash = await bcrypt.hash(newPassword, 12)
  await user.save()
  res.clearCookie(adminCookieName, { httpOnly: true, secure: production, sameSite: 'strict', path: '/' })
  return res.status(204).end()
})

app.get('/api/groups', async (req: AuthRequest, res) => {
  const groups = await Group.find({ adminId: req.auth?.userId })
    .select('+passwordIv +passwordAuthTag +passwordCiphertext')
    .sort({ createdAt: -1 })
  const refreshed = []
  for (const group of groups) {
    if (ensureAltraverseMember(group)) await group.save()
    refreshed.push(await finishWinnerSpin(group))
  }
  return res.json(refreshed.map(groupDto))
})

app.post('/api/groups', async (req: AuthRequest, res) => {
  if (!validGroupInput(req.body)) return res.status(400).json({ error: 'Check the group details and try again' })
  const groupPassword = String(req.body.groupPassword)
  const groupFields = groupFieldsFromInput(req.body)
  if (await matchesAdminPassword(groupPassword, req.auth?.userId)) {
    return res.status(400).json({ error: 'Group password must be different from the administrator password' })
  }
  const group = await Group.create({
    ...groupFields,
    adminId: req.auth?.userId,
    passwordLookup: groupPasswordLookup(groupPassword),
    ...encryptGroupPassword(groupPassword),
    members: [{ name: 'Altraverse', phone: '', sponsorMemberId: null, points: 0, sponsorMemberNames: [], isSystemMember: true }],
  })
  return res.status(201).json(groupDto(group))
})

app.patch('/api/groups/:id', async (req: AuthRequest, res) => {
  if (!validGroupInput(req.body)) return res.status(400).json({ error: 'Check the group details and try again' })
  const group = await ownedGroup(req, res)
  if (!group) return
  const groupPassword = String(req.body.groupPassword)
  const groupFields = groupFieldsFromInput(req.body)
  if (await matchesAdminPassword(groupPassword, req.auth?.userId)) {
    return res.status(400).json({ error: 'Group password must be different from the administrator password' })
  }
  const nextLookup = groupPasswordLookup(groupPassword)
  if (group.passwordLookup !== nextLookup) {
    group.passwordVersion = (group.passwordVersion ?? 0) + 1
    group.passwordLookup = nextLookup
    Object.assign(group, encryptGroupPassword(groupPassword))
  }
  Object.assign(group, groupFields)
  await group.save()
  return res.json(groupDto(group))
})

app.delete('/api/groups/:id', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  await group.deleteOne()
  return res.status(204).end()
})

app.put('/api/groups/:id/rules', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  if (!Array.isArray(req.body.rules) || req.body.rules.length > 100 || req.body.rules.some((rule: unknown) => typeof rule !== 'string' || rule.trim().length > 1000)) {
    return res.status(400).json({ error: 'Add up to 100 rules, each up to 1,000 characters' })
  }
  group.rules = req.body.rules.map((rule: string) => rule.trim()).filter(Boolean)
  await group.save()
  return res.json(groupDto(group))
})

app.post('/api/groups/:id/members', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : ''
  const sponsorMemberId = typeof req.body.sponsorMemberId === 'string' ? req.body.sponsorMemberId : ''
  const sponsor = sponsorMemberId ? group.members.id(sponsorMemberId) : null
  if (name.toLocaleLowerCase() === 'altraverse') return res.status(409).json({ error: 'Altraverse is reserved as the default group member' })
  if (!name || name.length > 120 || phone.length > 40 || !sponsorMemberId || !sponsor) return res.status(400).json({ error: 'Enter valid member details and select who referred this member' })
  const newMember = group.members.create({ name, phone, sponsorMemberId: sponsor._id, points: 0, sponsorMemberNames: [] })
  group.members.push(newMember)
  if (!sponsor.sponsorMemberNames.some(sponsoredName => sponsoredName.toLocaleLowerCase() === name.toLocaleLowerCase())) sponsor.sponsorMemberNames.push(name)
  recalculateReferralPoints(group)
  await group.save()
  return res.status(201).json(groupDto(group))
})

app.patch('/api/groups/:id/members/:memberId', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const member = group.members.id(routeParam(req, 'memberId'))
  if (!member) return res.status(404).json({ error: 'Member not found' })
  if (member.isSystemMember) {
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : ''
    if (phone.length > 40) return res.status(400).json({ error: 'Enter a valid phone number' })
    member.name = 'Altraverse'
    member.phone = phone
    await group.save()
    return res.json(groupDto(group))
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : ''
  const sponsorMemberId = typeof req.body.sponsorMemberId === 'string' ? req.body.sponsorMemberId : ''
  const sponsor = sponsorMemberId ? group.members.id(sponsorMemberId) : null
  if (!name || name.toLocaleLowerCase() === 'altraverse' || name.length > 120 || phone.length > 40 || !sponsorMemberId || sponsorMemberId === member._id.toString() || !sponsor) return res.status(400).json({ error: 'Enter valid member details and select who referred this member' })
  const previousName = member.name
  for (const item of group.members) item.sponsorMemberNames = item.sponsorMemberNames.filter(sponsoredName => sponsoredName.toLocaleLowerCase() !== previousName.toLocaleLowerCase())
  member.name = name
  member.phone = phone
  member.sponsorMemberId = sponsor._id
  if (!sponsor.sponsorMemberNames.some(sponsoredName => sponsoredName.toLocaleLowerCase() === name.toLocaleLowerCase())) sponsor.sponsorMemberNames.push(name)
  recalculateReferralPoints(group)
  await group.save()
  return res.json(groupDto(group))
})

app.delete('/api/groups/:id/members/:memberId', async (req: AuthRequest, res) => {
  const group = await ownedGroup(req, res)
  if (!group) return
  const member = group.members.id(routeParam(req, 'memberId'))
  if (!member) return res.status(404).json({ error: 'Member not found' })
  if (member.isSystemMember) return res.status(403).json({ error: 'The default Altraverse member cannot be removed' })
  if (group.winnerDraft?.memberId.toString() === member._id.toString()) group.winnerDraft = undefined
  const removedName = member.name.toLocaleLowerCase()
  for (const item of group.members) {
    item.sponsorMemberNames = item.sponsorMemberNames.filter(sponsoredName => sponsoredName.toLocaleLowerCase() !== removedName)
    if (item.sponsorMemberId?.toString() === member._id.toString()) item.sponsorMemberId = null
  }
  member.deleteOne()
  recalculateReferralPoints(group)
  await group.save()
  return res.json(groupDto(group))
})

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found' }))

if (production && !process.env.VERCEL) {
  const webRoot = process.env.WEB_DIST_DIR || path.resolve(process.cwd(), 'dist')
  app.use(express.static(webRoot, { index: false, maxAge: '1y', immutable: true }))
  app.get('/{*path}', (_req, res, next) => {
    res.sendFile(path.join(webRoot, 'index.html'), error => {
      if (error) next(error)
    })
  })
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(`API request failed: ${err.name}`)
  if (err instanceof mongoose.Error.ValidationError || err.name === 'CastError') {
    return res.status(400).json({ error: 'The submitted data is invalid' })
  }
  if ('code' in err && err.code === 11000) {
    if ('keyPattern' in err && typeof err.keyPattern === 'object' && err.keyPattern !== null && 'passwordLookup' in err.keyPattern) {
      return res.status(409).json({ error: 'Choose a unique group password; that password is already assigned to another group' })
    }
    return res.status(409).json({ error: 'That value is already in use' })
  }
  return res.status(500).json({ error: 'An unexpected server error occurred' })
})

async function start() {
  await connectToDatabase()
  const scheduleTimer = setInterval(() => { void processWinnerSchedules().catch(error => console.error(`Winner schedule processing failed: ${error instanceof Error ? error.name : 'unknown error'}`)) }, 500)
  scheduleTimer.unref()
  const server = app.listen(port, () => console.info(`BC API listening on port ${port}`))
  const shutdown = () => {
    server.close(() => {
      mongoose.disconnect().finally(() => process.exit(0))
    })
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

if (!process.env.VERCEL) {
  start().catch(error => {
    console.error(`Unable to start BC API: ${error instanceof Error ? error.name : 'unknown error'}. Check the Atlas URI and network access settings.`)
    process.exitCode = 1
  })
}

export default app
