// Install-to-home-screen: Android gets the native prompt; iPhone gets a step-by-step guide (iOS has no install API)
let deferredPrompt = null;
// Android (Samsung Internet in particular): flag for CSS, and keep --vvh = the height really visible (browser bars and keyboard excluded) so sheets always fit
if (/android/i.test(navigator.userAgent)) document.documentElement.classList.add('android');
(function () {
  const vv = window.visualViewport, set = () => document.documentElement.style.setProperty('--vvh', Math.round(vv ? vv.height : innerHeight) + 'px');
  set(); (vv || window).addEventListener('resize', set); addEventListener('orientationchange', () => setTimeout(set, 300));
})();
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isSafari = isIOS && /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
const APP_NAME = document.title.includes('إدارة') ? 'لوحة الإدارة' : 'تطبيق أكاديمية سلام';

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; const b = document.getElementById('installBanner'); if (b && !isStandalone) b.style.display = 'flex'; });

function showIOSGuide() {
  if (document.getElementById('iosGuide')) return;
  const w = document.createElement('div'); w.id = 'iosGuide'; w.className = 'sheet-bg open'; w.onclick = e => { if (e.target === w) w.remove(); };
  const share = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1565C0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>';
  const plus = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1B5E20" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="4"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>';
  w.innerHTML = `<div class="sheet"><div class="sheet-grip"></div><h3>📲 إضافة ${APP_NAME} إلى الشاشة الرئيسية</h3><p class="sub">${isSafari ? 'ثلاث خطوات في Safari:' : 'افتح هذه الصفحة في <strong>Safari</strong> أولاً (لا يعمل من Chrome أو واتساب)، ثم:'}</p>
    <div class="tg-step"><b>1</b><div>اضغط زر <strong>المشاركة</strong> ${share} في شريط Safari بالأسفل</div></div>
    <div class="tg-step"><b>2</b><div>مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية</strong> ${plus}<br/><small style="color:var(--text-light)">Add to Home Screen</small></div></div>
    <div class="tg-step"><b>3</b><div>اضغط <strong>إضافة</strong> أعلى اليمين — ستجد أيقونة ${APP_NAME} بين تطبيقاتك ✅</div></div>
    ${!isSafari ? `<button class="btn primary" style="margin-top:12px" onclick="navigator.clipboard&&navigator.clipboard.writeText(location.href);this.textContent='✅ تم نسخ الرابط — الصقه في Safari'">📋 نسخ رابط الصفحة لفتحه في Safari</button>` : ''}
    <button class="btn ghost" style="margin-top:8px" onclick="document.getElementById('iosGuide').remove()">إغلاق</button></div>`;
  document.body.appendChild(w);
}

document.addEventListener('click', async e => {
  if (e.target.id === 'installBtn' || (e.target.closest && e.target.closest('#installBanner') && !e.target.classList.contains('x'))) {
    if (isIOS && document.getElementById('installBanner').dataset.store) return void window.open(APP_STORE, '_blank');
    if (isIOS) return showIOSGuide();
    if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; document.getElementById('installBanner').style.display = 'none'; }
    else alert('من قائمة المتصفح (⋮) اختر "إضافة إلى الشاشة الرئيسية" أو "تثبيت التطبيق"');
  }
});

const APP_STORE = 'https://apps.apple.com/app/id6837171966';
const isParent = !document.title.includes('إدارة') && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
if (isIOS && !isStandalone && isParent) {
  window.addEventListener('load', () => {
    const b = document.getElementById('installBanner'); if (!b) return;
    b.style.display = 'flex'; b.style.cursor = 'pointer'; b.dataset.store = '1';
    b.querySelector('span').textContent = '📲 حمّل تطبيق أكاديمية سلام من App Store';
    const btn = b.querySelector('#installBtn'); if (btn) btn.textContent = 'تحميل';
  });
} else if (isIOS && !isStandalone) {
  window.addEventListener('load', () => {
    const b = document.getElementById('installBanner'); if (!b) return;
    b.style.display = 'flex'; b.style.cursor = 'pointer';
    b.querySelector('span').textContent = '📲 أضف التطبيق إلى الشاشة الرئيسية — اضغط هنا للخطوات';
    const btn = b.querySelector('#installBtn'); if (btn) btn.textContent = 'كيف؟';
  });
}

