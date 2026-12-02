// ============================
// ADMIN DASHBOARD JS (app UI)
// ============================
const PKG_NAMES = { football: 'كرة القدم', confidence: 'بناء الثقة والكيوكشن', excellence: 'التميز', excellence_loyal: 'التميز (أسرة سلام)', premium: 'المميزة (قديم)' };
const PKG_ICON = { football: '⚽', confidence: '🥋', excellence: '⚡', excellence_loyal: '🏅', premium: '⚡' };
const TITLES = { dashboard: 'لوحة التحكم', review: 'طلبات المراجعة', members: 'الأعضاء', expiring: 'تنتهي قريباً', paused: 'الإيقافات المؤقتة', add: 'إضافة اشتراك', notify: 'إرسال رسالة', finance: 'المالية', trips: 'الرحلات', telegram: 'بوت تيليجرام' };
const SUBS = { dashboard: 'نظرة سريعة على الأكاديمية اليوم', review: 'راجع النموذج ثم وافق أو ارفض', members: 'ابحث وصفِّ جميع المشتركين', expiring: 'أرسل تذكير التجديد', paused: 'إيقافات اليوم الواحد (3 شهرياً)', add: 'تسجيل مباشر بدون نموذج', notify: 'واتساب للمشتركين', finance: 'الدخل والمصاريف والصافي', trips: 'أضف رحلة وتابع الحجوزات', telegram: 'سجّل المصاريف من هاتفك' };
let allSubscriptions = [], allPortals = [];
let notifReady = false;


async function loadAllData() {
  try {
    const snap = await db.collection('subscriptions').orderBy('createdAt', 'desc').get();
    allSubscriptions = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.demo); // demo:true = App Store review family, hidden everywhere
    const ps = await db.collection('portal').get(); allPortals = ps.docs.map(d => ({ id: d.id, ...d.data() }));
    renderStats(); renderRecent(); filterSubscriptions(); renderExpiring(); renderPaused(); renderReview(); expiryAlert();
    syncPortalsIfNeeded();
  } catch (e) { console.error(e); showToast('❌ تعذر تحميل البيانات'); }
}

// ---------- HELPERS ----------
const toD = ts => ts ? (ts.toDate ? ts.toDate() : new Date(ts)) : null;
const fmtDate = ts => { const d = toD(ts); return d ? d.toLocaleDateString('ar-KW') : '--'; };
const isoDate = ts => { const d = toD(ts); return d ? d.toISOString().split('T')[0] : ''; };
const addDaysIso = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().split('T')[0]; };
const tsFromIso = iso => firebase.firestore.Timestamp.fromDate(new Date(iso + 'T00:00:00Z'));
const todayIso = () => new Date().toLocaleDateString('en-CA');
// end date = date of the last class (football 4 · confidence 12 · excellence 16 classes from the start)
// academy closures (js/closures-admin.js) — their days don't count as classes
const closedFor = pkg => Classes.closedDays(typeof closuresList !== 'undefined' ? closuresList : [], pkg);
const classPlan = (startIso, pkg) => Classes.plan(startIso, pkg, closedFor(pkg)); // { end, sportEnds } — التميز: football and kyokushin each get their own last class
const classEnd = (startIso, pkg) => classPlan(startIso, pkg).end;
const sportEndsTs = pl => pl.sportEnds ? { sportEnds: pl.sportEnds } : { sportEnds: firebase.firestore.FieldValue.delete() };
function autoEndDate(startId, endId) { const sv = document.getElementById(startId).value, pkg = document.getElementById(startId.replace('StartDate', 'Package'))?.value; if (!sv) return; const pl = classPlan(sv, pkg); document.getElementById(endId).value = pl.end; if (endId === 'editEndDate') { editSt = pl; renderEditClasses(); } }
const clsLeft = s => Classes.left(s);
// Firestore writes can hang on a weak connection — never leave a button spinning forever
const withTimeout = (p, ms = 15000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const SLOW_MSG = '❌ الاتصال ضعيف ولم يتأكد الحفظ — تحقق من الإنترنت واضغط حفظ مرة أخرى';
function calcDaysLeft(s) { if (s.frozen) return null; /* frozen: no end date counting */ const e = toD(s.subscriptionEnd); return e ? Math.ceil((e - new Date()) / 864e5) : null; }
const dayKey = d => (d instanceof Date ? d : new Date(d)).toISOString().split('T')[0];
const pausesOf = s => Array.isArray(s.pauses) ? s.pauses : (s.pauseStart ? [{ date: dayKey(toD(s.pauseStart)), end: dayKey(toD(s.pauseEnd || s.pauseStart)) }] : []);
function isPausedNow(s) { const t = dayKey(new Date()); return pausesOf(s).some(p => p.date === t || (p.end && t >= p.date && t <= p.end)); }
const ST = { active: ['ok', '✅ نشط'], pending_review: ['gold', '📝 مراجعة'], approved: ['info', '💳 بانتظار الدفع'], pending_payment: ['info', '💳 بانتظار الدفع'], rejected: ['bad', '⛔ مرفوض'], expired: ['bad', '❌ منتهي'], cancelled: ['bad', '🚫 ملغي'] };
const cardClass = s => s.status === 'active' ? (isPausedNow(s) ? 's-paused' : 's-active') : s.status === 'pending_review' ? 's-pending' : (s.status === 'approved' || s.status === 'pending_payment') ? 's-approved' : 's-bad';

// ---------- NAV ----------
function go(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.dataset.page === page));
  document.querySelectorAll('.tab[data-page]').forEach(t => t.classList.toggle('on', t.dataset.page === page));
  document.getElementById('adminPageTitle').textContent = TITLES[page] || '';
  document.getElementById('headSub').textContent = SUBS[page] || '';
  const fab = document.querySelector('.fab'); if (fab) { fab.textContent = page === 'finance' ? '💸' : page === 'trips' ? '🚌' : '+'; fab.onclick = page === 'finance' ? () => openTx() : page === 'trips' ? () => openTrip() : () => go('add'); }
  if (page === 'notify') annRender();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function showAdminSection(n) { go(n === 'subscriptions' ? 'members' : n); }

