/*
 * Email through Resend (https://resend.com). One account does both jobs:
 *   - the mailing list  (RESEND_AUDIENCE_ID)
 *   - sending purchase links (RESEND_FROM, e.g. "Beibei Libros <hola@yourdomain.com>")
 * Needs RESEND_API_KEY (starts with re_).
 */
const { isEmail } = require('./util');
const BASE = () => process.env.RESEND_API_BASE || 'https://api.resend.com';
const configured = () => Boolean(process.env.RESEND_API_KEY);

// No public marketing or unrestricted mail while the collection is held.
function simulatedMail() {
  try {
    return ['localhost', '127.0.0.1', 'mail.invalid'].includes(new URL(BASE()).hostname);
  } catch {
    return false;
  }
}
function testRecipient() {
  return (process.env.LIBROS_TEST_RECIPIENT || '').trim().toLowerCase();
}
function permittedRecipient(to) {
  if (simulatedMail()) return true;
  const recipient = testRecipient();
  return (
    process.env.LIBROS_TEST_MAIL === 'true' &&
    process.env.LIBROS_COMMERCE === 'test' &&
    process.env.VERCEL_ENV !== 'production' &&
    isEmail(recipient) &&
    !/[,;<>]/.test(recipient) &&
    (!to || to === recipient)
  );
}

async function resend(path, payload, extraHeaders = {}) {
  const res = await fetch(BASE() + path, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Resend error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Add a parent to the mailing list. */
function addContact(email, firstName) {
  if (!simulatedMail()) throw new Error('Audience changes disabled');
  return resend(`/audiences/${process.env.RESEND_AUDIENCE_ID}/contacts`, {
    email,
    first_name: firstName || undefined,
    unsubscribed: false,
  });
}

/**
 * Send one email. `key` stops the same email being sent twice.
 * `inHours` (optional) asks Resend to deliver it later instead of now.
 */
function sendEmail({ to, subject, html, key, inHours }) {
  if (!isEmail(to) || !permittedRecipient(to)) throw new Error('Recipient disabled');
  const payload = { from: process.env.RESEND_FROM, to: [to], subject, html };
  if (inHours) payload.scheduled_at = new Date(Date.now() + inHours * 3600 * 1000).toISOString();
  return resend('/emails', payload, key ? { 'Idempotency-Key': key } : {});
}

const canSend = () => configured() && Boolean(process.env.RESEND_FROM);
const canSubscribe = () => simulatedMail() && configured() && Boolean(process.env.RESEND_AUDIENCE_ID);

module.exports = {
  simulatedMail,
  testRecipient,
  permittedRecipient,
  addContact,
  sendEmail,
  canSend,
  canSubscribe,
};
