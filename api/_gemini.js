const ADMIN_EMAIL = 'pushmate.id@gmail.com';

const DEFAULT_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

const EXCLUDED_MODEL_KEYWORDS = [
  'embedding',
  'imagen',
  'veo',
  'tts',
  'audio',
  'robotics',
  'computer-use',
  'aqa',
];

const RETRYABLE_GEMINI_STATUSES = new Set([404, 429, 500, 502, 503, 504]);

const sanitizeErrorDetail = (text) => String(text || '')
  .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 160);

const resolveGeminiApiKey = (clientKey) => {
  if (typeof clientKey === 'string') {
    const trimmed = clientKey.trim();
    if (trimmed.length >= 20 && trimmed.length <= 256) return trimmed;
  }
  const envKey = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  return envKey.length >= 20 && envKey.length <= 256 ? envKey : '';
};

const hasServerGeminiKey = () => {
  const envKey = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  return envKey.length >= 20 && envKey.length <= 256;
};

const verifyFirebaseUser = async (request) => {
  const firebaseApiKey = process.env.FIREBASE_WEB_API_KEY || process.env.REACT_APP_FIREBASE_API_KEY;
  if (!firebaseApiKey) {
    return { status: 503, error: 'Konfigurasi verifikasi login AI belum lengkap.' };
  }

  const authorization = request.headers.authorization || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!idToken) {
    return { status: 401, error: 'Silakan login terlebih dahulu.' };
  }

  try {
    const verificationResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    const verificationData = await verificationResponse.json().catch(() => ({}));
    if (!verificationResponse.ok) {
      return { status: 401, error: 'Sesi login tidak valid.' };
    }
    const user = verificationData.users?.[0];
    if (!user?.localId) {
      return { status: 401, error: 'Sesi login tidak valid.' };
    }
    return { user };
  } catch {
    return { status: 503, error: 'Tidak dapat memverifikasi sesi login.' };
  }
};

const discoverFallbackModels = async (apiKey, triedModels) => {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const payload = await res.json().catch(() => ({}));
    const models = Array.isArray(payload.models) ? payload.models : [];
    return models
      .filter((item) => {
        const name = String(item?.name || '');
        const methods = Array.isArray(item?.supportedGenerationMethods) ? item.supportedGenerationMethods : [];
        if (!name.startsWith('models/gemini-') || !methods.includes('generateContent')) return false;
        const lower = name.toLowerCase();
        return !EXCLUDED_MODEL_KEYWORDS.some((kw) => lower.includes(kw));
      })
      .map((item) => String(item.name).replace(/^models\//, ''))
      .filter((modelId) => !triedModels.has(modelId))
      .sort((a, b) => {
        const aFlash = a.includes('flash') ? 0 : 1;
        const bFlash = b.includes('flash') ? 0 : 1;
        if (aFlash !== bFlash) return aFlash - bFlash;
        return b.localeCompare(a);
      })
      .slice(0, 3);
  } catch {
    return [];
  }
};

const callGeminiModel = async ({ apiKey, model, contents, systemText, temperature, maxOutputTokens }) => {
  const aiResponse = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemText }] },
        generationConfig: { temperature, maxOutputTokens },
      }),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await aiResponse.json().catch(() => ({}));
  return { aiResponse, data };
};

