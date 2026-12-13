# Rational Mishra Consultation Booking

This is a production-oriented booking application with a separated frontend and an Express/PostgreSQL backend.

## Local setup

1. Create a PostgreSQL database.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` and a random `ADMIN_TOKEN` of at least 32 characters.
3. Install dependencies and start the server:

```bash
npm install
npm start
```

The server creates the required tables and indexes on startup. It serves the frontend at `http://localhost:3000`.

## Booking and payment flow

The backend is the source of truth for availability. A booking request locks a slot for `BOOKING_HOLD_MINUTES` and stores the supplied UPI transaction reference as `pending_verification`.

The supplied QR is a static UPI QR image, so the application does not claim that a checkbox proves payment. An administrator must verify the transaction reference before confirming the booking. Use the protected admin endpoints with:

```text
Authorization: Bearer <ADMIN_TOKEN>
```

List pending bookings:

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  http://localhost:3000/api/admin/bookings?status=pending_verification
```

Confirm or reject a payment:

```bash
curl -X PATCH \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"verified","notes":"UTR checked against bank statement"}' \
  http://localhost:3000/api/admin/bookings/RM-YYYYMMDD-XXXXXXXX/payment
```

For automatic payment confirmation, replace the manual admin action with a payment provider checkout and a signed webhook. Do not trust a browser-only payment flag or expose provider secrets in `public/`.

## Production checklist

- Use managed PostgreSQL with encrypted connections and backups.
- Set a strong unique `ADMIN_TOKEN` through the hosting provider's secret manager.
- Put the app behind HTTPS and a reverse proxy or managed platform.
- Add transactional email/WhatsApp and Google Calendar/Meet integrations after payment verification.
- Configure monitoring, log retention, rate-limit storage shared across instances, and a payment-provider webhook before accepting automated high-volume bookings.
