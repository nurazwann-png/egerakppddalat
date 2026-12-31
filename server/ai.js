// Panggilan model AI melalui Vertex AI (Gemini) dalam projek GCP sendiri.
// Pengesahan tanpa kunci API:
//  - Cloud Run: token akaun perkhidmatan daripada pelayan metadata (perlukan peranan "Vertex AI User").
//  - Tempatan: token daripada `gcloud auth print-access-token` (akaun gcloud pembangun).
// Tetapan (pilihan): VERTEX_PROJECT, VERTEX_LOCATION (lalai asia-southeast1), VERTEX_MODEL.
'use strict';

const { exec } = require('node:child_process');

const METADATA = 'http://metadata.google.internal/computeMetadata/v1';
const LOCATION = process.env.VERTEX_LOCATION || 'asia-southeast1';
const MODEL = process.env.VERTEX_MODEL || 'gemini-3.5-flash'; // GA dan tersedia di asia-southeast1 (data kekal di Singapura)

let _token = null; // { value, expiresAt }
let _project = null;

const dalamCloudRun = () => !!process.env.K_SERVICE;

// Pembangunan tempatan sahaja; arahan tetap (tiada input pengguna)
// Prompt dimatikan supaya gcloud gagal segera (bukan tergantung) apabila log masuk tamat tempoh.
// Pemasa sendiri ditambah kerana pada Windows, timeout exec tidak semestinya menamatkan proses anak.
function gcloud(args) {
  return new Promise((resolve, reject) => {
    const gagal = () => reject(new AiError('Log masuk gcloud pada komputer ini telah tamat tempoh. Jalankan "gcloud auth login" di terminal, kemudian cuba lagi.', 503));
    const pemasa = setTimeout(() => { try { child.kill(); } catch { /* abai */ } gagal(); }, 20000);
    const child = exec(`gcloud ${args.join(' ')} --quiet`, { timeout: 20000, windowsHide: true, env: { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: '1' } },
      (err, stdout) => { clearTimeout(pemasa); if (err) gagal(); else resolve(String(stdout).trim()); });
    if (child.stdin) child.stdin.end();
  });
}

async function metadata(path) {
  const r = await fetch(METADATA + path, { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`metadata ${r.status}`);
  return r;
}

async function accessToken() {
  if (_token && _token.expiresAt > Date.now() + 60000) return _token.value;
  if (dalamCloudRun()) {
    const j = await (await metadata('/instance/service-accounts/default/token')).json();
    _token = { value: j.access_token, expiresAt: Date.now() + (j.expires_in || 300) * 1000 };
  } else {
    _token = { value: await gcloud(['auth', 'print-access-token']), expiresAt: Date.now() + 30 * 60000 };
  }
  return _token.value;
}

async function projectId() {
  if (_project) return _project;
  _project = process.env.VERTEX_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
  if (!_project) {
    _project = dalamCloudRun()
      ? (await (await metadata('/project/project-id')).text()).trim()
      : await gcloud(['config', 'get-value', 'project']);
  }
  return _project;
}

class AiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/**
 * Hantar satu permintaan teks kepada Gemini.
 * opts: { system, message, json (true = jawapan JSON), temperature, maxTokens, timeoutMs, parts (bahagian tambahan cth. PDF) }
 * Pulangkan teks jawapan (atau objek jika json: true).
 */
async function jana(opts) {
  try {
    return await janaSekali(opts);
  } catch (e) {
    // Gemini kadang-kadang berfikir panjang lalu pulangkan jawapan kosong/terputus: cuba sekali lagi tanpa pemikiran panjang
    if (!e.bolehUlang || (opts.thinkingLevel || 'LOW') === 'MINIMAL') throw e;
    console.error('[vertex] cuba semula dengan thinkingLevel=MINIMAL');
    return janaSekali({ ...opts, thinkingLevel: 'MINIMAL' });
  }
}

async function janaSekali({ system, message, json = false, temperature = 0.2, maxTokens = 8192, timeoutMs = 30000, parts = [], thinkingLevel = 'LOW' }) {
  const [token, project] = await Promise.all([accessToken(), projectId()]);
  if (!project) throw new AiError('Projek GCP untuk Vertex AI tidak ditetapkan.', 503);
  const host = LOCATION === 'global' ? 'aiplatform.googleapis.com' : `${LOCATION}-aiplatform.googleapis.com`;
  const url = `https://${host}/v1/projects/${encodeURIComponent(project)}/locations/${LOCATION}/publishers/google/models/${MODEL}:generateContent`;
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: 'user', parts: [...parts, { text: message }] }],
    // Pemikiran model dihadkan (LOW): lebih pantas dan tidak menghabiskan had token sebelum jawapan ditulis
    generationConfig: { temperature, maxOutputTokens: maxTokens, ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      ...(json ? { responseMimeType: 'application/json' } : {}) },
  };
  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-goog-user-project': project },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AiError(e.name === 'TimeoutError' ? 'Masa tamat menunggu respons model AI.' : `Ralat sambungan ke Vertex AI: ${e.message}`, e.name === 'TimeoutError' ? 504 : 502);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) _token = null;
    const msg = (j.error && j.error.message) || `HTTP ${r.status}`;
    console.error(`[vertex] ${r.status} ${MODEL}@${LOCATION}: ${String(msg).slice(0, 300)}`);
    throw new AiError(`Vertex AI: ${msg}`, r.status === 429 ? 429 : 502);
  }
  const cand = (j.candidates || [])[0];
  const text = cand && cand.content && Array.isArray(cand.content.parts)
    ? cand.content.parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim() : '';
  if (!text) {
    const u = j.usageMetadata || {};
    const ps = (cand && cand.content && cand.content.parts) || [];
    console.error(`[vertex] tiada teks: finishReason=${cand && cand.finishReason} block=${j.promptFeedback && j.promptFeedback.blockReason} parts=${ps.length} fikirParts=${ps.filter(p => p.thought).length} prompt=${u.promptTokenCount} fikir=${u.thoughtsTokenCount} jawapan=${u.candidatesTokenCount}`);
    throw Object.assign(new AiError('Model AI tidak memberikan jawapan.', 502), { bolehUlang: true });
  }
  // Jawapan yang tidak selesai (cth. MAX_TOKENS) boleh mengandungi separuh fikiran model: jangan dipaparkan
  if (cand.finishReason && cand.finishReason !== 'STOP') {
    const u = j.usageMetadata || {};
    console.error(`[vertex] jawapan tidak lengkap: finishReason=${cand.finishReason} prompt=${u.promptTokenCount} fikir=${u.thoughtsTokenCount} jawapan=${u.candidatesTokenCount}`);
    throw Object.assign(new AiError('Model AI tidak dapat melengkapkan jawapan.', 502), { bolehUlang: true });
  }
  if (!json) return text;
  // Ambil objek JSON walaupun model membalutnya dengan ``` atau ayat pengenalan
  const mula = text.indexOf('{'), akhir = text.lastIndexOf('}');
  try { return JSON.parse(mula >= 0 && akhir > mula ? text.slice(mula, akhir + 1) : text); }
  catch (e) {
    console.error(`[vertex] JSON tidak sah (finishReason=${cand.finishReason}): ${text.slice(0, 200)}`);
    throw new AiError('Jawapan model AI bukan JSON yang sah.', 502);
  }
}

module.exports = { jana, AiError, AI_MODEL: MODEL, AI_LOCATION: LOCATION };
