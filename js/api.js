// Neutral core — Kamaal backend client (variant-independent).
// Contracts verified against the production PWA source
// (antigravity-kammalapp/kammalapp-final-updates/src/services/api.ts):
//   POST /api/pwa/auth/login      {username, password}        (cookie session)
//   POST /api/auth/register       {name, username, password, deviceId}
//   POST /api/pwa/auth/refresh    (15-min access + sliding refresh, deduped)
//   GET  /api/pwa/auth/csrf       -> {csrfToken} for cookie POSTs
//   POST /api/pwa/auth/logout
//   GET  /api/credits             -> {credits, isPro, plan}
//   POST /api/authorize-patch     {methodId, fileSizeBytes} -> {authorized, authToken, creditsAvailable}
//   POST /api/confirm-patch       {authToken}   (commits 1 credit)
//   POST /api/release-patch       {authToken}   (releases the hold, no charge)
//   POST /api/redeem              {key}
//   POST /api/payment/submit-proof {method, transactionId, amount, requestedPlan}
// Credits are backend-authoritative: 1 credit per successful (confirmed)
// patch, including Premium. No secret lives in this module.
const API_BASE = 'https://kamaal-fullstack-ten.vercel.app'

let refreshInFlight = null
let meInFlight = null

function mapCredits(r) {
  if (!r.ok) return r
  const d = r.data || {}
  const plan = String(d.plan || 'none').toLowerCase()
  return {
    ...r,
    data: {
      credits: Number(d.credits) || 0,
      isPremium: Boolean(d.isPro) && plan !== 'trial',
      plan,
    },
  }
}

export function deviceId() {
  try {
    let id = localStorage.getItem('kamaal-device-id')
    if (!id) {
      id = 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
      localStorage.setItem('kamaal-device-id', id)
    }
    return id
  } catch {
    return 'dev-unknown'
  }
}

async function request(path, init, timeoutMs) {
  // Session-check calls carry a timeout so a hung backend can never
  // freeze the first screen; patch/login calls keep no timeout.
  const ctrl = timeoutMs && typeof AbortController !== 'undefined' ? new AbortController() : null
  const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      signal: ctrl ? ctrl.signal : undefined,
    })
    if (tid) clearTimeout(tid)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      const friendly =
        json?.errorCode === 'CSRF_INVALID'
          ? 'Session expired. Please login again.'
          : json?.error || json?.message || `Request failed (${res.status})`
      return { ok: false, status: res.status, data: json, error: friendly }
    }
    return { ok: true, status: res.status, data: json }
  } catch {
    if (tid) clearTimeout(tid)
    return { ok: false, status: 0, offline: true, error: 'Server unreachable. Check your connection.' }
  }
}

function mapUser(u) {
  const plan = String(u?.plan || 'none').toLowerCase()
  return {
    id: String(u?.id || u?._id || u?.username || ''),
    name: String(u?.name || u?.username || 'Kamaal User'),
    username: String(u?.username || u?.email || ''),
    credits: Number(u?.credits) || 0,
    // Trial is not Premium.
    isPremium: Boolean(u?.isPremium || u?.isPro) && plan !== 'trial',
    plan,
    referralCode: String(u?.referralCode || ''),
  }
}

