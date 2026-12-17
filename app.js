const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwC2oprq1mzOUvTENjjDzQjacrB4aELHQPaqTLJ0qzSvAfKCZbu_P3s6DcREyZQEzAT/exec';
const COUPLE_EMAILS = 'lagsya.akr@gmail.com,alisyaputrisabil@gmail.com';

let enteredPin = '';
let activePin = '';
let galleryData = { galleryTitle: 'Galeri Berdua', subtitle: '', photos: [] };
let agendaList = [];
let calViewDate = new Date();
let selectedCalDateStr = toYmd(new Date());

let activeAlbum = 'Semua';
let filteredPhotos = [];
let visibleLimit = 12;
let currentIdx = 0;
let slideTimer = null;
const base64Cache = {};
const fallbackQueue = [];
let isProcessingFallback = false;

let boothStream = null;
let boothShots = [];
let selectedTemplate = 'koran_dua_hati';
let isCapturing = false;
let generatedGifDataUrl = '';

async function callBackend(action, payload = {}) {
  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...payload })
  });
  const json = await response.json();
  if (!json.ok) {
    throw new Error(json.error || 'Terjadi kesalahan pada server.');
  }
  return json.data;
}

function getIndoDateShort() {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear()).slice(-2);
  return { d, m, y, full: `${d}.${m}.20${y}` };
}

function toYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function captionToYmd(caption) {
  if (!caption) return '';
  const match = String(caption).match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return '';
}

// =======================================================
// KALENDER KENANGAN & JANJI BERDUA
// =======================================================
async function loadAgendasFromServer() {
  try {
    agendaList = await callBackend('getAgendas', { pin: activePin });
    if (!Array.isArray(agendaList)) agendaList = [];
  } catch (e) {
    try { agendaList = JSON.parse(localStorage.getItem('galeri_agendas_cache') || '[]'); } catch (err) { agendaList = []; }
  }
  localStorage.setItem('galeri_agendas_cache', JSON.stringify(agendaList));
  renderTodayAgendaBanner();
}

function renderTodayAgendaBanner() {
  const banner = document.getElementById('todayAgendaBanner');
  if (!banner) return;
  const todayStr = toYmd(new Date());
  const todays = agendaList.filter(a => a.date === todayStr);
  if (!todays.length) {
    banner.style.display = 'none';
    return;
  }
  const text = todays.map(a => `<b>${a.time || ''} ${a.title}</b>`).join(' • ');
  banner.innerHTML = `<span>🔔 <b>Agenda Hari Ini:</b> ${text}</span><button class="secondary" onclick="openCalendarModal()">Lihat Kalender</button>`;
  banner.style.display = 'flex';
}

async function openCalendarModal() {
  openModal('calendarModal');
  selectedCalDateStr = toYmd(new Date());
  document.getElementById('agendaDateInput').value = selectedCalDateStr;
  renderCalendarGrid();
  renderSelectedDateDetails();
  await loadAgendasFromServer();
  renderCalendarGrid();
  renderSelectedDateDetails();
}

function changeCalMonth(delta) {
  calViewDate.setMonth(calViewDate.getMonth() + delta);
  renderCalendarGrid();
}

function selectCalDate(ymd) {
  selectedCalDateStr = ymd;
  document.getElementById('agendaDateInput').value = ymd;
  renderCalendarGrid();
  renderSelectedDateDetails();
}

function renderCalendarGrid() {
  const grid = document.getElementById('calGrid');
  const title = document.getElementById('calMonthTitle');
  if (!grid || !title) return;

  const year = calViewDate.getFullYear();
  const month = calViewDate.getMonth();
  const monthNames = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  title.textContent = `${monthNames[month]} ${year}`;

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = toYmd(new Date());

  const photoDates = new Set((galleryData.photos || []).map(p => captionToYmd(p.caption)).filter(Boolean));
  const agendaDates = new Set(agendaList.map(a => a.date));

  let html = '';
  for (let i = 0; i < firstDay; i++) {
    html += `<div class="cal-cell empty"></div>`;
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const hasPhoto = photoDates.has(ymd);
    const hasAgenda = agendaDates.has(ymd);
    const cls = [
      'cal-cell',
      ymd === todayStr ? 'today' : '',
      ymd === selectedCalDateStr ? 'selected' : ''
    ].filter(Boolean).join(' ');

    html += `
      <div class="${cls}" onclick="selectCalDate('${ymd}')">
        <span>${d}</span>
        <div class="cal-dots">
          ${hasPhoto ? '<i class="dot-photo"></i>' : ''}
          ${hasAgenda ? '<i class="dot-agenda"></i>' : ''}
        </div>
      </div>
    `;
  }
  grid.innerHTML = html;
}

function renderSelectedDateDetails() {
  const labelEl = document.getElementById('selectedDateLabel');
  const agendaEl = document.getElementById('calAgendaList');
  const photoEl = document.getElementById('calPhotoStrip');
  if (!labelEl || !agendaEl || !photoEl) return;

  labelEl.textContent = `📅 Detail Tanggal: ${selectedCalDateStr}`;

  const dayAgendas = agendaList.filter(a => a.date === selectedCalDateStr);
  if (!dayAgendas.length) {
    agendaEl.innerHTML = `<div class="cal-empty">Belum ada janji di tanggal ini.</div>`;
  } else {
    agendaEl.innerHTML = dayAgendas.map(a => `
      <div class="cal-agenda-item">
        <div>
          <b>${a.time || ''} — ${a.title}</b>
          ${a.note ? `<div style="font-size:0.74rem; color:#7c5e4e; margin-top:2px;">${a.note}</div>` : ''}
          <div style="font-size:0.7rem; color:#988073; margin-top:2px;">Oleh: ${a.addedBy || 'Lagsya'}</div>
        </div>
        <button class="mini-btn del" onclick="removeAgenda('${a.id}')">Hapus</button>
      </div>
    `).join('');
  }

  const dayPhotos = (galleryData.photos || []).filter(p => captionToYmd(p.caption) === selectedCalDateStr);
  if (!dayPhotos.length) {
    photoEl.innerHTML = `<div class="cal-empty" style="grid-column:1/-1;">Tidak ada foto yang diupload di tanggal ini.</div>`;
  } else {
    photoEl.innerHTML = dayPhotos.map(p => {
      const idx = filteredPhotos.findIndex(x => x.id === p.id);
      const src = base64Cache[p.id] || p.url;
      return `<img src="${src}" referrerpolicy="no-referrer" onerror="handleImgError(this, '${p.id}')" onclick="${idx >= 0 ? `openLightbox(${idx})` : ''}" title="${p.caption}">`;
    }).join('');
  }
}

