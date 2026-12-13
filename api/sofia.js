/*
 * POST /api/sofia   { "slug": "el-oso", "message": "el oso", "turn": 1, "t": "..." }
 * Book-aware "Talk with Sofia" AI Spanish companion.
 * Allows 2 free demo turns per book, then requires Club + Sofia AI (or School Licence).
 */
const { getBook, hasSofiaAccess, CLUB_SOFIA_ID, sofiaEnabled } = require('./_lib/catalog');
const { configured: stripeConfigured, membershipActive } = require('./_lib/stripe');
const { send, body, readToken } = require('./_lib/util');

function fallbackCoachReply(book, message, turn) {
  const words = book.vocab.map((v) => v.es);
  const low = String(message || '').toLowerCase();
  const matched = book.vocab.find((v) => low.includes(v.es.toLowerCase()));
  if (matched) {
    const next = book.vocab[(book.vocab.indexOf(matched) + 1) % book.vocab.length];
    return `¡Excelente! Dijiste «${matched.es}» (${matched.en}). Ahora dime: ¿puedes decir «${next.es}»?`;
  }
  const pick = words[(Math.max(1, turn) - 1) % words.length];
  const pickObj = book.vocab.find((v) => v.es === pick) || book.vocab[0];
  return `¡Hola! Soy Sofía. En «${book.title}» aprendimos «${pickObj.es}» (${pickObj.en}). ¿Lo repites conmigo: «${pickObj.es}»?`;
}

async function askUpstreamSofia(book, message, history) {
  const vocabList = book.vocab.map((v) => `${v.es} (${v.en})`).join(', ');
  const sys = `You are Maestra Sofía, a warm, playful bilingual Montessori Spanish preschool teacher (ages 2-6).
You are practicing ONLY the book "${book.title}" (${book.titleEn}).
Target vocabulary: ${vocabList}.
Rules:
- Reply in 1 to 2 very short, joyful sentences in simple Mexican Spanish, with at most a tiny English gloss in parentheses.
- Never ask for personal information (name, age, school, location).
- Stay strictly on this book's topic and 6 vocabulary words.`;

  if (process.env.TUTTI_SOPHIA_URL) {
    const base = process.env.TUTTI_SOPHIA_URL.replace(/\/+$/, '');
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        systemPrompt: sys,
        bookContext: { slug: book.slug, title: book.title, vocab: book.vocab },
      }),
    });
    if (resp.ok) {
      const json = await resp.json().catch(() => null);
      if (json && (json.reply || json.message || json.response)) {
        return String(json.reply || json.message || json.response).trim();
      }
    }
  }

  if (process.env.ANTHROPIC_API_KEY) {
    const msgs = Array.isArray(history)
      ? history.slice(-4).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 200) }))
      : [];
    msgs.push({ role: 'user', content: String(message || 'Hola').slice(0, 200) });
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        max_tokens: 140,
        system: sys,
        messages: msgs,
      }),
    });
    if (resp.ok) {
      const json = await resp.json().catch(() => null);
      const txt = json && json.content && json.content[0] && json.content[0].text;
      if (txt) return String(txt).trim();
    }
  }

  return null;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  if (!sofiaEnabled) return send(res, 403, { error: 'Coaching is not available.' });
  const data = body(req);
  const book = getBook(String(data.slug || ''));
  if (!book) return send(res, 404, { error: 'Unknown book' });

  const turn = Math.max(1, Number(data.turn || 1));
  const message = String(data.message || '').trim().slice(0, 240);

  if (turn > 2) {
    const access = readToken(String(data.t || ''));
    let allowed = Boolean(access && hasSofiaAccess(access.products));
    if (allowed && stripeConfigured()) {
      allowed = await membershipActive(access.subscription);
    }
    if (!allowed) {
      return send(res, 200, {
        ok: true,
        gated: true,
        upgradeProduct: CLUB_SOFIA_ID,
        reply: '¡Qué bien hablas español! You finished the 2 free Sofia turns for this book. Join Club + Sofia AI ($24/mo) for unlimited voice practice after every story.',
      });
    }
  }

  let reply = null;
  try {
    reply = await askUpstreamSofia(book, message || '¡Hola Sofía!', data.history);
  } catch (err) {
    console.error('sofia upstream skipped:', err.message);
  }
  if (!reply) reply = fallbackCoachReply(book, message, turn);

  return send(res, 200, {
    ok: true,
    gated: false,
    reply,
    turn,
    demoRemaining: Math.max(0, 2 - turn),
    words: book.vocab.map((v) => v.es),
  });
};
