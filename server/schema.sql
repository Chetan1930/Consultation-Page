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