// ---------- App updates ----------
// 🔄 button: fetch the newest app files, then reload
// Pull down at the top of the page to refresh (installed apps have no browser reload button)
(function () {
  let y0 = null, x0 = 0, dy = 0, el = null, lastScroll = 0, t0 = 0;
  const PULL = 170; // px the finger must travel (was 90 — refreshed by accident while scrolling)
  const sheetOpen = () => document.querySelector('.sheet-bg.open');
  addEventListener('scroll', () => { lastScroll = Date.now(); }, { passive: true });
  // starts only when the page has been resting at the very top (not while a scroll is still gliding / bouncing)
  addEventListener('touchstart', e => { const ok = scrollY <= 0 && e.touches.length === 1 && !sheetOpen() && Date.now() - lastScroll > 450; y0 = ok ? e.touches[0].clientY : null; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null) return;
    if (e.touches.length !== 1 || Math.abs(e.touches[0].clientX - x0) > 60) { y0 = null; dy = 0; if (el) el.style.opacity = 0; return; } // sideways swipe / pinch = not a refresh
    dy = e.touches[0].clientY - y0; if (dy <= 0 || scrollY > 0) { if (dy < -10 || scrollY > 0) y0 = null; dy = 0; if (el) el.style.opacity = 0; return; }
    if (!el) { el = document.createElement('div'); el.className = 'ptr'; el.textContent = '🔄'; document.body.appendChild(el); }
    const d = Math.min(dy, PULL + 40); el.style.opacity = dy < 50 ? 0 : Math.min(1, (d - 50) / 80); el.style.transform = `translateY(${d * 0.4 - 10}px) rotate(${d * 2}deg)`; el.classList.toggle('ready', dy > PULL);
  }, { passive: true });
  addEventListener('touchend', () => {
    if (y0 !== null && el && dy > PULL && scrollY <= 0 && Date.now() - t0 > 350) { el.classList.add('spin'); refreshApp(); }
    else if (el) el.style.opacity = 0;
    y0 = null;
  });
})();
async function refreshApp() {
  if (typeof showToast === 'function') showToast('🔄 جاري تحديث التطبيق...');
  try { const r = await navigator.serviceWorker?.getRegistration(); if (r) await r.update(); } catch (_) {}
  location.reload();
}
if ('serviceWorker' in navigator) {
  // a new sw.js took over → reload once so the new code runs (unless a form is open)
  const hadController = !!navigator.serviceWorker.controller; let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const c = navigator.serviceWorker.controller;
    if (!hadController || reloading || !c || !/\/sw\.js$/.test(c.scriptURL)) return;
    if (document.querySelector('.sheet-bg.open') || document.getElementById('newChildName')?.value) return;
    reloading = true; location.reload();
  });
  // iPhone keeps the PWA in memory for days — check for a new version every time it comes back to the screen
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); });
}

// WhatsApp links on iPhone: open the WhatsApp app directly (whatsapp://send) — wa.me inside the home-screen app
// opens a blank in-app browser that loses the pre-written message and leaves the app on a white screen.
(function () {
  if (!isIOS) return;
  const toApp = url => {
    const m = String(url || '').match(/^https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send)\/?(\d*)\/?(?:\?(.*))?$/i); if (!m) return null;
    const q = new URLSearchParams(m[2] || ''); const ph = m[1] || q.get('phone') || ''; const text = q.get('text');
    return 'whatsapp://send?' + [ph && 'phone=' + ph, text && 'text=' + encodeURIComponent(text)].filter(Boolean).join('&');
  };
  const origOpen = window.open.bind(window);
  const go = (app, web) => {
    let left = false; const mark = () => { left = true; };
    document.addEventListener('visibilitychange', mark, { once: true }); window.addEventListener('pagehide', mark, { once: true });
    location.href = app;
    setTimeout(() => { if (!left && document.visibilityState === 'visible') origOpen(web, '_blank'); }, 2500); // WhatsApp not installed
  };
  window.open = function (url, ...rest) { const a = toApp(url); if (a) { go(a, url); return null; } return origOpen(url, ...rest); };
  document.addEventListener('click', e => { const el = e.target.closest && e.target.closest('a[href]'); const a = el && toApp(el.href); if (a) { e.preventDefault(); go(a, el.href); } }, true);
})();