async function submitNewAgenda() {
  const date = document.getElementById('agendaDateInput').value;
  const time = document.getElementById('agendaTimeInput').value || '19:00';
  const title = document.getElementById('agendaTitleInput').value.trim();
  const note = document.getElementById('agendaNoteInput').value.trim();
  const addedBy = document.getElementById('agendaByInput').value;

  if (!date || !title) return alert('Isi tanggal dan judul janji dulu ya.');

  showToast('Menyimpan janji & mengirim undangan Google Calendar ke 2 email...');
  try {
    agendaList = await callBackend('addAgenda', {
      pin: activePin, date, time, title, note, addedBy, emails: COUPLE_EMAILS
    });
    localStorage.setItem('galeri_agendas_cache', JSON.stringify(agendaList));
    document.getElementById('agendaTitleInput').value = '';
    document.getElementById('agendaNoteInput').value = '';
    selectedCalDateStr = date;
    renderCalendarGrid();
    renderSelectedDateDetails();
    renderTodayAgendaBanner();
    showToast('Janji tersimpan! Undangan & notif sudah dikirim ke kedua email.', true);
  } catch (err) {
    showToast('Gagal menyimpan agenda: ' + err.message, true);
  }
}

async function removeAgenda(id) {
  if (!confirm('Hapus janji ini dari kalender?')) return;
  showToast('Menghapus agenda...');
  try {
    agendaList = await callBackend('deleteAgenda', { pin: activePin, id });
    localStorage.setItem('galeri_agendas_cache', JSON.stringify(agendaList));
    renderCalendarGrid();
    renderSelectedDateDetails();
    renderTodayAgendaBanner();
    showToast('Agenda dihapus.', true);
  } catch (err) {
    showToast('Gagal menghapus: ' + err.message, true);
  }
}

// =======================================================
// PHOTOBOX & GIF STUDIO
// =======================================================
function getMaxShotsForTemplate(tpl) {
  return ['pink_film', 'koran_dua_hati', 'retro_tv', 'silver_stars', 'terracotta_scallop'].includes(tpl) ? 3 : 4;
}

function showStripPreview() {
  const canvasEl = document.getElementById('boothCanvas');
  const gifEl = document.getElementById('gifPreviewImg');
  const backBtn = document.getElementById('btnBackToStrip');
  if (canvasEl) canvasEl.style.display = 'inline-block';
  if (gifEl) gifEl.style.display = 'none';
  if (backBtn) backBtn.style.display = 'none';
}

async function openPhotobox() {
  openModal('photoboxModal');
  showStripPreview();
  updateMiniSlots();
  renderBoothCanvas();

  const videoEl = document.getElementById('boothVideo');
  const hintEl = document.getElementById('cameraFallbackHint');
  const btnAuto = document.getElementById('btnLiveAuto');
  const btnSnap = document.getElementById('btnLiveSnap');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('No camera API');
    boothStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }).catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
    videoEl.srcObject = boothStream;
    await videoEl.play();
    videoEl.style.display = 'block'; hintEl.style.display = 'none'; btnAuto.style.display = 'inline-block'; btnSnap.style.display = 'inline-block';
  } catch (err) {
    videoEl.style.display = 'none'; hintEl.style.display = 'flex'; btnAuto.style.display = 'none'; btnSnap.style.display = 'none';
  }
}

function closePhotobox() {
  if (boothStream) { boothStream.getTracks().forEach(t => t.stop()); boothStream = null; }
  closeModal('photoboxModal');
}

function selectTemplate(tpl, el) {
  selectedTemplate = tpl;
  document.querySelectorAll('.tpl-opt').forEach(x => x.classList.remove('active'));
  if (el) el.classList.add('active');
  showStripPreview(); updateMiniSlots(); renderBoothCanvas();
}

function resetBoothShots() {
  boothShots = []; generatedGifDataUrl = '';
  showStripPreview(); updateMiniSlots(); renderBoothCanvas();
}

function updateMiniSlots() {
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  const wrap = document.getElementById('miniSlots');
  wrap.style.gridTemplateColumns = `repeat(${maxSlots}, 1fr)`;
  wrap.innerHTML = Array.from({ length: maxSlots }, (_, i) => boothShots[i] ? `<div class="slot-thumb"><img src="${boothShots[i].src}"></div>` : `<div class="slot-thumb">Pose ${i + 1}</div>`).join('');
}

function grabFrameFromVideo() {
  const video = document.getElementById('boothVideo');
  if (!video || !video.videoWidth) return null;
  const tmp = document.createElement('canvas');
  tmp.width = video.videoWidth; tmp.height = video.videoHeight;
  const tctx = tmp.getContext('2d');
  tctx.translate(tmp.width, 0); tctx.scale(-1, 1);
  tctx.drawImage(video, 0, 0, tmp.width, tmp.height);
  const flash = document.getElementById('flashOverlay');
  flash.style.opacity = '0.9';
  setTimeout(() => { flash.style.opacity = '0'; }, 180);
  const img = new Image(); img.src = tmp.toDataURL('image/jpeg', 0.98);
  return img;
}

function captureSingleNow() {
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  if (boothShots.length >= maxSlots) boothShots = [];
  const img = grabFrameFromVideo();
  if (!img) return alert('Kamera belum siap.');
  img.onload = () => { boothShots.push(img); generatedGifDataUrl = ''; showStripPreview(); updateMiniSlots(); renderBoothCanvas(); };
}