// ---------- STATS ----------
function renderStats() {
  const now = new Date();
  const active = allSubscriptions.filter(s => s.status === 'active');
  const expiring = active.filter(s => { const d = calcDaysLeft(s); return d !== null && d >= 0 && d <= 7; });
  const pending = allSubscriptions.filter(s => s.status === 'pending_review').length;
  const rev = allSubscriptions.filter(s => { const c = toD(s.createdAt); return c && c.getMonth() === now.getMonth() && c.getFullYear() === now.getFullYear() && s.status === 'active'; }).reduce((a, s) => a + (+s.amount || 0), 0);
  set('statPending', pending); set('statActive', active.length); set('statExpiring', expiring.length);
  set('statExpired', allSubscriptions.filter(s => s.status === 'expired').length);
  set('statPaused', allSubscriptions.filter(s => s.frozen || isPausedNow(s)).length + (pauseRequests().length ? ' +' + pauseRequests().length : '')); if (typeof finNetNow === 'function') set('statRevenue', finNetNow()); else set('statRevenue', rev.toFixed(0));
  ['reviewBadge', 'tabReviewDot'].forEach(id => { const b = document.getElementById(id); if (b) { b.textContent = pending; b.style.display = pending ? 'inline-flex' : 'none'; } });
}
function set(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

// ---------- MEMBER CARD ----------
function memberCard(s, opts = {}) {
  const days = calcDaysLeft(s);
  const st = ST[s.status] || ['copper', s.status];
  const cl = s.status === 'active' && days !== null && days >= 0 ? clsLeft(s) : 0;
  const daysChip = s.status !== 'active' || days === null ? '' : days < 0 ? `<span class="chip bad">منتهي</span>` : `<span class="chip ${cl <= 2 ? 'bad' : cl <= 4 ? 'warn' : 'ok'}">🎯 ${cl} حصة متبقية</span>${sportChips(s)}`;
  const paused = s.frozen ? `<span class="chip info">🩹 مجمّد منذ ${fmtIso(s.frozen.since)} · ${Classes.left(s)} حصة محفوظة</span>` : isPausedNow(s) ? `<span class="chip info">⏸️ متوقف اليوم</span>` : (Classes.own(pausesOf(s)).length ? `<span class="chip">⏸️ ${Classes.own(pausesOf(s)).length}/${Classes.pauseLimit(s)}</span>` : '');
  const actions = [];
  if (s.status === 'pending_review') actions.push(`<button class="abtn ok" onclick="openApprove('${s.id}')">✅ موافقة</button><button class="abtn bad" onclick="rejectRequest('${s.id}')">⛔ رفض</button>`);
  if (s.status === 'approved' || s.status === 'pending_payment') actions.push(`<button class="abtn ok" onclick="activateSubscription('${s.id}')">▶️ تفعيل</button>`);
  if (s.status === 'active' && days !== null && days <= 7) actions.push(`<button class="abtn wa" onclick="sendWhatsAppReminder('${s.phone}','${s.childName}',${days})">📲 تذكير</button>`);
  if (s.status === 'expired' || (s.status === 'active' && days !== null && days <= 7)) actions.push(`<button class="abtn primary" onclick="sendRenewalLink('${s.id}')">📲 رابط التجديد</button>`);
  if (s.status === 'expired') actions.push(`<button class="abtn ok" onclick="activateSubscription('${s.id}')">🔄 تجديد يدوي</button>`);
  actions.push(`<button class="abtn" onclick="viewSurvey('${s.id}')">👁️</button><button class="abtn" onclick="openEditModal('${s.id}')">✏️ تعديل</button><button class="abtn wa" onclick="window.open('https://wa.me/965${s.phone}','_blank')">💬</button>`);
  if (opts.del) actions.push(`<button class="abtn bad" onclick="deleteSubscription('${s.id}')">🗑️</button>`);
  return `<div class="mcard ${cardClass(s)}">
    <div class="mcard-top">
      <div><div class="mcard-name">${s.childName || '--'}<small>${s.childAge ? s.childAge + ' سنة' : ''}</small></div><div class="mcard-sub">👤 ${s.parentName || '--'} · <a href="https://wa.me/965${s.phone}" target="_blank" dir="ltr" style="color:var(--copper);font-weight:800">${s.phone || '--'}</a></div></div>
      <span class="chip ${st[0]}">${st[1]}</span>
    </div>
    <div class="mcard-meta"><span class="chip copper">${PKG_ICON[s.packageType] || '📦'} ${PKG_NAMES[s.packageType] || s.packageName || '--'} · ${s.amount || '--'} د.ك</span>${daysChip}${paused}${s.loyaltyMember ? '<span class="chip gold">🏅 أسرة سلام</span>' : ''}${s.subscriptionEnd && s.status === 'active' ? `<span class="chip">ينتهي ${fmtDate(s.subscriptionEnd)}</span>` : ''}</div>
    <div class="mcard-actions">${actions.join('')}</div>
  </div>`;
}
const emptyBox = (ico, txt) => `<div class="empty"><b>${ico}</b>${txt}</div>`;

function renderRecent() { document.getElementById('recentList').innerHTML = allSubscriptions.length ? allSubscriptions.slice(0, 5).map(s => memberCard(s)).join('') : emptyBox('📭', 'لا توجد اشتراكات بعد'); }

// ---------- MEMBERS + FILTERS ----------
function setFilter(v) { document.getElementById('filterStatus').value = v; document.querySelectorAll('#statusSegs .seg').forEach(b => b.classList.toggle('on', b.dataset.v === v)); filterSubscriptions(); }
function setPkg(v) { document.getElementById('filterPackage').value = v; document.querySelectorAll('#pkgSegs .seg').forEach(b => b.classList.toggle('on', b.dataset.v === v)); filterSubscriptions(); }
function filterSubscriptions() {
  const st = document.getElementById('filterStatus').value, pk = document.getElementById('filterPackage').value, q = (document.getElementById('searchInput').value || '').toLowerCase();
  let list = allSubscriptions;
  if (st !== 'all') list = list.filter(s => st === 'approved' ? (s.status === 'approved' || s.status === 'pending_payment') : s.status === st);
  if (pk !== 'all') list = list.filter(s => (s.packageType || '').startsWith(pk));
  if (q) list = list.filter(s => (s.childName || '').toLowerCase().includes(q) || (s.parentName || '').toLowerCase().includes(q) || (s.phone || '').includes(q));
  document.getElementById('allSubsList').innerHTML = list.length ? list.map(s => memberCard(s, { del: true })).join('') : emptyBox('🔍', 'لا توجد نتائج');
}

// ---------- EXPIRING ----------
function renderExpiring() {
  const list = allSubscriptions.filter(s => s.status === 'active' && calcDaysLeft(s) !== null && calcDaysLeft(s) >= 0 && calcDaysLeft(s) <= 7).sort((a, b) => calcDaysLeft(a) - calcDaysLeft(b));
  document.getElementById('expiringList').innerHTML = list.length ? list.map(s => memberCard(s)).join('') : emptyBox('✅', 'لا توجد اشتراكات تنتهي قريباً');
}

// 3-day warning: banner on the home page + one notification per day
function expiryAlert() {
  const soon = allSubscriptions.filter(s => s.status === 'active' && (d => d !== null && d >= 0 && d <= 3)(calcDaysLeft(s))).sort((a, b) => calcDaysLeft(a) - calcDaysLeft(b));
  const el = document.getElementById('expAlert'); if (!el) return;
  const left = s => { const d = calcDaysLeft(s); return d === 0 ? 'ينتهي اليوم' : `${d} يوم`; };
  el.innerHTML = soon.length ? `<div class="exp-alert" onclick="go('expiring')"><b>⏳ ${soon.length} اشتراك ينتهي خلال 3 أيام</b><small>${soon.slice(0, 4).map(s => `${s.childName} (${left(s)})`).join('، ')}${soon.length > 4 ? '…' : ''}</small><span>أرسل رابط التجديد ←</span></div>` : '';
  if (!soon.length) return;
  try { const k = 'expAlert-' + todayIso(); if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (_) { return; }
  Notif.show('⏳ اشتراكات تنتهي خلال 3 أيام', soon.map(s => `${s.childName} (${left(s)})`).join('، '), 'dashboard.html');
}

// ---------- PAUSED ----------
function pauseRequests() { const out = []; allPortals.forEach(p => (p.pauseRequests || []).forEach((r, i) => { if (r.status === 'pending') out.push({ ...r, phone: p.id, idx: i, parentName: p.parentName }); })); return out; }
function renderPaused() {
  const reqs = pauseRequests();
  const reqHtml = reqs.length ? `<div class="page-title" style="margin-top:0"><h3>🕒 طلبات إيقاف بانتظار الموافقة</h3><span>${reqs.length}</span></div>` + reqs.map(r => { const s = allSubscriptions.find(x => x.id === r.subId); const used = s ? Classes.own(pausesOf(s)).length : 0; return `<div class="mcard s-pending"><div class="mcard-top"><div><div class="mcard-name">${r.childName}</div><div class="mcard-sub">👤 ${r.parentName || ''} · <span dir="ltr">${r.phone}</span></div></div><span class="chip gold">🕒 طلب</span></div><div class="mcard-meta"><span class="chip info">📅 ${r.start}</span><span class="chip">يوم واحد</span><span class="chip ${used >= Classes.pauseLimit(s) ? 'bad' : ''}">مستخدم ${used}/${Classes.pauseLimit(s)}</span>${r.reason ? `<span class="chip">📝 ${r.reason}</span>` : ''}</div><div class="mcard-actions"><button class="abtn ok" style="flex:2" onclick="approvePause('${r.phone}',${r.idx})">✅ موافقة (+1 يوم)</button><button class="abtn bad" onclick="rejectPause('${r.phone}',${r.idx})">⛔ رفض</button><button class="abtn wa" onclick="window.open('https://wa.me/965${r.phone}','_blank')">💬</button></div></div>`; }).join('') + '<div class="page-title"><h3>⏸️ الإيقافات هذا الشهر</h3></div>' : '';
  const list = allSubscriptions.filter(s => pausesOf(s).length).sort((a, b) => pausesOf(b).length - pausesOf(a).length);
  document.getElementById('pausedList').innerHTML = reqHtml + (list.length ? list.map(s => `<div class="mcard ${isPausedNow(s) ? 's-paused' : ''}"><div class="mcard-top"><div><div class="mcard-name">${s.childName}</div><div class="mcard-sub">👤 ${s.parentName} · <span dir="ltr">${s.phone}</span></div></div>${isPausedNow(s) ? '<span class="chip info">⏸️ متوقف اليوم</span>' : `<span class="chip">${Classes.own(pausesOf(s)).length}/${Classes.pauseLimit(s)}${pausesOf(s).some(p => p.closure) ? " · 🏖️" : ""}</span>`}</div>
      <div class="mcard-meta">${pausesOf(s).map(p => `<span class="chip ${p.date === dayKey(new Date()) ? 'info' : p.date > dayKey(new Date()) ? 'gold' : 'ok'}">${p.closure ? '🏖️' : '📅'} ${p.date}${p.reason ? ' · ' + p.reason : ''}</span>`).join('')}<span class="chip copper">${PKG_NAMES[s.packageType] || ''}</span></div>
      <div class="mcard-actions"><button class="abtn primary" onclick="openEditModal('${s.id}',true)">✏️ تعديل الإيقافات</button><button class="abtn wa" onclick="window.open('https://wa.me/965${s.phone}','_blank')">💬 واتساب</button></div></div>`).join('') : emptyBox('⏸️', 'لا توجد إيقافات'));
}
async function approvePause(phone, idx) {
  const p = allPortals.find(x => x.id === phone); const r = p?.pauseRequests?.[idx]; if (!r) return;
  const s = allSubscriptions.find(x => x.id === r.subId); if (!s) return showToast('❌ الاشتراك غير موجود');
  const used = pausesOf(s); if (Classes.own(used).length >= Classes.pauseLimit(s)) return showToast(`❌ استنفد ${Classes.pauseLimit(s)} إيقافات في هذا الاشتراك`);
  if (!confirm(`الموافقة على إيقاف ${s.childName} يوم ${r.start}؟ ستُضاف حصة في نهاية الاشتراك.`)) return;
  const mv = s.subscriptionEnd ? Classes.move(Classes.stateOf(s), s.packageType, Classes.sportOf(r.start, s.packageType), 1) : null, ne = mv ? Classes.toDate(mv.end) : null; // +1 class of that day's sport
  const reqs = p.pauseRequests.slice(); reqs[idx] = { ...r, status: 'approved', decidedAt: new Date().toISOString() };
  try {
    await db.collection('subscriptions').doc(s.id).update({ pauses: [...used, { date: r.start, reason: r.reason || '', approvedAt: new Date().toISOString() }], pauseUsed: Classes.own(used).length + 1 >= Classes.pauseLimit(s), ...(ne ? { subscriptionEnd: firebase.firestore.Timestamp.fromDate(ne), ...(mv.sportEnds ? { sportEnds: mv.sportEnds } : {}) } : {}) });
    await db.collection('portal').doc(phone).update({ pauseRequests: reqs }); await PortalSync.syncPhone(db, phone);
    pushParents([{ phone, title: '✅ تمت الموافقة على الإيقاف', body: `إيقاف ${s.childName} يوم ${r.start} — أُضيفت حصة في نهاية الاشتراك.` }]);
    window.open('https://wa.me/965' + phone + '?text=' + encodeURIComponent(`تمت الموافقة على إيقاف اشتراك ${s.childName} يوم ${r.start} ✅\nتمت إضافة حصة في نهاية الاشتراك${ne ? ' — آخر حصة الآن ' + ne.toLocaleDateString('ar-KW') : ''}.\nالمتبقي من الإيقافات هذا الشهر: ${Math.max(0, Classes.pauseLimit(s) - 1 - Classes.own(used).length)}\nأكاديمية سلام`), '_blank');
    showToast('✅ تمت الموافقة'); await loadAllData();
  } catch (e) { showToast('❌ ' + e.message); }
}
async function rejectPause(phone, idx) {
  const p = allPortals.find(x => x.id === phone); const r = p?.pauseRequests?.[idx]; if (!r) return;
  const reason = prompt('سبب الرفض (اختياري):', ''); if (reason === null) return;
  const reqs = p.pauseRequests.slice(); reqs[idx] = { ...r, status: 'rejected', decidedAt: new Date().toISOString(), adminNote: reason };
  await db.collection('portal').doc(phone).update({ pauseRequests: reqs });
  pushParents([{ phone, title: 'طلب الإيقاف', body: `لم يُقبل إيقاف ${r.childName} يوم ${r.start}${reason ? ' — ' + reason : ''}` }]);
  if (reason) window.open('https://wa.me/965' + phone + '?text=' + encodeURIComponent(`بخصوص طلب إيقاف اشتراك ${r.childName}: للأسف لا يمكن قبوله حالياً.\n${reason}\nأكاديمية سلام 93000607`), '_blank');
  showToast('تم الرفض'); await loadAllData();
}
async function cancelPause(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return; const used = pausesOf(s); if (!used.length) return;
  const last = used[used.length - 1];
  if (!confirm(`إلغاء إيقاف ${s.childName} يوم ${last.date}؟ ستُحذف الحصة المضافة في نهاية الاشتراك.`)) return;
  const mv = s.subscriptionEnd ? Classes.move(Classes.stateOf(s), s.packageType, Classes.sportOf(last.date, s.packageType), -1) : null, end = mv ? Classes.toDate(mv.end) : null;
  try { await db.collection('subscriptions').doc(id).update({ ...(mv && mv.sportEnds ? { sportEnds: mv.sportEnds } : {}), pauses: used.slice(0, -1), pauseUsed: false, pauseStart: firebase.firestore.FieldValue.delete(), pauseEnd: firebase.firestore.FieldValue.delete(), ...(end ? { subscriptionEnd: firebase.firestore.Timestamp.fromDate(end) } : {}) }); await PortalSync.syncPhone(db, s.phone); showToast('تم إلغاء الإيقاف'); await loadAllData(); } catch (e) { showToast('❌ ' + e.message); }
}

// ---------- REVIEW ----------
function surveyBody(s) {
  return `<div class="kv">
    <div><label>📱 الهاتف</label><a href="https://wa.me/965${s.phone}" target="_blank" dir="ltr">${s.phone || '--'}</a>${s.phone2 ? ` · <a href="https://wa.me/965${s.phone2}" target="_blank" dir="ltr">${s.phone2}</a>` : ''}</div>
    <div><label>📧 البريد</label>${s.email || '--'}</div>
    <div><label>🎂 الميلاد</label><span dir="ltr">${s.birthDate || '--'}</span>${s.childAge ? ` (${s.childAge} سنة)` : ''}</div>
    <div><label>🏆 البطولات</label>${s.tournamentsConsent || '--'}</div>
    <div><label>📣 عرف عنا من</label>${s.heardFrom || '--'}</div>
    <div class="w"><label>🩺 مشاكل صحية</label>${s.healthIssues || '--'}</div>
    <div class="w"><label>🤧 حساسية</label>${s.allergies || '--'}</div>
    <div class="w"><label>🎯 سبب التسجيل</label>${s.reason || '--'}</div>
    ${s.notes ? `<div class="w"><label>📝 ملاحظات</label>${s.notes}</div>` : ''}${s.adminNote ? `<div class="w"><label>🗒️ ملاحظة الإدارة</label>${s.adminNote}</div>` : ''}
  </div>`;
}
function renderReview() {
  const list = allSubscriptions.filter(s => s.status === 'pending_review');
  set('reviewCount', list.length ? list.length + ' طلب' : '');
  document.getElementById('reviewList').innerHTML = heardSummary() + (list.length ? list.map(s => `<div class="mcard s-pending">
    <div class="mcard-top"><div><div class="mcard-name">${s.childName}<small>${s.childAge ? s.childAge + ' سنة' : ''}</small></div><div class="mcard-sub">👤 ${s.parentName} · ${fmtDate(s.createdAt)}</div></div><span class="chip gold">📝 جديد</span></div>
    <div class="mcard-meta"><span class="chip copper">${PKG_ICON[s.packageType] || ''} ${s.packageName || ''} · ${s.amount} د.ك</span>${s.loyaltyMember ? '<span class="chip gold">🏅 أسرة سلام</span>' : ''}${s.photoAt ? `<span class="chip info" style="cursor:pointer" onclick="openEditModal('${s.id}')">📷 أرفق صورة</span>` : ''}</div>
    ${surveyBody(s)}
    <div class="mcard-actions"><button class="abtn ok" style="flex:2" onclick="openApprove('${s.id}')">✅ موافقة</button><button class="abtn bad" onclick="rejectRequest('${s.id}')">⛔ رفض</button><button class="abtn wa" onclick="window.open('https://wa.me/965${s.phone}?text=${encodeURIComponent('مرحباً ' + s.parentName + '، بخصوص طلب تسجيل ' + s.childName + ' في أكاديمية سلام')}','_blank')">💬</button></div>
  </div>`).join('') : emptyBox('🎉', 'لا توجد طلبات بانتظار المراجعة'));
}
// 📣 How families heard about the academy (from the registration form) — where to focus marketing
function heardSummary() {
  const c = {}; allSubscriptions.forEach(s => { if (s.heardFrom) { const k = s.heardFrom.startsWith('أخرى') ? 'أخرى' : s.heardFrom; c[k] = (c[k] || 0) + 1; } });
  const rows = Object.entries(c).sort((x, y) => y[1] - x[1]); if (!rows.length) return '';
  const total = rows.reduce((t, r) => t + r[1], 0);
  return `<div class="card" style="margin-bottom:12px"><div style="font-weight:800;margin-bottom:8px">📣 كيف عرفوا عن الأكاديمية <small style="color:var(--text-light);font-weight:600">(${total} تسجيل)</small></div>${rows.map(([k, n]) => `<div class="bar"><div style="display:flex;justify-content:space-between;font-size:.85rem;font-weight:700"><span>${k}</span><span>${n} · ${Math.round(n * 100 / total)}%</span></div><div class="b"><i style="width:${n * 100 / total}%"></i></div></div>`).join('')}</div>`;
}
function viewSurvey(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const st = ST[s.status] || ['copper', s.status];
  document.getElementById('detailBody').innerHTML = `<h3>${s.childName}</h3><p class="sub">👤 ${s.parentName} · <span class="chip ${st[0]}">${st[1]}</span></p>
    <div class="mcard-meta" style="margin:0 0 6px"><span class="chip copper">${s.packageName || ''} · ${s.amount} د.ك</span>${s.subscriptionStart ? `<span class="chip">من ${fmtDate(s.subscriptionStart)}</span><span class="chip">إلى ${fmtDate(s.subscriptionEnd)}</span>` : ''}</div>
    ${surveyBody(s)}<button class="btn ghost" style="margin-top:14px" onclick="document.getElementById('detailModal').classList.remove('open')">إغلاق</button>`;
  document.getElementById('detailModal').classList.add('open');
}
function openApprove(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  document.getElementById('apId').value = id; document.getElementById('apName').textContent = `${s.childName} — ${s.packageName}`;
  document.getElementById('apAmount').value = s.loyaltyMember && s.packageType === 'excellence' ? 100 : (s.amount || '');
  document.getElementById('apStart').value = new Date().toISOString().split('T')[0]; document.getElementById('apNote').value = '';
  document.getElementById('approveModal').classList.add('open');
}
function closeApprove() { document.getElementById('approveModal').classList.remove('open'); }
async function confirmApprove() {
  const id = document.getElementById('apId').value; const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const amount = parseFloat(document.getElementById('apAmount').value) || s.amount, note = document.getElementById('apNote').value.trim();
  const start = new Date(document.getElementById('apStart').value); const end = Classes.toDate(classEnd(document.getElementById('apStart').value, s.packageType));
  try {
    await db.collection('subscriptions').doc(id).update({ status: 'approved', amount, adminNote: note, approvedAt: firebase.firestore.FieldValue.serverTimestamp(), plannedStart: firebase.firestore.Timestamp.fromDate(start), plannedEnd: firebase.firestore.Timestamp.fromDate(end) });
    closeApprove(); await PortalSync.syncPhone(db, s.phone);
    const payLink = `${SITE_BASE}client/login.html?phone=${s.phone}&go=pay`; // opens the pay page with this package already selected
    const msg = `السلام عليكم ${s.parentName} 👋\n\nيسعدنا إبلاغكم بالموافقة على تسجيل ${s.childName} في أكاديمية سلام 🏆\n\n📦 الباقة: ${s.packageName}\n💰 الرسوم الشهرية: ${amount} د.ك\n📅 بداية الاشتراك: ${start.toLocaleDateString('ar-KW')}\n🔢 عدد الحصص: ${classTxt(s.packageType)}\n⏸️ يمكنكم ${pauseTxt(s.packageType)} عبر حسابكم${note ? '\n' + note : ''}\n\nلإتمام التسجيل ادفع الرسوم عبر كي نت من هذا الرابط (يفتح صفحة الدفع مباشرة):\n${payLink}\n\nسيتم تفعيل الاشتراك فور استلام الدفع.\n\nأكاديمية سلام — معاً نحو بناء جيل واثق ومميز 💪\n93000607`;
    window.open('https://wa.me/965' + s.phone + '?text=' + encodeURIComponent(msg), '_blank');
    showToast('✅ تمت الموافقة'); await loadAllData();
  } catch (e) { showToast('❌ ' + e.message); }
}
async function rejectRequest(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const reason = prompt('سبب الرفض (يُرسل للأهل عبر واتساب، اتركه فارغاً لعدم الإرسال):', ''); if (reason === null) return;
  try {
    await db.collection('subscriptions').doc(id).update({ status: 'rejected', adminNote: reason, rejectedAt: firebase.firestore.FieldValue.serverTimestamp() });
    await PortalSync.syncPhone(db, s.phone);
    if (reason) window.open('https://wa.me/965' + s.phone + '?text=' + encodeURIComponent(`السلام عليكم ${s.parentName}،\n\nنشكركم على اهتمامكم بأكاديمية سلام. للأسف لا يمكننا قبول طلب تسجيل ${s.childName} حالياً.\n\nالسبب: ${reason}\n\nللاستفسار: 93000607`), '_blank');
    showToast('تم رفض الطلب'); await loadAllData();
  } catch (e) { showToast('❌ ' + e.message); }
}
async function activateSubscription(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  if (!confirm(`تأكيد استلام الدفع وتفعيل اشتراك ${s.childName} (${classTxt(s.packageType)})؟`)) return;
  const start = s.status === 'expired' ? new Date() : (toD(s.plannedStart) || new Date()); const pl = classPlan(Classes.key(start), s.packageType), end = Classes.toDate(pl.end);
  try {
    await db.collection('subscriptions').doc(id).update({ ...sportEndsTs(pl), status: 'active', paidPeriods: firebase.firestore.FieldValue.arrayUnion(Classes.key(start)), subscriptionStart: firebase.firestore.Timestamp.fromDate(start), subscriptionEnd: firebase.firestore.Timestamp.fromDate(end), daysRemaining: 30, paidAt: firebase.firestore.FieldValue.serverTimestamp(), pauseUsed: false, extraPauses: firebase.firestore.FieldValue.delete(), pauses: Classes.closurePauses(closedFor(s.packageType), Classes.key(start), Classes.key(end)), pauseStart: firebase.firestore.FieldValue.delete(), pauseEnd: firebase.firestore.FieldValue.delete() });
    await recordIncomeForSub(s, s.amount); await PortalSync.syncPhone(db, s.phone);
    sendWelcomeWhatsApp(s.phone, s.childName, s.packageName, start, s.packageType); showToast('✅ تم التفعيل'); await loadAllData();
  } catch (e) { showToast('❌ ' + e.message); }
}

// ---------- EDIT ----------
function fillEditPackages(s) {
  const sel = document.getElementById('editPackage');
  sel.innerHTML = [...document.getElementById('newPackage').options].filter(o => o.value).map(o => o.outerHTML).join('');
  if (s.packageType && ![...sel.options].some(o => o.value === s.packageType)) sel.insertAdjacentHTML('beforeend', `<option value="${s.packageType}" data-name="${s.packageName || ''}">${PKG_NAMES[s.packageType] || s.packageName || s.packageType}</option>`);
  sel.value = s.packageType || '';
}
let editPauses = [];
function renderEditPauses() {
  document.getElementById('editPauses').innerHTML = editPauses.length ? editPauses.map((p, i) => `<div class="pause-row"><input type="date" value="${p.date || ''}" onchange="editPauses[${i}].date=this.value"/><input type="text" value="${(p.reason || '').replace(/"/g, '&quot;')}" placeholder="السبب" onchange="editPauses[${i}].reason=this.value"/><button type="button" onclick="removeEditPause(${i})" title="حذف">🗑️</button></div>`).join('') : '<div class="hint">لا توجد إيقافات</div>';
  document.getElementById('editPauseCount').textContent = `${Classes.own(editPauses).length}/${editPauseMax()}`;
  renderEditClasses();
}
// ---------- CLASSES LEFT PER SPORT (edit sheet) ----------
// التميز: football and kyokushin each have their own last class; the admin can add / remove classes of each
let editSt = { end: '', sportEnds: null };
const editPkg = () => document.getElementById('editPackage').value;
const editState = () => Classes.stateOf({ packageType: editPkg(), subscriptionEnd: editSt.end, sportEnds: editSt.sportEnds }); // normalised for the chosen package
const editSportOf = k => (k && Classes.sportOf(k, editPkg())) || Classes.sportsOf(editPkg())[0] || null;
function editClassMove(sp, n) {
  const st = editState(); if (!st.end) return showToast('حدد تاريخ النهاية أولاً');
  editSt = Classes.move(st, editPkg(), sp, n); document.getElementById('editEndDate').value = editSt.end; renderEditClasses();
}
function editEndTyped() { editSt = { end: document.getElementById('editEndDate').value, sportEnds: null }; renderEditClasses(); }
function renderEditClasses() {
  const el = document.getElementById('editClasses'); if (!el) return;
  const st = editState(), pkg = editPkg(); if (!st.end) { el.innerHTML = '<small style="color:var(--text-light)">حدد تاريخ النهاية</small>'; return; }
  const c = Classes.leftBy({ packageType: pkg, subscriptionEnd: st.end, sportEnds: st.sportEnds, pauses: editPauses }) || {};
  const row = (sp, label, n, last) => `<div class="cls-row"><span class="l">${label}<small>آخر حصة ${fmtIso(last)}</small></span><button type="button" onclick="editClassMove(${sp ? `'${sp}'` : 'null'},-1)">−</button><b>${n}</b><button type="button" onclick="editClassMove(${sp ? `'${sp}'` : 'null'},1)">+</button></div>`;
  el.innerHTML = st.sportEnds ? Object.keys(st.sportEnds).map(sp => row(sp, `${Classes.SPORTS[sp].icon} ${Classes.SPORTS[sp].name}`, c[sp] || 0, st.sportEnds[sp])).join('')
    : row(Classes.sportsOf(pkg)[0] || null, '🎯 الحصص', c._ || 0, st.end);
}
const fmtIso = k => k ? new Date(k + 'T00:00:00Z').toLocaleDateString('ar-KW', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—';
// member card: ⚽ 4 كرة القدم · 🥋 12 الكيوكشن
function sportChips(s) {
  if (!Classes.isSplit(s.packageType) || !s.subscriptionEnd) return '';
  const c = Classes.leftBy(s) || {}; return Classes.sportsOf(s.packageType).map(sp => `<span class="chip">${Classes.SPORTS[sp].icon} ${c[sp] || 0} ${Classes.SPORTS[sp].name}</span>`).join('');
}
function shiftEditEnd(days) { const e = document.getElementById('editEndDate'); if (e.value) e.value = addDaysIso(e.value, days); }
let editExtra = 0; // extra pauses for this subscription (no date — the parent chooses)
const editPauseMax = () => Classes.pauses(document.getElementById('editPackage').value) + editExtra;
function setEditExtra(d) { editExtra = Math.max(0, Math.min(10, editExtra + d)); document.getElementById('editExtra').textContent = editExtra; renderEditPauses(); }
function addEditPause() {
  if (Classes.own(editPauses).length >= editPauseMax() && !confirm(`استخدم ${Classes.own(editPauses).length} من ${editPauseMax()} إيقاف هذا الشهر. إضافة إيقاف آخر على أي حال؟`)) return;
  editPauses.push({ date: todayIso(), reason: '', approvedAt: new Date().toISOString(), by: 'admin' }); editClassMove(editSportOf(todayIso()), 1); renderEditPauses();
  showToast('➕ أُضيف إيقاف — أُضيفت حصة في النهاية');
}
function removeEditPause(i) { const [p] = editPauses.splice(i, 1); editClassMove(editSportOf(p && p.date), -1); renderEditPauses(); showToast('🗑️ حُذف الإيقاف — أُرجعت حصة من النهاية'); }
function openEditModal(id, toPauses) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return; { const pb = document.getElementById('editPaid'); if (pb) pb.checked = false; }
  const set = (k, val) => document.getElementById(k).value = val ?? '';
  set('editSubId', id); document.getElementById('editName').textContent = `${s.childName} — ${s.packageName || ''}`;
  set('editChildName', s.childName); set('editChildAge', s.childAge); set('editParentName', s.parentName); set('editPhone', s.phone); set('editEmail', s.email);
  fillEditPackages(s); set('editAmount', s.amount);
  set('editStatus', s.status || 'active'); set('editNotes', s.notes);
  set('editStartDate', isoDate(s.subscriptionStart)); set('editEndDate', isoDate(s.subscriptionEnd));
  editPauses = pausesOf(s).map(p => ({ ...p })); editSt = Classes.stateOf(s); editExtra = Math.max(0, +s.extraPauses || 0); document.getElementById('editExtra').textContent = editExtra; renderEditPauses(); renderEditFreeze(s); loadEditPhoto(s);
  document.getElementById('editModal').classList.add('open');
  const sh = document.querySelector('#editModal .sheet'); if (toPauses) setTimeout(() => document.getElementById('editPauses').scrollIntoView({ block: 'center' }), 50); else sh.scrollTop = 0;
}
// ---------- OPEN-ENDED FREEZE (injury): no end date — the classes left are kept until the admin resumes ----------
function renderEditFreeze(s) {
  const el = document.getElementById('editFreeze'); if (!el) return;
  if (s.frozen) { el.innerHTML = `<div><b>🩹 الاشتراك مجمّد منذ ${fmtIso(s.frozen.since)}</b><small>${s.frozen.reason ? s.frozen.reason + ' · ' : ''}الحصص المحفوظة: ${Classes.left(s)} — لا ينتهي الاشتراك ولا تُحسب الحصص حتى الاستئناف</small></div><button type="button" class="btn ok" onclick="resumeSub('${s.id}', this)">▶️ استئناف الاشتراك من اليوم</button>`; return; }
  if (s.status !== 'active') { el.innerHTML = '<div><b>🩹 تجميد مفتوح</b><small>متاح للاشتراكات النشطة فقط</small></div>'; return; }
  el.innerHTML = `<div><b>🩹 تجميد حتى إشعار آخر</b><small>مثلاً عند الإصابة — تُحفظ الحصص المتبقية ولا ينتهي الاشتراك حتى تضغط استئناف</small></div>
    <div class="fg2"><div class="fg"><label>من تاريخ</label><input type="date" id="freezeSince" value="${todayIso()}"/></div><div class="fg"><label>السبب</label><input type="text" id="freezeReason" placeholder="مثال: إصابة"/></div></div>
    <button type="button" class="btn bad" onclick="freezeSub('${s.id}', this)">🩹 تجميد الاشتراك</button>`;
}
async function freezeSub(id, btn) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const since = v('freezeSince') || todayIso(), reason = v('freezeReason').trim();
  const fz = { ...Classes.freeze(s, since), reason, at: new Date().toISOString() }, n = Object.values(fz.by).reduce((a, b) => a + b, 0);
  if (!confirm(`تجميد اشتراك ${s.childName} من ${fmtIso(since)}؟

تُحفظ ${n} حصة، ولا ينتهي الاشتراك حتى تضغط "استئناف".
الإيقافات بعد هذا التاريخ تُلغى.`)) return;
  btn.disabled = true; btn.textContent = '⏳ جاري التجميد...';
  try {
    await withTimeout(db.collection('subscriptions').doc(id).update({ frozen: fz, pauses: pausesOf(s).filter(p => p.date < since) }));
    closeEditModal(); showToast('🩹 تم تجميد الاشتراك'); withTimeout(PortalSync.syncPhone(db, s.phone)).catch(e => console.warn('sync', e)); loadAllData();
  } catch (e) { showToast(e.message === 'timeout' ? SLOW_MSG : '❌ ' + e.message); btn.disabled = false; btn.textContent = '🩹 تجميد الاشتراك'; }
}
async function resumeSub(id, btn) {
  const s = allSubscriptions.find(x => x.id === id); if (!s || !s.frozen) return;
  const r = Classes.resume(s, todayIso()), n = Classes.left(s);
  if (!confirm(`استئناف اشتراك ${s.childName} من اليوم؟

${n} حصة محفوظة — آخر حصة: ${fmtIso(r.end)}`)) return;
  btn.disabled = true; btn.textContent = '⏳ جاري الاستئناف...';
  const end = Classes.toDate(r.end);
  try {
    await withTimeout(db.collection('subscriptions').doc(id).update({ subscriptionEnd: firebase.firestore.Timestamp.fromDate(end), sportEnds: r.sportEnds || firebase.firestore.FieldValue.delete(), daysRemaining: Math.max(0, Math.ceil((end - new Date()) / 864e5)), frozen: firebase.firestore.FieldValue.delete(), freezeHistory: firebase.firestore.FieldValue.arrayUnion({ since: s.frozen.since, until: todayIso(), reason: s.frozen.reason || '' }) }));
    closeEditModal(); showToast('▶️ تم استئناف الاشتراك — آخر حصة ' + fmtIso(r.end)); withTimeout(PortalSync.syncPhone(db, s.phone)).catch(e => console.warn('sync', e)); loadAllData();
  } catch (e) { showToast(e.message === 'timeout' ? SLOW_MSG : '❌ ' + e.message); btn.disabled = false; btn.textContent = '▶️ استئناف الاشتراك من اليوم'; }
}
function closeEditModal() { document.getElementById('editModal').classList.remove('open'); }
// ---------- SUBSCRIBER PHOTO: photos/{subId}.data = small JPEG (360×450); subscriptions.photoAt marks it; PortalSync copies it to the parent as kids[].photo ----------
function photoResize(file) {
  return new Promise((res, rej) => { const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const W = 360, H = 450, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
      const r = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * r, h = img.naturalHeight * r;
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, (W - w) / 2, (H - h) * 0.35, w, h); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('تعذر قراءة الصورة — جرّب صورة JPG أو PNG')); }; img.src = url; });
}
async function loadEditPhoto(s) {
  const el = document.getElementById('editPhoto'); el.innerHTML = '👦'; el.dataset.id = s.id;
  document.getElementById('editPhotoDel').style.display = s.photoAt ? '' : 'none'; if (!s.photoAt) return;
  el.innerHTML = '⏳';
  try { const d = (await db.collection('photos').doc(s.id).get()).data(); if (el.dataset.id === s.id) el.innerHTML = d && d.data ? `<img src="${d.data}" alt="">` : '👦'; } catch (e) { el.innerHTML = '👦'; console.warn('photo', e); }
}
async function pickEditPhoto(inp) {
  const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
  const id = v('editSubId'), s = allSubscriptions.find(x => x.id === id), el = document.getElementById('editPhoto'); if (!s) return;
  el.innerHTML = '⏳';
  try {
    const data = await photoResize(f), at = Date.now();
    await withTimeout(db.collection('photos').doc(id).set({ data, updatedAt: at }));
    await withTimeout(db.collection('subscriptions').doc(id).update({ photoAt: at })); s.photoAt = at;
    if (el.dataset.id === id) el.innerHTML = `<img src="${data}" alt="">`; document.getElementById('editPhotoDel').style.display = '';
    showToast('✅ حُفظت الصورة — تظهر لولي الأمر'); withTimeout(PortalSync.syncPhone(db, s.phone)).catch(e => console.warn('sync', e));
  } catch (e) { el.innerHTML = '👦'; showToast(e.message === 'timeout' ? SLOW_MSG : '❌ ' + e.message); }
}
async function deleteEditPhoto() {
  const id = v('editSubId'), s = allSubscriptions.find(x => x.id === id); if (!s || !confirm(`حذف صورة ${s.childName}؟`)) return;
  try {
    await withTimeout(db.collection('subscriptions').doc(id).update({ photoAt: firebase.firestore.FieldValue.delete() })); delete s.photoAt;
    await db.collection('photos').doc(id).delete();
    document.getElementById('editPhoto').innerHTML = '👦'; document.getElementById('editPhotoDel').style.display = 'none';
    showToast('🗑️ حُذفت الصورة'); withTimeout(PortalSync.syncPhone(db, s.phone)).catch(e => console.warn('sync', e));
  } catch (e) { showToast('❌ ' + e.message); }
}
async function saveEdit(btn) {
  const id = v('editSubId'); const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const phone = v('editPhone').replace(/\D/g, '');
  if (!v('editChildName')) return showToast('❌ اكتب اسم المشترك');
  if (phone.length !== 8) return showToast('❌ رقم الهاتف يجب أن يكون 8 أرقام');
  const sv = v('editStartDate'), ev = v('editEndDate');
  if (sv && ev && ev <= sv) return showToast('❌ تاريخ النهاية يجب أن يكون بعد البداية');
  const o = document.getElementById('editPackage').selectedOptions[0];
  const upd = { childName: v('editChildName'), parentName: v('editParentName'), phone, email: v('editEmail'), amount: +v('editAmount') || 0, status: v('editStatus'), notes: v('editNotes') };
  if (v('editChildAge')) upd.childAge = +v('editChildAge');
  if (o && o.value) { upd.packageType = o.value; upd.packageName = o.dataset.name || s.packageName || ''; }
  if (sv) upd.subscriptionStart = tsFromIso(sv);
  const est = editState(); if (ev) Object.assign(upd, est.sportEnds && est.end === ev ? { sportEnds: est.sportEnds } : { sportEnds: firebase.firestore.FieldValue.delete() }); // per-sport last classes
  if (ev) { upd.subscriptionEnd = tsFromIso(ev); upd.daysRemaining = Math.max(0, Math.ceil((new Date(ev + 'T00:00:00Z') - new Date()) / 864e5)); }
  const pauses = editPauses.filter(p => p.date).sort((a, b) => a.date.localeCompare(b.date));
  if (editExtra !== Math.max(0, +s.extraPauses || 0)) { upd.extraPauses = editExtra; upd.pauseUsed = Classes.own(pauses).length >= editPauseMax(); }
  if (JSON.stringify(pauses) !== JSON.stringify(pausesOf(s))) { upd.pauses = pauses; upd.pauseUsed = Classes.own(pauses).length >= editPauseMax(); upd.pauseStart = firebase.firestore.FieldValue.delete(); upd.pauseEnd = firebase.firestore.FieldValue.delete(); }
  const paidBox = document.getElementById('editPaid');
  if (paidBox && paidBox.checked) { // a renewal paid outside the app: one more paid period, from the first class after the old end (or today)
    const oldEnd = Classes.key(s.subscriptionEnd), t0 = Classes.today(), pk = upd.packageType || s.packageType;
    upd.paidPeriods = firebase.firestore.FieldValue.arrayUnion(oldEnd && oldEnd >= t0 && ev && ev > oldEnd ? Classes.next(oldEnd, pk) : t0);
  }
  btn.disabled = true; btn.textContent = '⏳ جاري الحفظ...';
  try {
    await withTimeout(db.collection('subscriptions').doc(id).update(upd));
    closeEditModal(); showToast('✅ تم الحفظ');
    for (const ph of new Set([s.phone, phone])) withTimeout(PortalSync.syncPhone(db, ph)).catch(e => console.warn('sync', e));
    loadAllData();
  } catch (e) { showToast(e.message === 'timeout' ? SLOW_MSG : '❌ ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '💾 حفظ التغييرات'; }
}
async function deleteSubscription(id) {
  if (!confirm('حذف هذا الاشتراك نهائياً؟')) return;
  const sdel = allSubscriptions.find(x => x.id === id);
  try { await db.collection('subscriptions').doc(id).delete(); if (sdel && sdel.photoAt) db.collection('photos').doc(id).delete().catch(() => {}); if (sdel) await PortalSync.syncPhone(db, sdel.phone); showToast('تم الحذف'); await loadAllData(); } catch (e) { showToast('❌ خطأ'); }
}

// ---------- ADD ----------
function updatePackagePrice(selId = 'newPackage', amtId = 'newAmount') { const o = document.getElementById(selId).selectedOptions[0]; if (o && o.dataset.price) document.getElementById(amtId).value = o.dataset.price; }
let pendingAddId = null; // reused when a slow save is retried, so the same subscriber is never added twice
async function saveSubscription(e) {
  e.preventDefault(); const btn = e.target.querySelector('button[type=submit]'); if (btn.disabled) return;
  btn.disabled = true; btn.textContent = '⏳ جاري الحفظ...';
  try {
    const o = document.getElementById('newPackage').selectedOptions[0];
    const sv = v('newStartDate'), pl = sv ? classPlan(sv, v('newPackage')) : null, ev = v('newEndDate') || (pl && pl.end);
    if (!o || !o.value) throw new Error('اختر الباقة');
    if (!sv) throw new Error('حدد تاريخ البداية');
    if (ev <= sv) throw new Error('تاريخ النهاية يجب أن يكون بعد البداية');
    const end = new Date(ev + 'T00:00:00Z');
    const data = { childName: v('newChildName'), childAge: +v('newChildAge'), parentName: v('newParentName'), phone: v('newPhone').replace(/\D/g, ''), email: '', packageType: o.value, packageName: o.dataset.name, amount: +v('newAmount'), paymentMethod: v('newPaymentMethod'), notes: v('newNotes'), status: 'active', termsAccepted: true, subscriptionStart: tsFromIso(sv), subscriptionEnd: tsFromIso(ev), daysRemaining: Math.max(0, Math.ceil((end - new Date()) / 864e5)), pauseUsed: false, pauses: Classes.closurePauses(closedFor(o.value), sv, ev), ...(pl && pl.sportEnds && ev === pl.end ? { sportEnds: pl.sportEnds } : {}), createdAt: firebase.firestore.FieldValue.serverTimestamp(), createdBy: 'admin', source: 'admin' };
    data.paidPeriods = typeof rebuiltPeriods === 'function' ? rebuiltPeriods(data).sort() : [sv]; if (!data.paidPeriods.length) data.paidPeriods = [sv];
    const ref = pendingAddId ? db.collection('subscriptions').doc(pendingAddId) : db.collection('subscriptions').doc(); pendingAddId = ref.id;
    await withTimeout(ref.set(data));
    pendingAddId = null;
    withTimeout(recordIncomeForSub({ id: ref.id, ...data }, data.amount, data.paymentMethod, 'inc_' + ref.id)).catch(e => console.warn('income', e));
    withTimeout(PortalSync.syncPhone(db, data.phone)).catch(e => console.warn('sync', e));
    sendWelcomeWhatsApp(data.phone, data.childName, data.packageName, new Date(sv + 'T00:00:00'), data.packageType); showToast('✅ تمت الإضافة — يمكنك تعديله من ✏️ تعديل'); clearAddForm(); loadAllData(); go('members');
  } catch (err) { showToast(err.message === 'timeout' ? SLOW_MSG : '❌ ' + err.message); }
  finally { btn.disabled = false; btn.textContent = '💾 حفظ وتفعيل الاشتراك'; }
}
function v(id) { return (document.getElementById(id).value || '').trim(); }
function clearAddForm() { ['newChildName', 'newChildAge', 'newParentName', 'newPhone', 'newPackage', 'newAmount', 'newNotes'].forEach(i => document.getElementById(i).value = ''); pendingAddId = null; document.getElementById('newStartDate').value = todayIso(); autoEndDate('newStartDate', 'newEndDate'); }
clearAddForm();

// ---------- 🔔 APP NOTIFICATIONS (sent next to every WhatsApp message; Cloud Function onParentPush delivers them) ----------
const ph8 = p => String(p || '').replace(/\D/g, '').slice(-8);
const hasApp = phone => !!((allPortals.find(p => p.id === ph8(phone)) || {}).fcmTokens || []).length;
function pushParents(messages, report) { // messages: [{ phone, title, body }]
  messages = messages.map(m => ({ ...m, phone: ph8(m.phone) })).filter(m => m.phone.length === 8 && m.body && hasApp(m.phone));
  if (!messages.length) { if (report) showToast('لا يوجد أحد من المستلمين لديه التطبيق مع الإشعارات بعد'); return; }
  db.collection('parentPushes').add({ messages, createdAt: firebase.firestore.FieldValue.serverTimestamp() }).then(ref => {
    if (!report) return;
    const off = ref.onSnapshot(d => { const x = d.data() || {}; if (!x.done) return; off(); showToast(`🔔 وصل الإشعار إلى ${x.reached} ولي أمر`); });
    setTimeout(off, 60000);
  }).catch(e => console.warn('push', e.message));
}
// short version of a WhatsApp message for the notification (no links, no signature)
const pushBody = t => String(t).split('\n').filter(l => l.trim() && !/https?:\/\//.test(l) && !/^(أكاديمية سلام|93000607|للاستفسار)/.test(l.trim())).join('\n').trim();

// ---------- WHATSAPP ----------
function sendWhatsAppReminder(phone, child, days) {
  pushParents([{ phone, title: '⏳ تذكير التجديد', body: `اشتراك ${child} ${days <= 0 ? 'انتهى' : `ينتهي خلال ${days} يوم`} — جدد الآن من التطبيق بالضغط على «ادفع».` }]);
  const msg = `مرحباً 👋\n\nنود تذكيركم بأن اشتراك ${child} في أكاديمية سلام ${days <= 0 ? 'قد انتهى' : `سينتهي خلال ${days} يوم`}.\n\nللتجديد يرجى التواصل معنا أو الدفع عبر بوابة الأعضاء.\n\nأكاديمية سلام 🏆\n93000607`;
  window.open('https://wa.me/965' + String(phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg), '_blank');
}
const classTxt = type => { const n = Classes.perMonth(type); return n >= 3 && n <= 10 ? n + " حصص" : n + " حصة"; };
const pauseTxt = type => { const n = Classes.pauses(type); return n === 1 ? 'إيقاف حصة واحدة' : n === 2 ? 'إيقاف حصتين' : `إيقاف ${n} حصص`; };
// Sent after payment/activation — start date + classes + allowed pauses, no end date (admin's request)
function sendWelcomeWhatsApp(phone, child, pkg, start, type) {
  const msg = `مرحباً 👋\n\nيسعدنا انضمام ${child} إلى أكاديمية سلام! 🏆\n\n📦 الباقة: ${pkg}\n🔢 عدد الحصص: ${classTxt(type)}\n📅 من تاريخ: ${start.toLocaleDateString('ar-KW')}\n⏸️ يمكنكم ${pauseTxt(type)} عبر الحساب الخاص بكم 🕊️💐\n\nتابع تفاصيل الاشتراك من بوابة الأعضاء.\n\nأكاديمية سلام — معاً نحو بناء جيل واثق ومميز 💪`;
  window.open('https://wa.me/965' + String(phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg), '_blank');
}
function sendBulkWhatsApp() {
  const list = allSubscriptions.filter(s => s.status === 'active' && calcDaysLeft(s) !== null && calcDaysLeft(s) >= 0 && calcDaysLeft(s) <= 7);
  if (!list.length) return showToast('لا توجد اشتراكات تنتهي قريباً');
  if (!confirm(`سيتم فتح ${list.length} نافذة واتساب. اسمح بالنوافذ المنبثقة.`)) return;
  list.forEach((s, i) => setTimeout(() => sendWhatsAppReminder(s.phone, s.childName, calcDaysLeft(s)), i * 1500));
}
// ---------- 📢 ANNOUNCEMENT: one WhatsApp chat per tap (no API / no cost). Progress is remembered on this device per message ----------
const ANN_KEY = 'salamAnnSent', annEsc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let annQ = [], annSent = new Set();
function annRecipients() {
  const st = { active: ['active'], current: ['active', 'approved', 'pending_review'], expired: ['expired'], all: ['active', 'approved', 'pending_review', 'expired'] }[v('annWho')] || ['active'];
  const pkg = v('annPkg'), both = document.getElementById('annPhone2').checked, m = new Map();
  allSubscriptions.filter(s => st.includes(s.status) && (!pkg || s.packageType === pkg)).forEach(s => [s.phone, both ? s.phone2 : ''].forEach(p => {
    p = String(p || '').replace(/\D/g, '').slice(-8); if (p.length !== 8) return;
    const r = m.get(p) || { phone: p, parent: s.parentName || '', kids: [] }; if (s.childName && !r.kids.includes(s.childName)) r.kids.push(s.childName); m.set(p, r);
  }));
  return [...m.values()].sort((a, b) => a.parent.localeCompare(b.parent, 'ar'));
}
const annText = r => v('annMsg').replace(/\{ولي الأمر\}/g, (r.parent || '').split(' ')[0]).replace(/\{المشترك\}/g, r.kids.map(k => k.split(' ')[0]).join(' و'));
function annLoad() { try { const d = JSON.parse(localStorage.getItem(ANN_KEY) || '{}'); return d.msg === v('annMsg') ? new Set(d.sent || []) : new Set(); } catch (_) { return new Set(); } }
function annSave() { try { localStorage.setItem(ANN_KEY, JSON.stringify({ msg: v('annMsg'), sent: [...annSent] })); } catch (_) {} }
function annRender() {
  const box = document.getElementById('annBox'); if (!box) return;
  annQ = annRecipients(); annSent = annLoad();
  const done = annQ.filter(r => annSent.has(r.phone)).length, next = annQ.find(r => !annSent.has(r.phone));
  box.innerHTML = `<div class="note" style="margin-bottom:10px">👥 <b>${annQ.length}</b> ولي أمر · ✅ أُرسل <b>${done}</b>${annQ.length ? ` · متبقٍ <b>${annQ.length - done}</b>` : ''}<br>اضغط «إرسال التالي» — يفتح واتساب بالرسالة جاهزة، اضغط إرسال ثم ارجع هنا للتالي.</div>`
    + (annQ.length ? `<button class="btn primary" onclick="annPush()">🔔 إرسال إشعار للتطبيق — ${annQ.filter(r => hasApp(r.phone)).length} ولي أمر لديه التطبيق</button>` : '')
    + (next ? `<button class="btn wa" onclick="annSend('${next.phone}')">▶️ إرسال التالي — ${annEsc(next.parent || next.phone)}</button>` : annQ.length ? '<div class="empty" style="padding:10px">🎉 تم الإرسال للجميع</div>' : '')
    + `<div style="display:flex;gap:8px;margin:8px 0"><button class="btn ghost" style="margin:0" onclick="annCopy()">📋 نسخ الأرقام</button>${done ? '<button class="btn ghost" style="margin:0" onclick="annReset()">↺ البدء من جديد</button>' : ''}</div>`
    + annQ.map(r => `<div class="tx" style="padding:8px 10px;cursor:default${annSent.has(r.phone) ? ';opacity:.55' : ''}"><div class="m"><b>${annEsc(r.parent || '—')}${hasApp(r.phone) ? ' <span title="لديه التطبيق">🔔</span>' : ''}</b><small>${annEsc(r.kids.join('، '))} · <span dir="ltr">${r.phone}</span></small></div><button type="button" class="abtn wa" style="flex:0 0 auto" onclick="annSend('${r.phone}')">${annSent.has(r.phone) ? '✅' : '💬'}</button></div>`).join('');
}
function annIns(t) { const el = document.getElementById('annMsg'), a = el.selectionStart ?? el.value.length; el.value = el.value.slice(0, a) + t + el.value.slice(el.selectionEnd ?? a); el.focus(); annRender(); }
function annSend(phone) {
  if (!v('annMsg')) { document.getElementById('annMsg').focus(); return showToast('اكتب الرسالة أولاً'); }
  const r = annQ.find(x => x.phone === phone); if (!r) return;
  window.open('https://wa.me/965' + phone + '?text=' + encodeURIComponent(annText(r)), '_blank');
  annSent.add(phone); annSave(); annRender();
}
function annPush() {
  if (!v('annMsg')) { document.getElementById('annMsg').focus(); return showToast('اكتب الرسالة أولاً'); }
  const list = annQ.filter(r => hasApp(r.phone)); if (!list.length) return showToast('لا يوجد أحد في هذه القائمة لديه التطبيق مع الإشعارات بعد');
  if (!confirm(`إرسال الإشعار إلى ${list.length} ولي أمر لديهم التطبيق؟\nالباقون (${annQ.length - list.length}) أرسل لهم عبر واتساب.`)) return;
  pushParents(list.map(r => ({ phone: r.phone, title: '📢 أكاديمية سلام', body: annText(r) })), true);
  list.forEach(r => annSent.add(r.phone)); annSave(); annRender();
}
function annReset() { if (!confirm('مسح علامات الإرسال والبدء من جديد؟')) return; annSent = new Set(); annSave(); annRender(); }
function annCopy() {
  const t = annQ.map(r => '+965' + r.phone).join('\n'); if (!t) return showToast('لا توجد أرقام');
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => showToast(`📋 نُسخ ${annQ.length} رقم`), () => prompt('انسخ الأرقام:', t.replace(/\n/g, ', ')));
}
function sendCustomWhatsApp() {
  const p = v('customPhone'), m = v('customMsg'); if (!p || !m) return showToast('أدخل الهاتف والرسالة');
  pushParents([{ phone: p, title: 'أكاديمية سلام', body: m }], true);
  window.open('https://wa.me/965' + p.replace(/\D/g, '') + '?text=' + encodeURIComponent(m), '_blank');
}

// ---------- NOTIFICATIONS ----------
function setupAdminNotifications(user) {
  const saveToken = t => db.collection('admins').doc(user.uid).set({ fcmTokens: firebase.firestore.FieldValue.arrayUnion(t) }, { merge: true });
  if (window.Notification && Notification.permission === 'default') {
    const b = document.createElement('div'); b.className = 'banner notif';
    b.innerHTML = `<span>🔔 فعّل الإشعارات لتصلك الطلبات والإيقافات فوراً</span><button id="notifOn">تفعيل</button><button class="x" onclick="this.parentElement.remove()">✕</button>`;
    document.querySelector('.app-head').insertAdjacentElement('afterend', b);
    b.querySelector('#notifOn').onclick = async () => { const ok = await Notif.ask(); b.remove(); if (ok) { Notif.show('تم تفعيل الإشعارات ✅', 'ستصلك تنبيهات لوحة الإدارة هنا'); Notif.registerPush(saveToken); } };
  }
  if (Notif.granted()) Notif.registerPush(saveToken);
  db.collection('subscriptions').onSnapshot(snap => {
    if (!notifReady) { notifReady = true; return; }
    snap.docChanges().forEach(ch => {
      const d = ch.doc.data();
    });
    scheduleLoad();
  });
  let prReady = false;
  db.collection('portal').onSnapshot(snap => {
    if (!prReady) { prReady = true; return; }
    let reqChanged = false;
    snap.docChanges().forEach(ch => { if (ch.type !== 'modified') return; const d = ch.doc.data(); const prev = allPortals.find(x => x.id === ch.doc.id); if (JSON.stringify(d.pauseRequests || []) !== JSON.stringify(prev?.pauseRequests || [])) reqChanged = true; });
    if (reqChanged) scheduleLoad(); // other portal writes are just mirrors of subscriptions — no reload needed
  });
}

// ---------- 🔔 NOTIFICATION FEED (adminNotifs, written by Cloud Functions) ----------
let adminNotifs = [], notifFeedReady = false;
function listenNotifs() {
  db.collection('adminNotifs').orderBy('createdAt', 'desc').limit(60).onSnapshot(snap => {
    if (notifFeedReady) snap.docChanges().forEach(ch => { if (ch.type === 'added') { const n = ch.doc.data(); if (!n.read) Notif.show(`${n.icon || '🔔'} ${n.title}`, n.body || '', 'dashboard.html'); } });
    notifFeedReady = true; adminNotifs = snap.docs.map(d => ({ id: d.id, ...d.data() })); renderNotifs();
  }, e => console.warn('notifs', e));
}
function ago(ts) { const d = toD(ts); if (!d) return 'الآن'; const m = Math.round((Date.now() - d) / 6e4); return m < 1 ? 'الآن' : m < 60 ? `منذ ${m} د` : m < 1440 ? `منذ ${Math.round(m / 60)} س` : d.toLocaleDateString('ar-KW', { day: 'numeric', month: 'short' }); }
function renderNotifs() {
  const unread = adminNotifs.filter(n => !n.read).length, b = document.getElementById('notifBadge');
  b.textContent = unread > 99 ? '99+' : unread; b.style.display = unread ? 'inline-flex' : 'none';
  document.getElementById('notifSub').textContent = unread ? `${unread} غير مقروء` : 'لا توجد إشعارات جديدة';
  document.getElementById('readAllBtn').style.display = unread ? 'flex' : 'none';
  document.getElementById('notifList').innerHTML = adminNotifs.length ? adminNotifs.map(n => `<div class="notif-item ${n.read ? '' : 'unread'}" onclick="openNotif('${n.id}')"><div class="ni">${n.icon || '🔔'}</div><div class="nb"><b>${n.title || ''}</b><p>${(n.body || '').replace(/</g, '&lt;')}</p><small>${ago(n.createdAt)}</small></div></div>`).join('') : emptyBox('🔔', 'لا توجد إشعارات بعد');
}
function openNotifs() { renderNotifs(); document.getElementById('notifModal').classList.add('open'); }
function closeNotifs() { document.getElementById('notifModal').classList.remove('open'); }
function openNotif(id) {
  const n = adminNotifs.find(x => x.id === id); if (!n) return; closeNotifs();
  if (!n.read) { n.read = true; renderNotifs(); db.collection('adminNotifs').doc(id).update({ read: true }).catch(e => console.warn(e)); }
  if (n.page) go(n.page);
}
async function readAllNotifs(btn) {
  const un = adminNotifs.filter(n => !n.read); if (!un.length) return;
  btn.disabled = true; btn.textContent = '⏳ ...';
  try { for (let i = 0; i < un.length; i += 400) { const batch = db.batch(); un.slice(i, i + 400).forEach(n => batch.update(db.collection('adminNotifs').doc(n.id), { read: true })); await withTimeout(batch.commit()); } un.forEach(n => n.read = true); renderNotifs(); showToast('✔️ تم تعليم الكل كمقروء'); }
  catch (e) { showToast(e.message === 'timeout' ? SLOW_MSG : '❌ ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '✔️ قراءة الكل'; }
}

// ---------- PORTAL SYNC ----------
// The syncPortal Cloud Function refreshes portal/{phone} on every subscription write. Here we only create
// portal docs that are missing. (The old version re-synced every family on every portal change → an endless
// write loop that blocked the admin's own saves.)
let portalSyncing = false;
async function syncPortalsIfNeeded(full) {
  if (portalSyncing) return; portalSyncing = true;
  try {
    const phones = [...new Set(allSubscriptions.map(s => PortalSync.norm(s.phone)).filter(p => p.length === 8 && (full || !allPortals.some(x => x.id === p))))];
    for (const p of phones) await withTimeout(PortalSync.syncPhone(db, p, allSubscriptions));
  } catch (e) { console.warn('portal sync', e); }
  finally { portalSyncing = false; }
}
let loadTimer = null;
function scheduleLoad() { clearTimeout(loadTimer); loadTimer = setTimeout(loadAllData, 800); } // many snapshot events → one reload

// ---------- MISC ----------
function adminLogout() { if (confirm('تسجيل الخروج؟')) auth.signOut().then(() => location.href = 'login.html'); }
function showToast(msg) { const t = document.createElement('div'); t.className = 'toast'; if (msg.includes('❌')) t.style.background = '#C62828'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3200); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && auth.currentUser) loadAllData(); }); // iPhone resumes the PWA without reloading

// ---------- AUTH ----------
auth.onAuthStateChanged(async (user) => {
  if (!user) { location.href = 'login.html'; return; }
  const a = await db.collection('admins').doc(user.uid).get();
  if (!a.exists) { await auth.signOut(); location.href = 'login.html'; return; }
  loadAllData();
  setupAdminNotifications(user);
  listenNotifs();
});

async function recordIncomeForSub(s, amount, method, txId) {
  try {
    const col = db.collection('transactions'), ref = txId ? col.doc(txId) : col.doc(); // fixed id on retries → no double income
    await ref.set({ type: 'income', amount: +amount || 0, category: 'اشتراكات', note: `اشتراك ${s.childName} — ${s.packageName || ''}`, method: method || 'cash', date: new Date().toISOString().split('T')[0], subId: s.id, createdAt: firebase.firestore.FieldValue.serverTimestamp(), createdBy: 'admin' });
    if (typeof loadFinance === 'function') loadFinance();
  } catch (e) { console.warn('income tx', e); }
}

// ---------- RENEWAL LINK (WhatsApp with auto-login + dates) ----------
const SITE_BASE = location.origin + location.pathname.replace(/admin\/.*$/, '');
function sendRenewalLink(id) {
  const s = allSubscriptions.find(x => x.id === id); if (!s) return;
  const days = calcDaysLeft(s); const end = toD(s.subscriptionEnd), start = toD(s.subscriptionStart);
  const rn = Classes.renewal(s), newStart = Classes.toDate(rn.first), newEnd = Classes.toDate(rn.end); // next month of classes
  const link = `${SITE_BASE}client/login.html?phone=${s.phone}&go=pay`;
  // no end dates in the message (admin request) — only how many classes are left, the next start date and the number of classes
  const left = s.status === 'expired' || (days !== null && days < 0) ? 0 : Classes.left(s);
  const msg = `السلام عليكم ${s.parentName} 👋\n\n${left === null ? `حان موعد تجديد اشتراك ${s.childName} في أكاديمية سلام.` : left <= 0 ? `انتهى اشتراك ${s.childName} في أكاديمية سلام.` : `متبقٍ في اشتراك ${s.childName} ${left === 1 ? 'حصة واحدة' : left === 2 ? 'حصتان' : left + ' حصص'} في أكاديمية سلام.`}\n\n📦 الباقة: ${s.packageName || PKG_NAMES[s.packageType] || ''}\n💰 الرسوم: ${s.amount} د.ك\n📅 بداية الاشتراك القادم: ${newStart.toLocaleDateString('ar-KW')}\n🔢 عدد الحصص: ${classTxt(s.packageType)}\n⏸️ يمكنكم ${pauseTxt(s.packageType)} عبر حسابكم\n\nللتجديد عبر كي نت اضغط الرابط (يفتح حسابك مباشرة):\n${link}\n\nأكاديمية سلام — معاً نحو بناء جيل واثق ومميز 💪\n93000607`;
  pushParents([{ phone: s.phone, title: '🔁 تجديد اشتراك ' + (s.childName || '').split(' ')[0], body: pushBody(msg.replace(/\n\nللتجديد عبر كي نت[^\n]*/, '\n\nللتجديد اضغط «ادفع» في التطبيق.')) }]);
  window.open('https://wa.me/965' + String(s.phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg), '_blank');
}
