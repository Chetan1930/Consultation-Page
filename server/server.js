import 'dotenv/config';

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import helmet from 'helmet';
import { Pool } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const PORT = Number(process.env.PORT || 3000);
const TIMEZONE = 'Asia/Kolkata';
const HOLD_MINUTES = Math.max(5, Number(process.env.BOOKING_HOLD_MINUTES || 15));
const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

if (!DATABASE_URL) throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure it.');
if (!ADMIN_TOKEN || ADMIN_TOKEN.length < 32) {
    throw new Error('ADMIN_TOKEN must be set to a random secret of at least 32 characters.');
}

const PLANS = {
    clarity: { name: '30-Min Clarity Call', amount: 999, duration: 30 },
    deepdive: { name: '60-Min Deep Dive Strategy', amount: 1999, duration: 60 }
};

const SLOTS = [
    { label: '11:00 AM', hour: 11, minute: 0 },
    { label: '12:30 PM', hour: 12, minute: 30 },
    { label: '04:00 PM', hour: 16, minute: 0 },
    { label: '05:30 PM', hour: 17, minute: 30 },
    { label: '07:30 PM', hour: 19, minute: 30 },
    { label: '09:00 PM', hour: 21, minute: 0 }
];

const TOPICS = new Set([
    'Money & Personal Finance',
    'Career & Breaking Autopilot',
    'Independent Thinking & Mindset',
    'Business / Content Strategy'
]);

const pool = new Pool({
    connectionString: DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' }
        : undefined
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            baseUri: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            formAction: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com'],
            imgSrc: ["'self'", 'data:', 'https://unavatar.io', 'https://docs.google.com', 'https://*.ytimg.com', 'https://i.ytimg.com'],
            connectSrc: ["'self'"]
        }
    },
    crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '32kb' }));

function getIstDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function addDays(dateIso, days) {
    const date = new Date(`${dateIso}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function getDateLabel(dateIso) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: TIMEZONE,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    }).formatToParts(new Date(`${dateIso}T12:00:00Z`));
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    return {
        dayName: values.weekday,
        dayNum: values.day,
        monthName: values.month,
        fullLabel: `${values.weekday}, ${values.day} ${values.month} ${values.year}`
    };
}

function getUpcomingDates() {
    const tomorrow = addDays(getIstDate(), 1);
    return Array.from({ length: 7 }, (_, index) => {
        const date = addDays(tomorrow, index);
        return { date, ...getDateLabel(date) };
    });
}

function cleanString(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value.replace(/\u0000/g, '').trim().slice(0, maxLength);
}

function isValidDate(date) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date);
}

function validateBooking(body) {
    const planKey = cleanString(body?.planKey, 20);
    const sessionDate = cleanString(body?.sessionDate, 10);
    const timeLabel = cleanString(body?.timeLabel, 20);
    const name = cleanString(body?.name, 120);
    const email = cleanString(body?.email, 254).toLowerCase();
    const phone = cleanString(body?.phone, 30);
    const topic = cleanString(body?.topic, 80);
    const context = cleanString(body?.context, 2000);
    const paymentReference = cleanString(body?.paymentReference, 80);

    const upcoming = getUpcomingDates().map(item => item.date);
    const validSlot = SLOTS.some(slot => slot.label === timeLabel);

    if (!PLANS[planKey]) throw new Error('Please select a valid session plan.');
    if (!isValidDate(sessionDate) || !upcoming.includes(sessionDate)) throw new Error('Please select a valid upcoming date.');
    if (!validSlot) throw new Error('Please select a valid available time slot.');
    if (name.length < 2) throw new Error('Please enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please enter a valid email address.');
    if (phone.length < 5) throw new Error('Please enter a valid phone number.');
    if (!TOPICS.has(topic)) throw new Error('Please select a valid topic.');
    if (context.length < 10) throw new Error('Please provide a little more context for the session.');
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{3,79}$/.test(paymentReference)) {
        throw new Error('Please enter the UPI transaction reference shown in your payment app.');
    }
    if (body?.paymentAcknowledged !== true) throw new Error('Payment acknowledgement is required.');

    return { planKey, sessionDate, timeLabel, name, email, phone, topic, context, paymentReference };
}

function createBookingId(sessionDate) {
    const datePart = sessionDate.replaceAll('-', '');
    const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `RM-${datePart}-${randomPart}`;
}

async function initialiseDatabase() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS bookings (
            id UUID PRIMARY KEY,
            booking_id TEXT NOT NULL UNIQUE,
            plan_key TEXT NOT NULL,
            session_date DATE NOT NULL,
            time_label TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            topic TEXT NOT NULL,
            context TEXT NOT NULL,
            payment_reference TEXT NOT NULL,
            payment_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
            status TEXT NOT NULL DEFAULT 'pending_verification'
                CHECK (status IN ('pending_verification', 'confirmed', 'rejected', 'expired')),
            admin_notes TEXT,
            expires_at TIMESTAMPTZ NOT NULL,
            verified_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_slot_idx
            ON bookings (session_date, time_label)
            WHERE status IN ('pending_verification', 'confirmed');
        CREATE INDEX IF NOT EXISTS bookings_status_created_idx
            ON bookings (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS bookings_session_date_idx
            ON bookings (session_date);
    `);
}

async function expireStaleBookings(client = pool) {
    await client.query(`
        UPDATE bookings
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'pending_verification' AND expires_at < NOW()
    `);
}