async function startAutoCapture() {
  if (isCapturing) return;
  const video = document.getElementById('boothVideo');
  if (!video || !video.videoWidth) return alert('Kamera belum siap.');
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  isCapturing = true; boothShots = []; generatedGifDataUrl = ''; showStripPreview(); updateMiniSlots();
  const cdEl = document.getElementById('countdownOverlay');
  for (let pose = 0; pose < maxSlots; pose++) {
    cdEl.style.display = 'block';
    for (let sec = 3; sec >= 1; sec--) { cdEl.textContent = sec; await new Promise(r => setTimeout(r, 850)); }
    cdEl.style.display = 'none';
    const img = grabFrameFromVideo();
    if (img) { await new Promise(r => { img.onload = r; }); boothShots.push(img); updateMiniSlots(); renderBoothCanvas(); }
    await new Promise(r => setTimeout(r, 450));
  }
  isCapturing = false;
}

function addSingleCameraShot(input) {
  const file = input.files && input.files[0]; if (!file) return;
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  if (boothShots.length >= maxSlots) boothShots = [];
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => { boothShots.push(img); generatedGifDataUrl = ''; showStripPreview(); updateMiniSlots(); renderBoothCanvas(); };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file); input.value = '';
}

function loadPhotosFromDevice(input) {
  const files = Array.from(input.files || []).slice(0, 12); if (!files.length) return;
  boothShots = []; generatedGifDataUrl = ''; let loaded = 0;
  files.forEach((f, idx) => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => { boothShots[idx] = img; loaded++; if (loaded === files.length) { showStripPreview(); updateMiniSlots(); renderBoothCanvas(); } };
      img.src = e.target.result;
    };
    reader.readAsDataURL(f);
  });
  input.value = '';
}

function getCanvasFilterCss(filterType) {
  switch (filterType) {
    case 'kodak_portra': return 'brightness(1.06) contrast(1.04) saturate(1.16) sepia(0.14) hue-rotate(-4deg)';
    case 'kodak': return 'contrast(1.15) saturate(1.28) sepia(0.24) brightness(1.02)';
    case 'y2k_cyber': return 'brightness(1.12) contrast(1.22) saturate(1.38) hue-rotate(-14deg)';
    case 'camcorder_90s': return 'contrast(1.18) saturate(1.22) sepia(0.18) hue-rotate(6deg) brightness(0.98)';
    case 'cinestill': return 'contrast(1.16) saturate(1.18) hue-rotate(14deg) brightness(0.97)';
    case 'polaroid_fade': return 'brightness(1.09) contrast(0.86) saturate(0.92) sepia(0.20)';
    case 'fuji': return 'contrast(1.08) saturate(1.15) hue-rotate(10deg) brightness(1.04)';
    case 'soft': return 'brightness(1.08) contrast(0.94) saturate(1.08) sepia(0.06)';
    case 'strawberry': return 'brightness(1.08) contrast(0.98) saturate(1.25) sepia(0.12) hue-rotate(-18deg)';
    case 'rosy': return 'brightness(1.05) saturate(1.22) sepia(0.14) hue-rotate(-10deg)';
    case 'golden': return 'brightness(1.06) contrast(1.08) saturate(1.32) sepia(0.26)';
    case 'autumn': return 'brightness(1.02) contrast(1.12) saturate(1.24) sepia(0.32) hue-rotate(-8deg)';
    case 'pastel': return 'brightness(1.11) contrast(0.87) saturate(1.15) hue-rotate(-5deg)';
    case 'mint': return 'brightness(1.06) contrast(0.96) saturate(1.08) hue-rotate(18deg)';
    case 'sepia': return 'sepia(0.78) contrast(1.05) brightness(0.98)';
    case 'bw': return 'grayscale(100%) contrast(1.10)';
    case 'noir': return 'grayscale(100%) contrast(1.42) brightness(0.94)';
    default: return 'sepia(0.05) saturate(1.04) contrast(1.02)';
  }
}

function drawCoverImage(ctx, img, x, y, w, h, filterType, radius = 12) {
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius); else ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.filter = getCanvasFilterCss(filterType);
  if (img) {
    const ir = img.width / img.height, tr = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (ir > tr) { sw = img.height * tr; sx = (img.width - sw) / 2; }
    else { sh = img.width / tr; sy = (img.height - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  } else {
    ctx.fillStyle = '#f3e6de'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#b09383'; ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center'; ctx.fillText('Slot Foto', x + w / 2, y + h / 2 + 10);
  }
  ctx.restore();
}

function renderBoothCanvas() {
  const canvas = document.getElementById('boothCanvas');
  const ctx = canvas.getContext('2d');
  const filterType = document.getElementById('boothFilter').value;
  const dateInfo = getIndoDateShort();

  canvas.width = 1800; canvas.height = 2700;
  ctx.save();
  ctx.fillStyle = selectedTemplate === 'maroon_stamp' ? '#6b272c' : '#f3efe6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = selectedTemplate === 'maroon_stamp' ? '#f9ebe0' : '#2b2927';
  ctx.font = '700 68px "Playfair Display", serif';
  ctx.textAlign = 'center';
  ctx.fillText('Lagsya & Alisya', canvas.width / 2, 130);
  ctx.font = '600 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(dateInfo.full, canvas.width / 2, 185);

  const count = getMaxShotsForTemplate(selectedTemplate);
  const gap = 36;
  const slotW = 1480;
  const slotH = Math.floor((2260 - gap * (count - 1)) / count);
  for (let i = 0; i < count; i++) {
    drawCoverImage(ctx, boothShots[i], 160, 240 + i * (slotH + gap), slotW, slotH, filterType, 18);
  }
  ctx.restore();
}

function encodeFramesToGifDataUrl(canvases, delayCs = 42) {
  const w = canvases[0].width, h = canvases[0].height, out = [];
  const writeStr = s => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
  const writeU16 = v => { out.push(v & 0xff, (v >> 8) & 0xff); };
  const palette = [];
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) palette.push([r*51,g*51,b*51]);
  for (let i = 0; i < 40; i++) { const v = Math.round((i/39)*255); palette.push([v,v,v]); }
  writeStr('GIF89a'); writeU16(w); writeU16(h); out.push(0xf7,0,0);
  palette.forEach(p => out.push(p[0],p[1],p[2]));
  out.push(0x21,0xff,0x0b); writeStr('NETSCAPE2.0'); out.push(0x03,0x01,0,0,0);
  canvases.forEach(cvs => {
    const data = cvs.getContext('2d').getImageData(0,0,w,h).data;
    const idxArr = new Uint8Array(w*h);
    for (let p=0,i=0;p<data.length;p+=4,i++) idxArr[i]=Math.min(5,Math.round(data[p]/51))*36+Math.min(5,Math.round(data[p+1]/51))*6+Math.min(5,Math.round(data[p+2]/51));
    out.push(0x21,0xf9,0x04,0x00); writeU16(delayCs); out.push(0,0,0x2c); writeU16(0); writeU16(0); writeU16(w); writeU16(h); out.push(0,8);
    const bytes = lzwEncode(idxArr, 8);
    for (let o=0;o<bytes.length;o+=255) { const c=bytes.slice(o,o+255); out.push(c.length); for (let k=0;k<c.length;k++) out.push(c[k]); }
    out.push(0);
  });
  out.push(0x3b);
  const u8 = new Uint8Array(out); let bin = '';
  for (let i=0;i<u8.length;i+=8192) bin += String.fromCharCode.apply(null, u8.subarray(i,i+8192));
  return 'data:image/gif;base64,' + btoa(bin);
}