export const api = {
  async login(username, password) {
    const r = await request('/api/pwa/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    })
    return { ...r, data: r.data?.user ? { user: mapUser(r.data.user) } : undefined }
  },

  async register(name, username, password) {
    const r = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, username, password, deviceId: deviceId() }),
    })
    // Register does not set the PWA cookie session by itself — login right
    // after, exactly like the production app.
    if (r.ok && r.data?.user) {
      const loginRes = await api.login(username, password)
      if (loginRes.ok) return loginRes
      return { ...loginRes, error: loginRes.error || 'Account created. Please sign in.' }
    }
    return { ...r, data: r.data?.user ? { user: mapUser(r.data.user) } : undefined }
  },

  // Current balance/plan from the backend. 401/403 here means the access
  // cookie expired — caller refreshes once, then retries (see App boot).
  async me() {
    // Early probe (session-probe.js, HTML parse par shuru) aik dafa
    // consume hota hai. probed:true ka matlab probe refresh chain pehle
    // hi chala chuka hai — caller dobara refresh na kare (same token
    // do dafa = session family revoke).
    if (typeof window !== 'undefined' && window.__kamaalSessionProbe) {
      const probe = window.__kamaalSessionProbe
      const at = window.__kamaalSessionProbeAt || 0
      delete window.__kamaalSessionProbe
      if (Date.now() - at < 60000) {
        const r = await probe.catch(() => ({ ok: false, status: 0, offline: true }))
        return { ...mapCredits(r), probed: true }
      }
    }
    if (meInFlight) return meInFlight
    meInFlight = request('/api/credits', undefined, 8000)
      .then(mapCredits)
      .finally(() => { meInFlight = null })
    return meInFlight
  },

  async authorizePatch(methodId, fileSizeBytes) {
    const r = await api.authedPost('/api/authorize-patch', { methodId, fileSizeBytes })
    return {
      ...r,
      data: r.data
        ? {
            authorized: Boolean(r.data.authorized),
            patchToken: r.data.authToken,
            credits: Number(r.data.creditsAvailable) || 0,
          }
        : undefined,
    }
  },

  async confirmPatch(authToken) {
    return api.authedPost('/api/confirm-patch', { authToken })
  },

  async releasePatch(authToken) {
    return api.authedPost('/api/release-patch', { authToken })
  },

  async redeemVoucher(code) {
    const r = await api.authedPost('/api/redeem', { key: code.trim() })
    return {
      ...r,
      data: r.data ? { credits: Number(r.data.credits) || 0, added: Number(r.data.added) || 0 } : undefined,
    }
  },

  // Payment proof goes to admin review; credits/plan change only after
  // approval on the backend — never locally.
  async submitPaymentProof(amount, transactionId) {
    return api.authedPost('/api/payment/submit-proof', {
      method: 'jazzcash',
      transactionId,
      amount,
      requestedPlan: 'PRO',
    })
  },

  // Every cookie POST goes through here: CSRF header, one refresh+retry on
  // 401 (access expired, refresh still alive), one refresh+retry on CSRF
  // mismatch. sessionEnded is true only when refresh itself says 401.
  async authedPost(path, body) {
    const post = async () =>
      request(path, { method: 'POST', headers: await api.csrfHeaders(), body: JSON.stringify(body ?? {}) })
    let r = await post()
    if (r.status === 401) {
      const rf = await api.refreshSession()
      if (rf.ok) r = await post()
      else return { ...r, sessionEnded: rf.status === 401 }
    }
    if (r.status === 403 && r.data?.errorCode === 'CSRF_INVALID') {
      await api.refreshSession()
      r = await post()
    }
    return r
  },

  // Deduped: two parallel refreshes present the same token twice and the
  // backend revokes the whole session family (login loop).
  async refreshSession() {
    if (refreshInFlight) return refreshInFlight
    refreshInFlight = request('/api/pwa/auth/refresh', { method: 'POST' }, 8000).finally(() => {
      refreshInFlight = null
    })
    return refreshInFlight
  },

  async csrfHeaders() {
    let r = await request('/api/pwa/auth/csrf', undefined, 8000)
    if (!r.ok) {
      await api.refreshSession()
      r = await request('/api/pwa/auth/csrf', undefined, 8000)
    }
    return r.ok && r.data?.csrfToken ? { 'X-CSRF-Token': String(r.data.csrfToken) } : {}
  },

  async logout() {
    const headers = await api.csrfHeaders()
    return request('/api/pwa/auth/logout', { method: 'POST', headers })
  },
}
