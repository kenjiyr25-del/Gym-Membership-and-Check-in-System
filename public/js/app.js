// Shared helpers for every page: PIN login, API calls, navigation,
// formatting and the UI pieces (icons, avatars, membership battery).
(function () {
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* ignore */ } },
    remove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
  };

  const Auth = {
    get pin() { return store.get('gym_pin'); },
    get role() { return store.get('gym_role'); },
    save(pin, role) { store.set('gym_pin', pin); store.set('gym_role', role); },
    logout() { store.remove('gym_pin'); store.remove('gym_role'); location.href = '/'; },
  };

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (Auth.pin) headers['x-staff-pin'] = Auth.pin;
    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (res.status === 401 && !options.noLoginPrompt) showLogin();
    if (!res.ok && !options.allowError) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return { status: res.status, ok: res.ok, data };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  function formatDate(str) {
    if (!str) return '—';
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // Times are shown in the gym's time zone (from /api/config), not the browser's.
  let timeZone;
  const configReady = fetch('/api/config')
    .then((r) => r.json())
    .then((c) => { timeZone = c.timeZone; })
    .catch(() => {});

  function formatTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone });
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });
  }

  function longDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-PH', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  }

  // ---------- icons ----------
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M17 4a4 4 0 0 1 0 8M22 21c0-3-2-5-4-6"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17h.01"/>',
    logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  };
  function icon(name, size = 20, stroke = 2) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  }

  // ChargeUp logo: a dumbbell whose bar is a charged battery. Uses the text colour of its parent.
  const LOGO_ART = '<rect x="6" y="25" width="5" height="14" rx="2"/><rect x="13" y="17" width="6" height="30" rx="2.5"/><rect x="21" y="23" width="22" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="3.2"/><rect x="25" y="27" width="4" height="10" rx="1"/><rect x="30" y="27" width="4" height="10" rx="1"/><rect x="35" y="27" width="4" height="10" rx="1"/><rect x="45" y="17" width="6" height="30" rx="2.5"/><rect x="53" y="25" width="5" height="14" rx="2"/>';
  function logoMark(size = 34) {
    return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${LOGO_ART}</svg>`;
  }

  // ---------- avatars ----------
  const AVATAR_COLORS = ['#D4FF3A', '#7DD3FC', '#FCA5A5', '#C4B5FD', '#FDBA74', '#86EFAC', '#F9A8D4', '#FDE68A'];
  function avatar(name, seed, size = 36) {
    const initials = String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const color = AVATAR_COLORS[Math.abs(Number(seed) || 0) % AVATAR_COLORS.length];
    return `<span class="avatar" style="width:${size}px;height:${size}px;background:${color}">${escapeHtml(initials)}</span>`;
  }

  // ---------- membership battery ----------
  const BATTERY_COLORS = { full: '#D4FF3A', low: '#FFA24C', critical: '#FF5C5C', empty: '#FF5C5C' };
  // onLime: draw for a lime background (dark fill, lime label)
  function battery(percent, level, { width = 72, height = 28, label = false, onLime = false } = {}) {
    const pct = Math.max(0, Math.min(100, Number(percent) || 0));
    const color = onLime ? '#141518' : BATTERY_COLORS[level] || BATTERY_COLORS.empty;
    const empty = level === 'empty';
    const track = onLime ? '#B9E02A' : '#2A2D33';
    const outline = empty && !onLime ? BATTERY_COLORS.empty : (onLime ? '#141518' : '#3A3E46');
    const nub = Math.max(5, width * 0.05);
    const bodyW = width - nub - 3;
    const r = height * 0.22;
    const pad = height * 0.13;
    const fillW = Math.max(0, (bodyW - 2 * pad - 3) * (pct / 100));
    let svg = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${pct}% of membership left" style="display:block;flex:none">`;
    svg += `<rect x="1.5" y="1.5" width="${bodyW - 3}" height="${height - 3}" rx="${r}" fill="${track}" stroke="${outline}" stroke-width="3"/>`;
    svg += `<rect x="${bodyW}" y="${height * 0.32}" width="${nub}" height="${height * 0.36}" rx="${nub * 0.4}" fill="${outline}"/>`;
    if (fillW > 0) svg += `<rect x="${pad + 1.5}" y="${pad + 1.5}" width="${fillW.toFixed(1)}" height="${height - 2 * pad - 3}" rx="${r * 0.6}" fill="${color}"/>`;
    if (!label) {
      for (let i = 1; i < 5; i += 1) {
        const x = pad + 1.5 + ((bodyW - 2 * pad - 3) * i) / 5;
        svg += `<rect x="${(x - 1.5).toFixed(1)}" y="${pad + 1.5}" width="3" height="${height - 2 * pad - 3}" fill="${track}"/>`;
      }
    } else {
      const textColor = onLime ? (pct > 55 ? '#D4FF3A' : '#141518') : (pct > 55 ? '#141518' : '#F3F3EE');
      svg += `<text x="${bodyW / 2}" y="${(height / 2 + height * 0.17).toFixed(1)}" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="${Math.round(height * 0.48)}" fill="${textColor}">${pct}%</text>`;
    }
    return `${svg}</svg>`;
  }

  // Short text for the days left, e.g. "333 days", "Ends today", "Expired"
  function daysLeftText(m) {
    if (m.status === 'none') return 'No plan';
    if (m.status === 'expired') return `Expired ${formatDate(m.expiry_date).replace(/, \d{4}$/, '')}`;
    if (m.days_left === 0) return 'Ends today';
    return `${m.days_left} day${m.days_left === 1 ? '' : 's'} left`;
  }
  function batteryColor(level) { return BATTERY_COLORS[level] || BATTERY_COLORS.empty; }

  // Battery + days text, used in lists
  function batteryCell(m, opts = {}) {
    return `<div class="flex items-center gap-3 ${opts.stack ? 'flex-col items-end gap-1' : ''}">
      ${battery(m.battery_percent, m.battery_level, { width: opts.width || 64, height: opts.height || 24 })}
      <span class="text-xs font-bold uppercase tracking-wide whitespace-nowrap" style="color:${batteryColor(m.battery_level)}">${escapeHtml(daysLeftText(m))}</span>
    </div>`;
  }

  const STATUS_TAG = {
    active: ['Active', 'bg-lime/15 text-lime'],
    expiring: ['Expiring', 'bg-danger-soft text-danger'],
    expired: ['Expired', 'bg-danger-soft text-danger'],
    none: ['No plan', 'bg-raised text-mute'],
  };
  function statusBadge(status) {
    const [label, cls] = STATUS_TAG[status] || STATUS_TAG.none;
    return `<span class="tag ${cls}">${label}</span>`;
  }

  const PLAN_NAMES = { daily: 'Daily', monthly: 'Monthly', annual: 'Annual' };
  const planName = (code) => PLAN_NAMES[code] || '—';

  // Hero graphic: the ChargeUp dumbbell-battery logo, sized to fit the box it is given.
  // Same arguments as the old barbell (width, height) so every page keeps working.
  function plates(width = 300, height = 140) {
    const s = Math.min((width * 0.78) / 52, (height * 0.85) / 30); // the logo art is 52 x 30 units
    const tx = width * 0.98 - 58 * s;
    const ty = height * 0.52 - 32 * s;
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="pointer-events-none absolute bottom-0 right-0" aria-hidden="true">
      <g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${s.toFixed(3)})" fill="#141518" color="#141518">${LOGO_ART}</g></svg>`;
  }

  function toast(message, type = 'info') {
    const colors = { info: 'bg-raised text-paper', success: 'bg-lime text-ink', error: 'bg-danger text-ink' };
    const el = document.createElement('div');
    el.className = `fixed bottom-24 left-4 right-4 z-50 rounded-2xl px-5 py-3.5 font-semibold shadow-2xl sm:bottom-6 sm:left-auto sm:max-w-sm ${colors[type]}`;
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  // Top bar on desktop, bottom tab bar on phones
  function renderNav(active) {
    const links = [
      ['dashboard', '/', 'Dashboard', 'home'],
      ['checkin', '/checkin', 'Check-in', 'scan'],
      ['members', '/members', 'Members', 'users'],
    ];
    if (Auth.role === 'owner') links.push(['payments', '/payments', 'Payments', 'cash']);
    const nav = document.getElementById('nav');
    if (!nav) return;
    nav.innerHTML = `
      <header class="mx-auto flex w-full max-w-7xl items-center gap-4 px-4 pt-5 sm:gap-6 sm:px-8 sm:pt-7">
        <a href="/" class="display flex items-center gap-2.5 text-2xl sm:text-[30px]">
          <span class="grid h-9 w-9 place-items-center rounded-xl bg-lime text-ink">${logoMark(34)}</span>ChargeUp
        </a>
        <nav class="hidden items-center gap-2 md:flex">
          ${links.map(([key, href, label]) => `<a href="${href}" class="rounded-full border px-5 py-2.5 text-sm font-bold ${key === active ? 'border-paper bg-paper text-ink' : 'border-line text-paper hover:bg-raised'}">${label}</a>`).join('')}
        </nav>
        <div class="ml-auto flex items-center gap-2">
          ${Auth.role ? `<span class="hidden rounded-full border border-line px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-mute sm:inline">${escapeHtml(Auth.role)}</span>
            <button id="logoutBtn" class="btn-ghost h-10 w-10" title="Log out">${icon('logout', 18)}</button>` : ''}
          ${active !== 'checkin' && Auth.role ? `<a href="/checkin" class="btn-lime hidden px-5 py-3 text-sm sm:inline-flex">${icon('scan', 18, 2.4)} Check in member</a>` : ''}
        </div>
      </header>
      <nav class="fixed inset-x-4 bottom-4 z-30 flex justify-around rounded-full bg-raised p-2 shadow-2xl md:hidden">
        ${links.map(([key, href, label, ic]) => `<a href="${href}" aria-label="${label}" class="grid h-11 w-14 place-items-center rounded-full ${key === active ? 'bg-lime text-ink' : 'text-mute'}">${icon(ic, 21)}</a>`).join('')}
      </nav>`;
    const btn = document.getElementById('logoutBtn');
    if (btn) btn.addEventListener('click', Auth.logout);
  }

  let loginShown = false;
  function showLogin() {
    if (loginShown) return;
    loginShown = true;
    const wrap = document.createElement('div');
    wrap.className = 'fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm';
    wrap.innerHTML = `
      <form class="w-full max-w-sm overflow-hidden rounded-[30px] bg-panel">
        <div class="relative h-36 overflow-hidden bg-lime p-6 text-ink">
          <div class="absolute right-5 top-0 h-full w-[190px]">${plates(190, 144)}</div>
          <p class="text-[11px] font-extrabold tracking-[0.12em]">CHARGEUP GYM</p>
          <h2 class="display mt-2 text-5xl leading-none">Staff<br>login</h2>
        </div>
        <div class="p-6">
          <label class="label" for="pinInput">Front desk or owner PIN</label>
          <input id="pinInput" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required
            class="field mt-2 text-center font-mono text-2xl tracking-[0.5em]" placeholder="••••" />
          <p class="error mt-3 hidden rounded-xl bg-danger-soft px-3 py-2 text-sm font-semibold text-danger"></p>
          <button class="btn-lime mt-4 w-full py-3.5">Log in ${icon('arrow', 18, 2.5)}</button>
          <p class="mt-4 text-center text-sm text-mute">Gym member? <a href="/member" class="font-semibold text-lime">Member login</a></p>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    form.pin.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = form.pin.value.trim();
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = form.querySelector('.error');
        err.textContent = data.error || 'Login failed';
        err.classList.remove('hidden');
        return;
      }
      Auth.save(pin, data.role);
      location.reload();
    });
  }

  // Call at the top of staff pages. Resolves true when logged in.
  async function requireLogin() {
    await configReady;
    if (!Auth.pin) {
      showLogin();
      return false;
    }
    const res = await api('/api/auth/me', { allowError: true, noLoginPrompt: true });
    if (!res.ok) {
      store.remove('gym_pin');
      showLogin();
      return false;
    }
    store.set('gym_role', res.data.role);
    return true;
  }

  window.Gym = {
    Auth, api, escapeHtml, peso, formatDate, formatTime, formatDateTime, longDate,
    icon, logoMark, avatar, battery, batteryCell, batteryColor, daysLeftText, statusBadge, planName, plates,
    toast, renderNav, requireLogin, showLogin,
  };
}());