const rateBuckets = new Map();
function rateLimit({ windowMs, max }) {
    return (req, res, next) => {
        const key = `${req.ip}:${req.path}`;
        const now = Date.now();
        const current = rateBuckets.get(key);
        if (!current || now - current.startedAt >= windowMs) {
            rateBuckets.set(key, { startedAt: now, count: 1 });
            return next();
        }
        current.count += 1;
        if (current.count > max) {
            res.set('Retry-After', String(Math.ceil((windowMs - (now - current.startedAt)) / 1000)));
            return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
        }
        return next();
    };
}

setInterval(() => {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [key, bucket] of rateBuckets) {
        if (bucket.startedAt < cutoff) rateBuckets.delete(key);
    }
}, 15 * 60 * 1000).unref();

function requireAdmin(req, res, next) {
    const supplied = req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
    const expected = Buffer.from(ADMIN_TOKEN);
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
        return res.status(401).json({ error: 'Unauthorized.' });
    }
    return next();
}

app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true });
    } catch {
        res.status(503).json({ ok: false });
    }
});

app.get('/api/availability', rateLimit({ windowMs: 60_000, max: 60 }), async (req, res, next) => {
    try {
        await expireStaleBookings();
        const dates = getUpcomingDates();
        const start = dates[0].date;
        const end = dates[dates.length - 1].date;
        const result = await pool.query(`
            SELECT session_date::text AS session_date, time_label
            FROM bookings
            WHERE session_date BETWEEN $1 AND $2
              AND status IN ('pending_verification', 'confirmed')
        `, [start, end]);
        const taken = new Set(result.rows.map(row => `${row.session_date}:${row.time_label}`));

        res.json({
            timezone: TIMEZONE,
            holdMinutes: HOLD_MINUTES,
            dates: dates.map(date => ({
                ...date,
                slots: SLOTS.map(slot => ({
                    label: slot.label,
                    available: !taken.has(`${date.date}:${slot.label}`)
                }))
            }))
        });
    } catch (error) {
        next(error);
    }
});

app.post('/api/bookings', rateLimit({ windowMs: 10 * 60_000, max: 5 }), async (req, res, next) => {
    let booking;
    try {
        booking = validateBooking(req.body);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }

    let client;
    try {
        client = await pool.connect();
        await client.query('BEGIN');
        await expireStaleBookings(client);

        const bookingId = createBookingId(booking.sessionDate);
        const id = crypto.randomUUID();
        const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);
        await client.query(`
            INSERT INTO bookings (
                id, booking_id, plan_key, session_date, time_label, name, email, phone,
                topic, context, payment_reference, payment_acknowledged, status, expires_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, 'pending_verification', $12)
        `, [
            id, bookingId, booking.planKey, booking.sessionDate, booking.timeLabel,
            booking.name, booking.email, booking.phone, booking.topic, booking.context,
            booking.paymentReference, expiresAt
        ]);

        await client.query('COMMIT');
        return res.status(201).json({
            bookingId,
            status: 'pending_verification',
            expiresAt,
            message: 'Booking request received. Payment verification is pending.'
        });
    } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') {
            return res.status(409).json({ error: 'That time slot is no longer available.' });
        }
        return next(error);
    } finally {
        client?.release();
    }
});

app.get('/api/admin/bookings', requireAdmin, async (req, res, next) => {
    try {
        await expireStaleBookings();
        const status = typeof req.query.status === 'string' ? req.query.status : null;
        const result = await pool.query(`
            SELECT booking_id, plan_key, session_date, time_label, name, email, phone,
                   topic, context, payment_reference, status, admin_notes,
                   expires_at, verified_at, created_at, updated_at
            FROM bookings
            WHERE ($1::text IS NULL OR status = $1)
            ORDER BY created_at DESC
            LIMIT 200
        `, [status]);
        res.json({ bookings: result.rows });
    } catch (error) {
        next(error);
    }
});

app.patch('/api/admin/bookings/:bookingId/payment', requireAdmin, async (req, res, next) => {
    const requestedStatus = cleanString(req.body?.status, 20);
    const adminNotes = cleanString(req.body?.notes, 1000);
    const status = requestedStatus === 'verified' ? 'confirmed' : requestedStatus === 'rejected' ? 'rejected' : '';
    if (!status) return res.status(400).json({ error: 'Status must be verified or rejected.' });

    try {
        const result = await pool.query(`
            UPDATE bookings
            SET status = $1,
                admin_notes = $2,
                verified_at = CASE WHEN $1 = 'confirmed' THEN NOW() ELSE NULL END,
                expires_at = CASE WHEN $1 = 'confirmed' THEN NULL ELSE expires_at END,
                updated_at = NOW()
            WHERE booking_id = $3 AND status = 'pending_verification'
            RETURNING booking_id, status, verified_at, updated_at
        `, [status, adminNotes || null, req.params.bookingId]);
        if (!result.rowCount) return res.status(404).json({ error: 'Booking not found.' });
        res.json({ booking: result.rows[0] });
    } catch (error) {
        next(error);
    }
});

app.use(express.static(PUBLIC_DIR, {
    extensions: ['html'],
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0
}));

app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);
    res.status(500).json({ error: 'The server could not complete that request.' });
});

async function start() {
    await initialiseDatabase();
    const server = app.listen(PORT, () => {
        console.log(`Consultation booking server listening on port ${PORT}`);
    });

    const shutdown = async signal => {
        console.log(`${signal} received; shutting down.`);
        server.close(async () => {
            await pool.end();
            process.exit(0);
        });
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch(error => {
    console.error('Unable to start booking server:', error);
    process.exit(1);
});