function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize, endCode = clearCode + 1;
  let codeSize = minCodeSize + 1, nextCode = endCode + 1, dict = new Map(), bytes = [], bitBuf = 0, bitCount = 0;
  const emit = c => { bitBuf |= c << bitCount; bitCount += codeSize; while (bitCount >= 8) { bytes.push(bitBuf & 0xff); bitBuf >>= 8; bitCount -= 8; } };
  emit(clearCode); let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = (prefix << 8) | k, found = dict.get(key);
    if (found !== undefined) prefix = found;
    else { emit(prefix); if (nextCode < 4096) { dict.set(key, nextCode++); if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++; } else { emit(clearCode); dict.clear(); codeSize = minCodeSize + 1; nextCode = endCode + 1; } prefix = k; }
  }
  emit(prefix); emit(endCode); if (bitCount > 0) bytes.push(bitBuf & 0xff); return bytes;
}

function buildGifDataUrlFromShots() {
  const valid = boothShots.filter(Boolean); if (valid.length < 2) return null;
  const filterType = document.getElementById('boothFilter').value;
  const dateInfo = getIndoDateShort();
  const frames = valid.map((img, i) => {
    const fc = document.createElement('canvas'); fc.width = 480; fc.height = 600;
    const fctx = fc.getContext('2d'); fctx.fillStyle = '#fff9f6'; fctx.fillRect(0,0,480,600);
    drawCoverImage(fctx, img, 26, 28, 428, 462, filterType, 10);
    fctx.fillStyle = '#573e30'; fctx.font = '700 28px "Caveat", cursive'; fctx.textAlign = 'center';
    fctx.fillText(`Lagsya & Alisya ♥ (${i+1}/${valid.length})`, 240, 534);
    fctx.fillStyle = '#988073'; fctx.font = '600 14px "Plus Jakarta Sans", sans-serif'; fctx.fillText(dateInfo.full, 240, 562);
    return fc;
  });
  generatedGifDataUrl = encodeFramesToGifDataUrl(frames, 42);
  return generatedGifDataUrl;
}

async function generateBoothGif() {
  if (boothShots.filter(Boolean).length < 2) return alert('Minimal 2 foto untuk membuat GIF.');
  const gifUrl = buildGifDataUrlFromShots();
  const gifImg = document.getElementById('gifPreviewImg');
  gifImg.src = gifUrl; gifImg.style.display = 'block';
  document.getElementById('boothCanvas').style.display = 'none';
  document.getElementById('btnBackToStrip').style.display = 'inline-block';
}

async function saveBoothToGallery() {
  if (!boothShots.length) return alert('Ambil foto dulu.');
  const dataUrl = document.getElementById('boothCanvas').toDataURL('image/jpeg', 0.88);
  const uploader = document.getElementById('boothUploader').value;
  closePhotobox(); showToast('Menyimpan Photobox 4K ke Drive...');
  try {
    galleryData = await callBackend('uploadPhotoToDrive', { pin: activePin, base64Data: dataUrl, fileName: `Photobox_4K_${Date.now()}.jpg`, mimeType: 'image/jpeg', meta: { album: 'Photobox', uploadedBy: uploader } });
    renderGallery(true); showToast('Photobox tersimpan!', true);
  } catch (err) { showToast('Gagal: ' + err.message, true); }
}

async function saveGifDirectToGallery() {
  if (boothShots.filter(Boolean).length < 2) return alert('Minimal 2 foto untuk GIF.');
  const uploader = document.getElementById('boothUploader').value;
  closePhotobox(); showToast('Menyimpan GIF ke Drive...');
  try {
    const gifUrl = generatedGifDataUrl || buildGifDataUrlFromShots();
    galleryData = await callBackend('uploadPhotoToDrive', { pin: activePin, base64Data: gifUrl, fileName: `Photobox_GIF_${Date.now()}.gif`, mimeType: 'image/gif', meta: { album: 'Photobox', uploadedBy: uploader } });
    renderGallery(true); showToast('GIF tersimpan!', true);
  } catch (err) { showToast('Gagal: ' + err.message, true); }
}

async function saveBothToGallery() {
  if (boothShots.filter(Boolean).length < 2) return alert('Minimal 2 foto untuk simpan keduanya.');
  await saveBoothToGallery(); await saveGifDirectToGallery();
}

function downloadBoothResult() {
  const gifEl = document.getElementById('gifPreviewImg');
  const link = document.createElement('a');
  if (gifEl && gifEl.style.display !== 'none' && generatedGifDataUrl) {
    link.download = `Photobox_GIF_${Date.now()}.gif`; link.href = generatedGifDataUrl;
  } else {
    link.download = `Photobox_4K_${Date.now()}.jpg`; link.href = document.getElementById('boothCanvas').toDataURL('image/jpeg', 0.98);
  }
  link.click();
}