const formatGeminiHttpError = (status, rawDetail) => {
  const detail = sanitizeErrorDetail(rawDetail);
  if (status === 400 || status === 403) {
    if (/referer/i.test(detail)) {
      return 'API key Gemini ditolak karena pembatasan situs (HTTP Referer). Di Google Cloud/AI Studio, atur Application restrictions ke None agar key aktif lewat server.';
    }
    if (/API key not valid|API_KEY_INVALID|expired/i.test(detail)) {
      return 'API key Gemini tidak valid atau kedaluwarsa. Periksa ulang key di Google AI Studio lalu simpan kembali.';
    }
    return detail
      ? `Gemini menolak API key ini (${detail}). Pastikan key aktif dan Gemini API diaktifkan.`
      : 'Gemini menolak API key ini. Pastikan key aktif dan memiliki akses ke Gemini API.';
  }
  if (status === 404) {
    return 'Model Gemini tidak tersedia untuk API key ini. Periksa pengaturan model Gemini.';
  }
  if (status === 429) {
    return 'Kuota Gemini untuk key ini sedang habis atau terkena rate-limit. Periksa kuota Google AI Studio lalu coba lagi.';
  }
  if (status === 503 || status === 500) {
    return 'Server Gemini sedang sibuk/padat. Coba kirim pesan lagi beberapa saat.';
  }
  return 'Layanan Gemini sedang bermasalah. Coba lagi beberapa saat.';
};

const pickPreferredError = (current, candidate) => {
  if (!current?.aiResponse) return candidate;
  if (!candidate?.aiResponse) return current;
  const priority = (status) => (status === 400 || status === 403 ? 4 : status === 429 ? 3 : status === 503 || status === 500 ? 2 : 1);
  return priority(candidate.aiResponse.status) >= priority(current.aiResponse.status) ? candidate : current;
};

const tryModelList = async ({ models, apiKey, contents, systemText, temperature, maxOutputTokens, tried, bestError }) => {
  let currentBest = bestError;
  for (const model of models) {
    tried.add(model);
    try {
      const result = await callGeminiModel({ apiKey, model, contents, systemText, temperature, maxOutputTokens });
      if (result.aiResponse.ok) {
        const reply = result.data?.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
        if (reply) return { ok: true, reply, model };
        currentBest = pickPreferredError(currentBest, result);
        continue;
      }
      currentBest = pickPreferredError(currentBest, result);
      if (!RETRYABLE_GEMINI_STATUSES.has(result.aiResponse.status)) {
        return { ok: false, stop: true, bestError: currentBest };
      }
    } catch (error) {
      currentBest = currentBest || { networkError: error };
    }
  }
  return { ok: false, stop: false, bestError: currentBest };
};

const generateGeminiReply = async ({
  apiKey,
  contents,
  systemText,
  temperature = 0.7,
  maxOutputTokens = 800,
}) => {
  const staticCandidates = [
    ...new Set([process.env.GEMINI_MODEL, ...DEFAULT_GEMINI_MODELS].map((m) => (m || '').trim()).filter(Boolean)),
  ];
  const tried = new Set();

  let attempt = await tryModelList({
    models: staticCandidates,
    apiKey,
    contents,
    systemText,
    temperature,
    maxOutputTokens,
    tried,
    bestError: null,
  });
  if (attempt.ok) return attempt;

  if (!attempt.stop) {
    const discovered = await discoverFallbackModels(apiKey, tried);
    if (discovered.length > 0) {
      attempt = await tryModelList({
        models: discovered,
        apiKey,
        contents,
        systemText,
        temperature,
        maxOutputTokens,
        tried,
        bestError: attempt.bestError,
      });
      if (attempt.ok) return attempt;
    }
  }

  const lastResult = attempt.bestError;
  if (lastResult?.aiResponse) {
    const status = lastResult.aiResponse.status;
    const rawDetail = lastResult.data?.error?.message || '';
    if (lastResult.aiResponse.ok) {
      return { ok: false, status: 502, error: 'Gemini tidak menghasilkan jawaban.' };
    }
    console.error('Gemini API error:', status, sanitizeErrorDetail(rawDetail));
    return {
      ok: false,
      status: status === 429 ? 429 : 502,
      error: formatGeminiHttpError(status, rawDetail),
    };
  }

  console.error('Gemini fetch error:', lastResult?.networkError?.message || 'unknown');
  return { ok: false, status: 503, error: 'Gagal terhubung ke layanan Gemini.' };
};

module.exports = {
  ADMIN_EMAIL,
  resolveGeminiApiKey,
  hasServerGeminiKey,
  verifyFirebaseUser,
  generateGeminiReply,
};