function downloadBothResults() {
  downloadBoothResult();
  if (boothShots.filter(Boolean).length >= 2) {
    const gifUrl = generatedGifDataUrl || buildGifDataUrlFromShots();
    setTimeout(() => { const l = document.createElement('a'); l.download = `Photobox_GIF_${Date.now()}.gif`; l.href = gifUrl; l.click(); }, 350);
  }
}

// =======================================================
// PUSAT GAME & LEADERBOARD
// =======================================================
let activeGamePlayer = 'Lagsya';
let activeGameTab = 'matrix';
const GAME_TITLES = {
  matrix: '🏆 Leaderboard: Matrix Memory (Skor Tertinggi)',
  reflex: '🏆 Leaderboard: Adu Refleks (Tercepat ms)',
  schulte: '🏆 Leaderboard: Urut 1–16 (Tercepat Detik)',
  tod: '🏆 Leaderboard: Truth or Dare (Total Ronde)'
};

function openGamesModal() { openModal('gamesModal'); renderLeaderboard(); initMatrixPreview(); initSchultePreview(); }
function setActiveGamePlayer(name) {
  activeGamePlayer = name; todCurrentPlayer = name;
  document.getElementById('gamePlayerLagsya').classList.toggle('active', name === 'Lagsya');
  document.getElementById('gamePlayerAlisya').classList.toggle('active', name === 'Alisya');
}
function switchGameTab(tab, el) {
  activeGameTab = tab;
  document.querySelectorAll('.game-tab').forEach(b => b.classList.remove('active'));
  if (el) el.classList.add('active');
  document.querySelectorAll('.game-panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`panel-${tab}`).classList.add('active');
  renderLeaderboard();
}
function getGameLeaderboards() { try { return JSON.parse(localStorage.getItem('galeri_game_leaderboards') || '{}'); } catch (e) { return {}; } }
function saveGameScore(gameKey, player, value, label) {
  const all = getGameLeaderboards(); if (!all[gameKey]) all[gameKey] = [];
  if (gameKey === 'tod') {
    const ex = all.tod.find(x => x.player === player);
    if (ex) { ex.value += 1; ex.label = `${ex.value} ronde`; } else all.tod.push({ player, value: 1, label: '1 ronde' });
  } else all[gameKey].push({ player, value, label, date: getIndoDateShort().full });
  const lower = gameKey === 'reflex' || gameKey === 'schulte';
  all[gameKey].sort((a, b) => lower ? a.value - b.value : b.value - a.value);
  all[gameKey] = all[gameKey].slice(0, 6);
  localStorage.setItem('galeri_game_leaderboards', JSON.stringify(all));
  if (activeGameTab === gameKey) renderLeaderboard();
}
function renderLeaderboard() {
  const titleEl = document.getElementById('lbGameTitle'), listEl = document.getElementById('leaderboardList');
  if (!titleEl || !listEl) return;
  titleEl.textContent = GAME_TITLES[activeGameTab] || '🏆 Leaderboard';
  const rows = getGameLeaderboards()[activeGameTab] || [];
  if (!rows.length) { listEl.innerHTML = `<div style="font-size:0.78rem; color:#988073; text-align:center; padding:8px;">Belum ada skor. Ayo main!</div>`; return; }
  const medals = ['🥇','🥈','🥉','4.','5.','6.'];
  listEl.innerHTML = rows.map((r, i) => `<div class="lb-row ${i===0?'top-1':''}"><span>${medals[i]||''} ${r.player==='Lagsya'?'👨🏻':'👩🏻'} <b>${r.player}</b></span><span>${r.label} ${r.date?`<small>(${r.date})</small>`:''}</span></div>`).join('');
}
function resetCurrentLeaderboard() {
  if (!confirm('Reset papan skor game ini?')) return;
  const all = getGameLeaderboards(); all[activeGameTab] = [];
  localStorage.setItem('galeri_game_leaderboards', JSON.stringify(all)); renderLeaderboard();
}

let matrixState = { level: 1, lives: 3, score: 0, pattern: new Set(), picked: new Set(), canClick: false };
function initMatrixPreview() {
  const g = document.getElementById('matrixGrid'); if (!g || g.children.length) return;
  g.style.gridTemplateColumns = 'repeat(3, 1fr)';
  g.innerHTML = Array.from({ length: 9 }, () => `<div class="matrix-cell"></div>`).join('');
}
function startMatrixGame() {
  matrixState = { level: 1, lives: 3, score: 0, pattern: new Set(), picked: new Set(), canClick: false };
  document.getElementById('btnStartMatrix').style.display = 'none'; nextMatrixRound();
}
function nextMatrixRound() {
  const lvl = matrixState.level, size = lvl >= 7 ? 5 : lvl >= 3 ? 4 : 3, total = size * size, target = Math.min(total - 2, lvl + 2);
  matrixState.pattern = new Set(); matrixState.picked = new Set(); matrixState.canClick = false;
  while (matrixState.pattern.size < target) matrixState.pattern.add(Math.floor(Math.random() * total));
  document.getElementById('matrixLevel').textContent = lvl;
  document.getElementById('matrixLives').textContent = '❤️'.repeat(matrixState.lives);
  document.getElementById('matrixScore').textContent = matrixState.score;
  document.getElementById('matrixStatus').textContent = `Perhatikan ${target} kotak menyala...`;
  const g = document.getElementById('matrixGrid');
  g.style.gridTemplateColumns = `repeat(${size}, 1fr)`;
  g.innerHTML = Array.from({ length: total }, (_, i) => `<div class="matrix-cell ${matrixState.pattern.has(i)?'lit':''}" onclick="clickMatrixCell(${i}, this)"></div>`).join('');
  setTimeout(() => { document.querySelectorAll('#matrixGrid .matrix-cell').forEach(c => c.classList.remove('lit')); matrixState.canClick = true; document.getElementById('matrixStatus').textContent = 'Giliranmu! Klik kotak tadi.'; }, 1150);
}
function clickMatrixCell(idx, el) {
  if (!matrixState.canClick || matrixState.picked.has(idx)) return;
  if (matrixState.pattern.has(idx)) {
    matrixState.picked.add(idx); el.classList.add('correct'); matrixState.score += 10 * matrixState.level;
    document.getElementById('matrixScore').textContent = matrixState.score;
    if (matrixState.picked.size === matrixState.pattern.size) { matrixState.canClick = false; matrixState.level += 1; setTimeout(nextMatrixRound, 650); }
  } else {
    el.classList.add('wrong'); matrixState.lives -= 1;
    document.getElementById('matrixLives').textContent = matrixState.lives > 0 ? '❤️'.repeat(matrixState.lives) : '💔';
    if (matrixState.lives <= 0) {
      matrixState.canClick = false;
      document.getElementById('matrixStatus').textContent = `Game Over! Skor ${activeGamePlayer}: ${matrixState.score}`;
      document.getElementById('btnStartMatrix').style.display = 'inline-flex';
      if (matrixState.score > 0) saveGameScore('matrix', activeGamePlayer, matrixState.score, `${matrixState.score} pts (Lv.${matrixState.level})`);
    }
  }
}

let reflexState = { phase: 'idle', timer: null, startTime: 0, results: [] };
function handleReflexClick() {
  const box = document.getElementById('reflexBox'), icon = document.getElementById('reflexIcon'), main = document.getElementById('reflexMainText'), sub = document.getElementById('reflexSubText');
  if (reflexState.phase === 'idle') {
    if (reflexState.results.length >= 3) reflexState.results = [];
    reflexState.phase = 'wait'; box.className = 'reflex-box state-wait'; icon.textContent = '🛑'; main.textContent = 'Tunggu Hijau...'; sub.textContent = `Percobaan ${reflexState.results.length + 1}/3`;
    reflexState.timer = setTimeout(() => { reflexState.phase = 'go'; reflexState.startTime = performance.now(); box.className = 'reflex-box state-go'; icon.textContent = '🟢'; main.textContent = 'KLIK SEKARANG!'; sub.textContent = 'Cepat!'; }, 1400 + Math.random() * 2400);
  } else if (reflexState.phase === 'wait') {
    clearTimeout(reflexState.timer); reflexState.phase = 'idle'; box.className = 'reflex-box state-idle'; icon.textContent = '😅'; main.textContent = 'Kecepetan! Belum hijau!'; sub.textContent = 'Klik lagi untuk ulang.';
  } else {
    const ms = Math.round(performance.now() - reflexState.startTime); reflexState.results.push(ms); reflexState.phase = 'idle';
    const avg = Math.round(reflexState.results.reduce((a,b)=>a+b,0) / reflexState.results.length);
    document.getElementById('reflexRound').textContent = `${reflexState.results.length}/3`; document.getElementById('reflexAvg').textContent = `${avg} ms`;
    box.className = 'reflex-box state-idle'; icon.textContent = '⚡';
    if (reflexState.results.length < 3) { main.textContent = `${ms} ms! Klik lanjut`; sub.textContent = `Rata-rata: ${avg} ms`; }
    else { main.textContent = `Selesai! ${activeGamePlayer}: ${avg} ms`; sub.textContent = 'Skor masuk leaderboard!'; saveGameScore('reflex', activeGamePlayer, avg, `${avg} ms`); }
  }
}

let schulteState = { nextNum: 1, startTime: 0, interval: null, running: false };
function initSchultePreview() {
  const g = document.getElementById('schulteGrid'); if (!g || g.children.length) return;
  g.innerHTML = Array.from({ length: 16 }, (_, i) => `<div class="schulte-cell">${i+1}</div>`).join('');
}
function startSchulteGame() {
  clearInterval(schulteState.interval);
  const nums = Array.from({ length: 16 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
  schulteState = { nextNum: 1, startTime: performance.now(), interval: null, running: true };
  document.getElementById('schulteTarget').textContent = '1';
  document.getElementById('schulteGrid').innerHTML = nums.map(n => `<div class="schulte-cell" onclick="clickSchulteCell(${n}, this)">${n}</div>`).join('');
  schulteState.interval = setInterval(() => { document.getElementById('schulteTimer').textContent = `${((performance.now()-schulteState.startTime)/1000).toFixed(2)} dtk`; }, 50);
}
function clickSchulteCell(num, el) {
  if (!schulteState.running || num !== schulteState.nextNum) return;
  el.classList.add('done'); schulteState.nextNum += 1;
  if (schulteState.nextNum <= 16) document.getElementById('schulteTarget').textContent = schulteState.nextNum;
  else {
    schulteState.running = false; clearInterval(schulteState.interval);
    const sec = Number(((performance.now()-schulteState.startTime)/1000).toFixed(2));
    document.getElementById('schulteTarget').textContent = 'SELESAI!';
    saveGameScore('schulte', activeGamePlayer, sec, `${sec} detik`);
  }
}

const DEFAULT_TOD_CARDS = [
  { type: 'truth', cat: 'chill', text: 'Apa kesan pertama kamu waktu pertama kali ketemu aku?' },
  { type: 'truth', cat: 'chill', text: 'Kebiasaan kecilku apa yang bikin kamu senyum sendiri?' },
  { type: 'dare', cat: 'chill', text: 'Tunjukin foto paling random dari kita berdua yang belum pernah di-post!' },
  { type: 'truth', cat: 'deep', text: 'Di fase umur 20–30an ini, dukungan apa dari aku yang paling kamu butuhin?' },
  { type: 'dare', cat: 'deep', text: 'Pegang tangan pasanganmu 15 detik tanpa ketawa dan ucapin terima kasih.' },
  { type: 'truth', cat: 'spicy', text: 'Momen paling romantis selama kita pacaran itu pas lagi ngapain?' },
  { type: 'dare', cat: 'spicy', text: 'Bisikin satu kalimat pujian paling jujur ke pasanganmu!' }
];
let todCurrentPlayer = 'Lagsya', todCategory = 'all', todUsedTexts = new Set();
function getAllTodCards() { let c = []; try { c = JSON.parse(localStorage.getItem('galeri_custom_tod') || '[]'); } catch (e) {} return [...DEFAULT_TOD_CARDS, ...c]; }
function nextTodTurn() { setActiveGamePlayer(activeGamePlayer === 'Lagsya' ? 'Alisya' : 'Lagsya'); }
function setTodCategory(cat, el) { todCategory = cat; document.querySelectorAll('.tod-cat').forEach(b => b.classList.remove('active')); if (el) el.classList.add('active'); }
function drawTodCard(mode) {
  const chosen = mode === 'random' ? (Math.random() < 0.5 ? 'truth' : 'dare') : mode;
  let pool = getAllTodCards().filter(c => c.type === chosen && (todCategory === 'all' || c.cat === todCategory));
  let unplayed = pool.filter(c => !todUsedTexts.has(c.text)); if (!unplayed.length) { pool.forEach(c => todUsedTexts.delete(c.text)); unplayed = pool; }
  const picked = unplayed[Math.floor(Math.random() * unplayed.length)];
  todUsedTexts.add(picked.text); saveGameScore('tod', activeGamePlayer, 1, '1 ronde');
  const cardEl = document.getElementById('todCard'); cardEl.classList.remove('is-truth', 'is-dare');
  cardEl.classList.add(chosen === 'truth' ? 'is-truth' : 'is-dare');
  document.getElementById('todBadge').textContent = `${chosen.toUpperCase()} • ${activeGamePlayer.toUpperCase()}`;
  document.getElementById('todText').textContent = picked.text;
}
function addCustomTod() {
  const input = document.getElementById('customTodInput'), text = input.value.trim(); if (!text) return;
  let custom = []; try { custom = JSON.parse(localStorage.getItem('galeri_custom_tod') || '[]'); } catch (e) {}
  custom.push({ type: document.getElementById('customTodType').value, cat: document.getElementById('customTodCat').value, text });
  localStorage.setItem('galeri_custom_tod', JSON.stringify(custom)); input.value = '';
  showToast('Kartu Truth/Dare baru ditambahkan!', true);
}

// =======================================================
// GALERI, PIN LOCK & DRIVE SYNC
// =======================================================
function handleImgError(imgEl, photoId) {
  if (imgEl.dataset.retried === '1') return; imgEl.dataset.retried = '1';
  if (base64Cache[photoId]) { imgEl.src = base64Cache[photoId]; return; }
  fallbackQueue.push({ imgEl, photoId }); processFallbackQueue();
}
async function processFallbackQueue() {
  if (isProcessingFallback || !fallbackQueue.length) return;
  isProcessingFallback = true; const item = fallbackQueue.shift();
  try {
    const dataUrl = await callBackend('getPhotoFallbackBase64', { pin: activePin, fileId: item.photoId });
    if (dataUrl) { base64Cache[item.photoId] = dataUrl; item.imgEl.src = dataUrl; }
  } catch (e) {}
  isProcessingFallback = false; processFallbackQueue();
}

function renderDots() { document.querySelectorAll('#pinDots .dot').forEach((d, i) => d.classList.toggle('filled', i < enteredPin.length)); }
function pressDigit(num) { if (enteredPin.length >= 6) return; document.getElementById('pinError').textContent = ''; enteredPin += num; renderDots(); if (enteredPin.length === 6) submitPin(); }
function backspacePin() { enteredPin = enteredPin.slice(0, -1); renderDots(); }

async function submitPin() {
  if (enteredPin.length < 4) { document.getElementById('pinError').textContent = 'Masukkan 6 digit PIN.'; return; }
  const pinToTry = enteredPin;
  document.getElementById('pinError').style.color = '#9c745c';
  document.getElementById('pinError').textContent = 'Membuka galeri...';
  try {
    const data = await callBackend('unlockGallery', { pin: pinToTry });
    activePin = pinToTry; sessionStorage.setItem('galeri_pin', activePin); galleryData = data;
    document.getElementById('lockScreen').style.display = 'none';
    document.getElementById('appContent').style.display = 'block';
    renderGallery(true);
    loadAgendasFromServer();
  } catch (err) {
    sessionStorage.removeItem('galeri_pin');
    document.getElementById('pinError').style.color = '#d6526e';
    document.getElementById('pinError').textContent = err.message || 'PIN salah!';
    enteredPin = ''; renderDots();
  }
}

async function syncDriveNow() {
  showToast('Menyinkronkan foto & agenda...');
  try {
    galleryData = await callBackend('manualSyncDrive', { pin: activePin });
    await loadAgendasFromServer();
    renderGallery(true);
    showToast('Sinkronisasi selesai!', true);
  } catch (err) { showToast('Gagal sync: ' + err.message, true); }
}

function lockNow() {
  activePin = ''; enteredPin = ''; sessionStorage.removeItem('galeri_pin'); renderDots();
  document.getElementById('pinError').textContent = '';
  document.getElementById('appContent').style.display = 'none';
  document.getElementById('lockScreen').style.display = 'flex';
}

document.addEventListener('keydown', e => {
  if (document.getElementById('lockScreen').style.display === 'none') return;
  if (/^[0-9]$/.test(e.key)) pressDigit(e.key);
  if (e.key === 'Backspace') backspacePin();
  if (e.key === 'Enter') submitPin();
});

window.addEventListener('load', () => {
  const saved = sessionStorage.getItem('galeri_pin');
  if (saved) { enteredPin = saved; renderDots(); submitPin(); }
});

async function handleChangePin() {
  const oldP = document.getElementById('oldPinInput').value.trim(), newP = document.getElementById('newPinInput').value.trim();
  if (!oldP || !newP) return alert('Isi PIN lama dan PIN baru.');
  try {
    await callBackend('changeGalleryPin', { currentPin: oldP, newPin: newP });
    activePin = newP; sessionStorage.setItem('galeri_pin', newP);
    closeModal('pinModal'); showToast('PIN berhasil diperbarui!', true);
  } catch (err) { alert(err.message); }
}

function showToast(msg, autoHide = false) {
  const el = document.getElementById('statusToast');
  if (!msg) { el.style.display = 'none'; return; }
  el.textContent = msg; el.style.display = 'block';
  if (autoHide) setTimeout(() => { el.style.display = 'none'; }, 3200);
}

function setAlbum(album, el) { activeAlbum = album; document.querySelectorAll('.tab').forEach(t => t.classList.remove('active')); el.classList.add('active'); renderGallery(true); }
function loadMorePhotos() { visibleLimit += 12; renderGallery(false); }

function renderGallery(resetLimit = false) {
  if (resetLimit) visibleLimit = 12;
  document.getElementById('titleDisplay').textContent = galleryData.galleryTitle;
  document.getElementById('subtitleDisplay').textContent = galleryData.subtitle;
  filteredPhotos = galleryData.photos.filter(p => activeAlbum === 'Semua' || p.album === activeAlbum);
  document.getElementById('photoCount').textContent = `${filteredPhotos.length} momen`;
  const grid = document.getElementById('galleryGrid'), loadMoreWrap = document.getElementById('loadMoreWrap');
  if (!filteredPhotos.length) { grid.innerHTML = '<p style="color:#988073; text-align:center;">Belum ada foto di album ini.</p>'; loadMoreWrap.style.display = 'none'; return; }
  const slice = filteredPhotos.slice(0, visibleLimit);
  loadMoreWrap.style.display = filteredPhotos.length > visibleLimit ? 'block' : 'none';
  grid.innerHTML = slice.map((p, idx) => `
    <div class="polaroid-card ${p.pinned ? 'is-pinned' : ''}">
      <div class="card-actions">
        <button class="mini-btn" onclick="togglePin('${p.id}')">${p.pinned ? '📌 Lepas' : '📌 Pin'}</button>
        <button class="mini-btn del" onclick="deletePhoto('${p.id}')">Hapus</button>
      </div>
      <div class="photo-frame">
        <img src="${base64Cache[p.id] || p.url}" referrerpolicy="no-referrer" loading="lazy" onerror="handleImgError(this, '${p.id}')" onclick="openLightbox(${idx})">
      </div>
      <div class="polaroid-footer">
        <div class="handwritten-date">${p.caption}</div>
        <div class="card-tags">
          ${p.pinned ? '<span class="pin-pill">♥ Favorit</span>' : ''}
          <span class="album-pill" onclick="cycleAlbum('${p.id}', '${p.album || 'Random'}')">${p.album || 'Random'}</span>
          <span>• ${p.uploadedBy || 'Lagsya'}</span>
        </div>
      </div>
    </div>
  `).join('');
}

async function cycleAlbum(photoId, currentAlbum) {
  const order = ['Nongkrong & Makan', 'Jalan-jalan', 'Photobox', 'Random'];
  const next = order[(order.indexOf(currentAlbum) + 1) % order.length];
  try { galleryData = await callBackend('changePhotoAlbum', { pin: activePin, photoId, newAlbum: next }); renderGallery(false); showToast(`Dipindahkan ke ${next}`, true); } catch (err) { showToast('Gagal: ' + err.message, true); }
}

async function togglePin(photoId) {
  try { galleryData = await callBackend('togglePinPhoto', { pin: activePin, photoId }); renderGallery(false); } catch (err) { showToast('Gagal: ' + err.message, true); }
}

function compressImage(file, maxWidth = 3840, quality = 0.88) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); let w = img.width, h = img.height;
        if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
        c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleBatchUpload() {
  const files = document.getElementById('photoInput').files; if (!files.length) return alert('Pilih minimal 1 foto.');
  const meta = { album: document.getElementById('albumInput').value, uploadedBy: document.getElementById('uploaderInput').value };
  closeModal('uploadModal');
  try {
    for (let i = 0; i < files.length; i++) {
      showToast(`Mengunggah foto ${i + 1} dari ${files.length}...`);
      const b64 = await compressImage(files[i]);
      galleryData = await callBackend('uploadPhotoToDrive', { pin: activePin, base64Data: b64, fileName: `Galeri_4K_${Date.now()}_${i + 1}.jpg`, mimeType: 'image/jpeg', meta });
      renderGallery(false);
    }
    document.getElementById('photoInput').value = ''; showToast('Semua foto berhasil ditambahkan!', true);
  } catch (err) { showToast('Gagal upload: ' + err.message, true); }
}

async function deletePhoto(id) {
  if (!confirm('Hapus foto ini?')) return;
  try { galleryData = await callBackend('deletePhotoFromDrive', { pin: activePin, photoId: id }); renderGallery(false); showToast('Foto dihapus.', true); } catch (err) { showToast('Gagal: ' + err.message, true); }
}

function openEditModal() { document.getElementById('editTitle').value = galleryData.galleryTitle; document.getElementById('editSubtitle').value = galleryData.subtitle; openModal('editModal'); }
async function saveHeader() {
  const t = document.getElementById('editTitle').value.trim() || 'Galeri Berdua', s = document.getElementById('editSubtitle').value.trim();
  closeModal('editModal');
  try { galleryData = await callBackend('updateHeader', { pin: activePin, title: t, subtitle: s }); renderGallery(false); } catch (err) { showToast('Gagal: ' + err.message, true); }
}

function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }
function openLightbox(idx) { if (!filteredPhotos.length) return; currentIdx = idx; updateLightbox(); openModal('lightbox'); }
function updateLightbox() {
  const p = filteredPhotos[currentIdx], lbImg = document.getElementById('lbImg');
  lbImg.dataset.retried = ''; lbImg.onerror = () => handleImgError(lbImg, p.id);
  lbImg.src = base64Cache[p.id] || p.fullUrl || p.url;
  document.getElementById('lbCaption').textContent = p.caption;
  document.getElementById('lbMeta').textContent = `${p.album} • Diunggah oleh ${p.uploadedBy}`;
}
function nextSlide() { currentIdx = (currentIdx + 1) % filteredPhotos.length; updateLightbox(); }
function prevSlide() { currentIdx = (currentIdx - 1 + filteredPhotos.length) % filteredPhotos.length; updateLightbox(); }
function startSlideshow() { if (!filteredPhotos.length) return alert('Belum ada foto.'); openLightbox(0); slideTimer = setInterval(nextSlide, 3500); }
function stopSlideshow() { clearInterval(slideTimer); slideTimer = null; closeModal('lightbox'); }
