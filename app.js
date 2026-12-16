const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwC2oprq1mzOUvTENjjDzQjacrB4aELHQPaqTLJ0qzSvAfKCZbu_P3s6DcREyZQEzAT/exec';

let enteredPin = '';
let activePin = '';
let galleryData = { galleryTitle: 'Galeri Berdua', subtitle: '', photos: [] };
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

function getMaxShotsForTemplate(tpl) {
  const threeShotTemplates = [
    'pink_film',
    'koran_dua_hati',
    'retro_tv',
    'silver_stars',
    'terracotta_scallop'
  ];
  return threeShotTemplates.includes(tpl) ? 3 : 4;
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
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser tidak mendukung getUserMedia');
    }
    try {
      boothStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 3840 },
          height: { ideal: 2160 }
        },
        audio: false
      });
    } catch (e) {
      boothStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });
    }
    videoEl.srcObject = boothStream;
    await videoEl.play();
    videoEl.style.display = 'block';
    hintEl.style.display = 'none';
    btnAuto.style.display = 'inline-block';
    btnSnap.style.display = 'inline-block';
  } catch (err) {
    videoEl.style.display = 'none';
    hintEl.style.display = 'flex';
    btnAuto.style.display = 'none';
    btnSnap.style.display = 'none';
  }
}

function closePhotobox() {
  if (boothStream) {
    boothStream.getTracks().forEach(t => t.stop());
    boothStream = null;
  }
  closeModal('photoboxModal');
}

function selectTemplate(tpl, el) {
  selectedTemplate = tpl;
  document.querySelectorAll('.tpl-opt').forEach(x => x.classList.remove('active'));
  if (el) el.classList.add('active');
  showStripPreview();
  updateMiniSlots();
  renderBoothCanvas();
}

function resetBoothShots() {
  boothShots = [];
  generatedGifDataUrl = '';
  showStripPreview();
  updateMiniSlots();
  renderBoothCanvas();
}

function updateMiniSlots() {
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  const wrap = document.getElementById('miniSlots');
  wrap.style.gridTemplateColumns = `repeat(${maxSlots}, 1fr)`;
  wrap.innerHTML = Array.from({ length: maxSlots }, (_, i) => {
    if (boothShots[i]) {
      return `<div class="slot-thumb"><img src="${boothShots[i].src}"></div>`;
    }
    return `<div class="slot-thumb">Pose ${i + 1}</div>`;
  }).join('');
}

function grabFrameFromVideo() {
  const video = document.getElementById('boothVideo');
  if (!video || !video.videoWidth) return null;

  const tmp = document.createElement('canvas');
  tmp.width = video.videoWidth;
  tmp.height = video.videoHeight;
  const tctx = tmp.getContext('2d');
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = 'high';
  tctx.translate(tmp.width, 0);
  tctx.scale(-1, 1);
  tctx.drawImage(video, 0, 0, tmp.width, tmp.height);

  const flash = document.getElementById('flashOverlay');
  flash.style.opacity = '0.9';
  setTimeout(() => { flash.style.opacity = '0'; }, 180);

  const img = new Image();
  img.src = tmp.toDataURL('image/jpeg', 0.98);
  return img;
}

function captureSingleNow() {
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  if (boothShots.length >= maxSlots) boothShots = [];
  const img = grabFrameFromVideo();
  if (!img) return alert('Kamera belum siap. Gunakan tombol "Kamera HP" atau "Pilih Galeri".');
  img.onload = () => {
    boothShots.push(img);
    generatedGifDataUrl = '';
    showStripPreview();
    updateMiniSlots();
    renderBoothCanvas();
  };
}

async function startAutoCapture() {
  if (isCapturing) return;
  const video = document.getElementById('boothVideo');
  if (!video || !video.videoWidth) {
    return alert('Kamera belum siap. Gunakan tombol "Kamera HP" atau "Pilih Galeri".');
  }

  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  isCapturing = true;
  boothShots = [];
  generatedGifDataUrl = '';
  showStripPreview();
  updateMiniSlots();
  const cdEl = document.getElementById('countdownOverlay');

  for (let pose = 0; pose < maxSlots; pose++) {
    cdEl.style.display = 'block';
    for (let sec = 3; sec >= 1; sec--) {
      cdEl.textContent = sec;
      await new Promise(r => setTimeout(r, 850));
    }
    cdEl.style.display = 'none';
    const img = grabFrameFromVideo();
    if (img) {
      await new Promise(r => { img.onload = r; });
      boothShots.push(img);
      updateMiniSlots();
      renderBoothCanvas();
    }
    await new Promise(r => setTimeout(r, 450));
  }
  isCapturing = false;
}

function addSingleCameraShot(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const maxSlots = getMaxShotsForTemplate(selectedTemplate);
  if (boothShots.length >= maxSlots) boothShots = [];

  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      boothShots.push(img);
      generatedGifDataUrl = '';
      showStripPreview();
      updateMiniSlots();
      renderBoothCanvas();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  input.value = '';
}

function loadPhotosFromDevice(input) {
  const files = Array.from(input.files || []).slice(0, 12);
  if (!files.length) return;
  boothShots = [];
  generatedGifDataUrl = '';
  let loaded = 0;
  files.forEach((f, idx) => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        boothShots[idx] = img;
        loaded++;
        if (loaded === files.length) {
          showStripPreview();
          updateMiniSlots();
          renderBoothCanvas();
        }
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(f);
  });
  input.value = '';
}

// =======================================================
// 18 FILTER WARNA + EFEK OVERLAY (KODAK, Y2K, CAMCORDER, DLL)
// =======================================================
function getCanvasFilterCss(filterType) {
  switch (filterType) {
    case 'kodak_portra':
      return 'brightness(1.06) contrast(1.04) saturate(1.16) sepia(0.14) hue-rotate(-4deg)';
    case 'kodak':
      return 'contrast(1.15) saturate(1.28) sepia(0.24) brightness(1.02)';
    case 'y2k_cyber':
      return 'brightness(1.12) contrast(1.22) saturate(1.38) hue-rotate(-14deg)';
    case 'camcorder_90s':
      return 'contrast(1.18) saturate(1.22) sepia(0.18) hue-rotate(6deg) brightness(0.98)';
    case 'cinestill':
      return 'contrast(1.16) saturate(1.18) hue-rotate(14deg) brightness(0.97)';
    case 'polaroid_fade':
      return 'brightness(1.09) contrast(0.86) saturate(0.92) sepia(0.20)';
    case 'fuji':
      return 'contrast(1.08) saturate(1.15) hue-rotate(10deg) brightness(1.04)';
    case 'soft':
      return 'brightness(1.08) contrast(0.94) saturate(1.08) sepia(0.06)';
    case 'strawberry':
      return 'brightness(1.08) contrast(0.98) saturate(1.25) sepia(0.12) hue-rotate(-18deg)';
    case 'rosy':
      return 'brightness(1.05) saturate(1.22) sepia(0.14) hue-rotate(-10deg)';
    case 'golden':
      return 'brightness(1.06) contrast(1.08) saturate(1.32) sepia(0.26)';
    case 'autumn':
      return 'brightness(1.02) contrast(1.12) saturate(1.24) sepia(0.32) hue-rotate(-8deg)';
    case 'pastel':
      return 'brightness(1.11) contrast(0.87) saturate(1.15) hue-rotate(-5deg)';
    case 'mint':
      return 'brightness(1.06) contrast(0.96) saturate(1.08) hue-rotate(18deg)';
    case 'sepia':
      return 'sepia(0.78) contrast(1.05) brightness(0.98)';
    case 'bw':
      return 'grayscale(100%) contrast(1.10)';
    case 'noir':
      return 'grayscale(100%) contrast(1.42) brightness(0.94)';
    default:
      return 'sepia(0.05) saturate(1.04) contrast(1.02)';
  }
}

function drawFilterOverlayEffects(ctx, x, y, w, h, filterType) {
  ctx.save();
  ctx.filter = 'none';

  if (filterType === 'y2k_cyber') {
    const flashGrad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.45, w * 0.1, x + w * 0.5, y + h * 0.5, w * 0.75);
    flashGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    flashGrad.addColorStop(0.6, 'rgba(235, 190, 255, 0.08)');
    flashGrad.addColorStop(1, 'rgba(60, 20, 90, 0.24)');
    ctx.fillStyle = flashGrad;
    ctx.fillRect(x, y, w, h);
  }

  if (filterType === 'camcorder_90s') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    for (let sy = y; sy < y + h; sy += 6) {
      ctx.fillRect(x, sy, w, 2);
    }
    ctx.fillStyle = 'rgba(255, 210, 80, 0.88)';
    ctx.font = `700 ${Math.max(12, Math.round(w * 0.036))}px monospace`;
    ctx.textAlign = 'right';
    ctx.fillText('REC ● 1998', x + w - 14, y + h - 14);
  }

  if (filterType === 'kodak' || filterType === 'kodak_portra') {
    const leak = ctx.createLinearGradient(x, y, x + w * 0.45, y + h * 0.3);
    leak.addColorStop(0, 'rgba(255, 145, 70, 0.18)');
    leak.addColorStop(1, 'rgba(255, 145, 70, 0)');
    ctx.fillStyle = leak;
    ctx.fillRect(x, y, w, h);
  }

  if (filterType === 'cinestill') {
    const halation = ctx.createRadialGradient(x + w * 0.85, y + h * 0.2, 5, x + w * 0.85, y + h * 0.2, w * 0.5);
    halation.addColorStop(0, 'rgba(255, 75, 95, 0.22)');
    halation.addColorStop(1, 'rgba(0, 180, 210, 0.05)');
    ctx.fillStyle = halation;
    ctx.fillRect(x, y, w, h);
  }

  if (filterType === 'polaroid_fade') {
    ctx.fillStyle = 'rgba(245, 236, 218, 0.14)';
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}

function drawCoverImage(ctx, img, x, y, w, h, filterType, radius = 12) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.clip();

  ctx.filter = getCanvasFilterCss(filterType);

  if (img) {
    const ir = img.width / img.height;
    const tr = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (ir > tr) {
      sw = img.height * tr;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / tr;
      sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    drawFilterOverlayEffects(ctx, x, y, w, h, filterType);
  } else {
    ctx.fillStyle = '#f3e6de';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#b09383';
    ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Slot Foto', x + w / 2, y + h / 2 + 10);
  }
  ctx.restore();
}

function drawFlower(ctx, cx, cy, size, petalColor = '#fffdf9', centerColor = '#e5a96d') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = petalColor;
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.ellipse(0, -size * 0.55, size * 0.28, size * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = centerColor;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCherry(ctx, cx, cy, size) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#4e7c44';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-size * 0.35, size * 0.3);
  ctx.quadraticCurveTo(-size * 0.1, -size * 0.4, size * 0.1, -size * 0.5);
  ctx.moveTo(size * 0.35, size * 0.35);
  ctx.quadraticCurveTo(size * 0.2, -size * 0.3, size * 0.1, -size * 0.5);
  ctx.stroke();

  ctx.fillStyle = '#d62848';
  ctx.beginPath(); ctx.arc(-size * 0.38, size * 0.35, size * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(size * 0.35, size * 0.4, size * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// RENDER 17 TEMPLATE RESOLUSI 4K
function renderBoothCanvas() {
  const canvas = document.getElementById('boothCanvas');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const filterType = document.getElementById('boothFilter').value;
  const dateInfo = getIndoDateShort();

  if (selectedTemplate === 'koran_dua_hati') {
    canvas.width = 2160;
    canvas.height = 3240;
    ctx.save();
    ctx.scale(2.4, 2.4);

    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(0, 0, 900, 1350);

    ctx.strokeStyle = '#2b2927';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(40, 42); ctx.lineTo(860, 42); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 118); ctx.lineTo(860, 118); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(40, 126); ctx.lineTo(860, 126); ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(235, 42); ctx.lineTo(235, 118); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(665, 42); ctx.lineTo(665, 118); ctx.stroke();

    ctx.fillStyle = '#2b2927';
    ctx.font = '600 20px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('Edisi Spesial', 138, 88);
    ctx.fillText(dateInfo.full, 762, 88);

    ctx.font = '700 34px "Playfair Display", serif';
    ctx.fillText('✳  Harian Inspirasi  ✳', 450, 92);

    ctx.fillStyle = '#262422';
    ctx.fillRect(40, 142, 820, 42);
    ctx.fillStyle = '#f3efe6';
    ctx.font = 'italic 700 15px "Playfair Display", serif';
    ctx.textAlign = 'left';
    ctx.fillText('VOL. 01, NO. 01', 58, 168);
    ctx.textAlign = 'center';
    ctx.fillText('EDISI DOKUMENTASI', 450, 168);
    ctx.textAlign = 'right';
    ctx.fillText('@LAGSYA.ALISYA', 842, 168);

    ctx.fillStyle = '#262422';
    ctx.fillRect(42, 215, 62, 66);
    ctx.fillStyle = '#f3efe6';
    ctx.font = '700 44px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('K', 73, 264);

    ctx.fillStyle = '#33302d';
    ctx.font = 'italic 500 15px "Playfair Display", serif';
    ctx.textAlign = 'left';
    const leftLines = [
      'ebersamaan menjadi',
      'sumber kekuatan dalam',
      'perjalanan hidup.',
      '',
      'Dengan saling mendukung dan',
      'menghargai satu sama lain, banyak',
      'hal positif dapat tercipta. Hubungan',
      'yang harmonis tidak hanya',
      'dibangun dari kebahagiaan, tetapi',
      'juga dari kerja sama, kepercayaan,',
      'dan saling memahami. Melalui',
      'kebersamaan, setiap langkah terasa',
      'lebih ringan, dan setiap tantangan',
      'dapat dihadapi dengan lebih kuat.'
    ];
    leftLines.forEach((line, idx) => {
      const lx = idx < 3 ? 114 : 42;
      ctx.fillText(line, lx, 232 + idx * 24);
    });

    const sx = 42, sy = 605, sw = 265, sh = 215;
    ctx.fillStyle = '#262422';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.fillStyle = '#f3efe6';
    for (let px = sx + 14; px < sx + sw; px += 28) {
      ctx.beginPath(); ctx.arc(px, sy, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px, sy + sh, 7, 0, Math.PI * 2); ctx.fill();
    }
    for (let py = sy + 14; py < sy + sh; py += 28) {
      ctx.beginPath(); ctx.arc(sx, py, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + sw, py, 7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#d8d2c7';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 16, sy + 16, sw - 32, sh - 32);

    ctx.save();
    ctx.translate(sx + 145, sy + 108);
    ctx.strokeStyle = '#f3efe6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(15, -22, 18, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(15, -8);
    ctx.bezierCurveTo(42, -28, 62, 8, 15, 36);
    ctx.bezierCurveTo(-32, 8, -12, -28, 15, -8);
    ctx.stroke();
    ctx.rotate(-0.65);
    ctx.beginPath(); ctx.arc(-42, 12, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-30, 12); ctx.lineTo(15, 12); ctx.lineTo(15, 22); ctx.moveTo(6, 12); ctx.lineTo(6, 20); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#22201e';
    ctx.font = '700 62px "Playfair Display", serif';
    ctx.textAlign = 'left';
    ctx.fillText('KISAH DUA HATI', 340, 265);

    ctx.font = 'italic 600 18px "Playfair Display", serif';
    ctx.fillText('MELANGKAH BERSAMA MENUJU MASA DEPAN', 342, 302);

    ctx.fillRect(340, 322, 518, 5);
    ctx.fillRect(340, 332, 518, 2);

    ctx.strokeStyle = '#262422';
    ctx.lineWidth = 2;
    ctx.strokeRect(340, 355, 518, 465);
    drawCoverImage(ctx, boothShots[0], 342, 357, 514, 461, filterType, 0);

    ctx.fillStyle = '#262422';
    ctx.fillRect(40, 855, 820, 4);
    ctx.fillRect(40, 864, 820, 1.5);

    ctx.strokeRect(42, 890, 255, 265);
    drawCoverImage(ctx, boothShots[1], 44, 892, 251, 261, filterType, 0);

    ctx.fillStyle = '#33302d';
    ctx.font = 'italic 500 15.5px "Playfair Display", serif';
    const midLines = [
      'Semangat saling menguatkan inilah',
      'yang menjadikan hubungan semakin',
      'bermakna dan penuh inspirasi.',
      'Kebersamaan juga menghadirkan',
      'rasa nyaman dan kehangatan yang',
      'membuat setiap momen terasa lebih',
      'berharga. Dari hal-hal sederhana',
      'hingga pengalaman yang lebih besar,',
      'semua dapat menjadi kenangan',
      'indah ketika dijalani bersama.'
    ];
    midLines.forEach((line, idx) => {
      ctx.fillText(line, 322, 912 + idx * 25);
    });

    ctx.strokeRect(603, 890, 255, 265);
    drawCoverImage(ctx, boothShots[2], 605, 892, 251, 261, filterType, 0);

    ctx.fillStyle = '#262422';
    ctx.fillRect(40, 1190, 820, 56);
    ctx.fillStyle = '#f3efe6';
    ctx.font = 'italic 700 22px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('“BERSAMA, SETIAP PERJALANAN TERASA LEBIH INDAH.”', 450, 1225);

    ctx.fillStyle = '#262422';
    ctx.fillRect(40, 1265, 820, 4);
    ctx.fillRect(40, 1274, 820, 1.5);

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'retro_tv') {
    canvas.width = 2160;
    canvas.height = 5760;
    ctx.save();
    ctx.scale(3.6, 3.6);

    ctx.fillStyle = '#f3c13a';
    ctx.fillRect(0, 0, 600, 1600);

    ctx.save();
    ctx.fillStyle = '#f29bc1';
    ctx.beginPath();
    ctx.moveTo(310, 0);
    ctx.lineTo(600, 0);
    ctx.lineTo(600, 720);
    ctx.quadraticCurveTo(220, 520, 310, 0);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 780);
    ctx.quadraticCurveTo(260, 860, 180, 1600);
    ctx.lineTo(0, 1600);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(600, 1180);
    ctx.quadraticCurveTo(320, 1220, 350, 1600);
    ctx.lineTo(600, 1600);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    for (let gx = 0; gx < 600; gx += 42) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, 1600); ctx.stroke();
    }
    for (let gy = 0; gy < 1600; gy += 42) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(600, gy); ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'italic 700 56px "Playfair Display", serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText('From My', 300, 95);
    ctx.strokeText('Camera Roll', 300, 152);
    ctx.fillStyle = '#1d1b18';
    ctx.fillText('From My', 300, 95);
    ctx.fillText('Camera Roll', 300, 152);
    ctx.restore();

    for (let i = 0; i < 3; i++) {
      const ty = 210 + i * 445;
      const tx = 58, tw = 484, th = 370;

      ctx.fillStyle = '#c89116';
      ctx.fillRect(tx + 40, ty + th - 4, 24, 22);
      ctx.fillRect(tx + tw - 64, ty + th - 4, 24, 22);

      ctx.fillStyle = '#f8cb3c';
      ctx.strokeStyle = '#b98312';
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(tx, ty, tw, th, 36);
      else ctx.rect(tx, ty, tw, th);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d99e1e';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(tx + 24, ty + 24, 342, 305, 26);
      else ctx.rect(tx + 24, ty + 24, 342, 305);
      ctx.fill();

      drawCoverImage(ctx, boothShots[i], tx + 32, ty + 32, 326, 289, filterType, 22);

      ctx.fillStyle = '#47433d';
      ctx.fillRect(tx + 386, ty + 36, 72, 280);
      [85, 165, 245].forEach(ky => {
        ctx.fillStyle = '#d8d5ce';
        ctx.beginPath(); ctx.arc(tx + 422, ty + ky, 26, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2c2925'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(tx + 406, ty + ky); ctx.lineTo(tx + 438, ty + ky); ctx.stroke();
      });
    }

    ctx.save();
    ctx.fillStyle = '#f49ac2';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(410, 265, 135, 82, 20);
    else ctx.rect(410, 265, 135, 82);
    ctx.fill(); ctx.stroke();
    [452, 502].forEach(ex => {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(ex, 306, 18, 26, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#181818'; ctx.beginPath(); ctx.ellipse(ex - 4, 306, 10, 18, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#f8cb3c';
    ctx.strokeStyle = '#22201e';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(115, 680, 75, 52, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    [92, 136].forEach(ex => {
      ctx.fillStyle = '#6db6e8'; ctx.beginPath(); ctx.ellipse(ex, 675, 18, 25, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#181818'; ctx.beginPath(); ctx.ellipse(ex - 4, 675, 9, 16, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();

    drawFlower(ctx, 465, 1445, 78, '#f49ac2', '#f8cb3c');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(455, 1442, 10, 0, Math.PI * 2); ctx.arc(477, 1442, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#181818';
    ctx.beginPath(); ctx.arc(453, 1442, 5, 0, Math.PI * 2); ctx.arc(475, 1442, 5, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'silver_stars') {
    canvas.width = 2160;
    canvas.height = 5760;
    ctx.save();
    ctx.scale(3.6, 3.6);

    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(0, 0, 600, 1600);

    for (let i = 0; i < 3; i++) {
      const y = 75 + i * 390;
      drawCoverImage(ctx, boothShots[i], 85, y, 430, 365, filterType === 'none' ? 'bw' : filterType, 4);
    }

    ctx.fillStyle = '#e4e6ea';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(110, 1295, 380, 215, 28);
    else ctx.rect(110, 1295, 380, 215);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(122, 1307, 356, 191, 22);
    else ctx.rect(122, 1307, 356, 191);
    ctx.stroke();

    ctx.save();
    ctx.translate(300, 1395);
    ctx.rotate(-0.08);
    ctx.fillStyle = '#2b2d30';
    ctx.font = '700 42px "Caveat", cursive';
    ctx.textAlign = 'center';
    ctx.fillText('Lagsya & Alisya', 0, -5);
    ctx.fillText(`memories ${dateInfo.full}`, 0, 42);
    ctx.restore();

    const drawSilverStar = (cx, cy, r) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      const grad = ctx.createLinearGradient(-r, -r, r, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.5, '#b8bec7');
      grad.addColorStop(1, '#7a808a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rad = k % 2 === 0 ? r : r * 0.45;
        const ang = (k * Math.PI) / 5 - Math.PI / 2;
        if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const starCoords = [
      [75, 165, 24], [520, 275, 24], [150, 445, 28],
      [535, 585, 26], [78, 825, 28], [520, 1020, 24],
      [78, 1210, 26], [465, 1215, 28], [265, 1295, 26], [385, 1525, 22]
    ];
    starCoords.forEach(s => drawSilverStar(s[0], s[1], s[2]));

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'terracotta_scallop') {
    canvas.width = 2160;
    canvas.height = 5760;
    ctx.save();
    ctx.scale(3.6, 3.6);

    ctx.fillStyle = '#f3ece1';
    ctx.fillRect(0, 0, 600, 1600);
    ctx.fillStyle = '#b94e34';
    for (let sx = 0; sx < 600; sx += 92) {
      ctx.fillRect(sx, 0, 46, 1600);
    }

    for (let i = 0; i < 3; i++) {
      const cy = 285 + i * 505;
      const bw = 430, bh = 420;
      const bx = (600 - bw) / 2;
      const by = cy - bh / 2;

      ctx.fillStyle = '#e8dfd1';
      ctx.strokeStyle = '#3d6b52';
      ctx.lineWidth = 3;
      const step = 36;
      for (let rx = bx + 18; rx <= bx + bw - 18; rx += step) {
        ctx.beginPath(); ctx.arc(rx, by, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(rx, by + bh, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      for (let ry = by + 18; ry <= by + bh - 18; ry += step) {
        ctx.beginPath(); ctx.arc(bx, ry, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(bx + bw, ry, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }

      ctx.fillStyle = '#e8dfd1';
      ctx.fillRect(bx, by, bw, bh);

      drawCoverImage(ctx, boothShots[i], bx + 36, by + 36, bw - 72, bh - 72, filterType, 36);
    }

    ctx.save();
    ctx.translate(485, 610);
    ctx.rotate(0.15);
    ctx.fillStyle = '#f5efe6';
    ctx.beginPath(); ctx.arc(0, 0, 68, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f1d1b';
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.bezierCurveTo(32, -48, 65, -5, 0, 42);
    ctx.bezierCurveTo(-65, -5, -32, -48, 0, -18);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(105, 1140);
    ctx.rotate(-0.35);
    ctx.strokeStyle = '#1f1d1b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(-28, 0, 26, 12, -0.2, 0, Math.PI * 2);
    ctx.ellipse(28, 0, 26, 12, 0.2, 0, Math.PI * 2);
    ctx.moveTo(0, 4); ctx.lineTo(-24, 42);
    ctx.moveTo(0, 4); ctx.lineTo(24, 42);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'ransom_collage') {
    canvas.width = 2160;
    canvas.height = 6336;
    ctx.save();
    ctx.scale(3.6, 3.6);

    ctx.fillStyle = '#c4381c';
    ctx.fillRect(0, 0, 600, 1240);
    ctx.fillStyle = '#eae5dc';
    ctx.fillRect(0, 1240, 600, 520);

    ctx.fillStyle = '#141414';
    ctx.fillRect(58, 70, 484, 1340);

    for (let i = 0; i < 4; i++) {
      const y = 92 + i * 326;
      drawCoverImage(ctx, boothShots[i], 76, y, 448, 304, filterType === 'none' ? 'bw' : filterType, 0);
    }

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(15, 20); ctx.lineTo(145, 75); ctx.lineTo(105, 115); ctx.lineTo(195, 165);
    ctx.lineTo(75, 225); ctx.lineTo(95, 155); ctx.lineTo(15, 115);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e5b93b';
    ctx.beginPath();
    ctx.moveTo(28, 34); ctx.lineTo(132, 80); ctx.lineTo(96, 115); ctx.lineTo(176, 160);
    ctx.lineTo(84, 208); ctx.lineTo(102, 148); ctx.lineTo(28, 112);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(515, 1140);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, -25, 78, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2b830';
    ctx.beginPath(); ctx.arc(0, -25, 68, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-66, -42, 132, 34);
    ctx.fillStyle = '#d99e1e';
    ctx.fillRect(-16, 48, 32, 22);
    ctx.restore();

    const drawRansomWord = (letters, startX, startY) => {
      let curX = startX;
      letters.forEach(item => {
        ctx.save();
        ctx.translate(curX + 24, startY);
        ctx.rotate(item.rot);
        ctx.fillStyle = item.bg;
        ctx.fillRect(-24, -30, 48, 56);
        ctx.fillStyle = item.fg;
        ctx.font = '700 36px "Playfair Display", serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.ch, 0, 12);
        ctx.restore();
        curX += 54;
      });
    };

    drawRansomWord([
      { ch: 'T', bg: '#ffffff', fg: '#181818', rot: -0.06 },
      { ch: 'o', bg: '#e3dcd0', fg: '#181818', rot: 0.05 },
      { ch: 'g', bg: '#dcd5c9', fg: '#2b4c7e', rot: -0.04 },
      { ch: 'e', bg: '#6a4c7a', fg: '#ffffff', rot: 0.08 },
      { ch: 't', bg: '#d8d2c5', fg: '#181818', rot: -0.05 },
      { ch: 'h', bg: '#b83b24', fg: '#ffffff', rot: 0.04 },
      { ch: 'e', bg: '#d6d2c4', fg: '#4c6b53', rot: -0.07 },
      { ch: 'r', bg: '#b83b24', fg: '#ffffff', rot: 0.06 }
    ], 82, 1485);

    drawRansomWord([
      { ch: 'L', bg: '#181818', fg: '#ffffff', rot: 0.05 },
      { ch: '&', bg: '#e5b93b', fg: '#181818', rot: -0.06 },
      { ch: 'A', bg: '#6a4c7a', fg: '#ffffff', rot: 0.04 },
      { ch: '♥', bg: '#b83b24', fg: '#ffffff', rot: -0.05 },
      { ch: '2', bg: '#e3dcd0', fg: '#181818', rot: 0.07 },
      { ch: '0', bg: '#2b4c7e', fg: '#ffffff', rot: -0.04 },
      { ch: '2', bg: '#e5b93b', fg: '#181818', rot: 0.05 },
      { ch: '6', bg: '#181818', fg: '#ffffff', rot: -0.06 }
    ], 82, 1565);

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'cream_scrapbook' || selectedTemplate === 'sage_botanical') {
    canvas.width = 2700;
    canvas.height = 3375;
    ctx.save();
    ctx.scale(2.5, 2.5);

    if (selectedTemplate === 'cream_scrapbook') {
      ctx.fillStyle = '#f7efe6';
      ctx.fillRect(0, 0, 1080, 1350);

      ctx.fillStyle = 'rgba(180, 150, 130, 0.16)';
      for (let gx = 30; gx < 1080; gx += 36) {
        for (let gy = 30; gy < 1350; gy += 36) {
          ctx.beginPath(); ctx.arc(gx, gy, 2, 0, Math.PI * 2); ctx.fill();
        }
      }

      ctx.save();
      ctx.shadowColor = 'rgba(92, 67, 53, 0.16)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(85, 85, 910, 1180);
      ctx.restore();

      const positions = [[125, 130], [555, 130], [125, 600], [555, 600]];
      positions.forEach((pos, idx) => drawCoverImage(ctx, boothShots[idx], pos[0], pos[1], 400, 440, filterType, 8));

      ctx.fillStyle = '#6e473b';
      ctx.font = '700 42px "Playfair Display", serif';
      ctx.textAlign = 'center';
      ctx.fillText('WITH LOVE', 540, 1135);

      ctx.fillStyle = '#b86b7a';
      ctx.font = '600 32px "Caveat", cursive';
      ctx.fillText(`Lagsya & Alisya  •  ${dateInfo.full}`, 540, 1195);

      drawFlower(ctx, 135, 1180, 34);
      drawFlower(ctx, 945, 1180, 34);
    } else {
      ctx.fillStyle = '#e5ede3';
      ctx.fillRect(0, 0, 1080, 1350);

      ctx.strokeStyle = '#738c6e';
      ctx.lineWidth = 4;
      ctx.strokeRect(45, 45, 990, 1260);

      ctx.fillStyle = '#fcfdf9';
      ctx.fillRect(80, 80, 920, 1190);

      const positions = [[120, 125], [560, 125], [120, 595], [560, 595]];
      positions.forEach((pos, idx) => drawCoverImage(ctx, boothShots[idx], pos[0], pos[1], 400, 440, filterType, 6));

      ctx.fillStyle = '#3d5239';
      ctx.font = 'italic 700 44px "Playfair Display", serif';
      ctx.textAlign = 'center';
      ctx.fillText('Botanical Memories', 540, 1135);

      ctx.fillStyle = '#698264';
      ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`Lagsya & Alisya • ${dateInfo.full}`, 540, 1195);

      drawFlower(ctx, 145, 1165, 30, '#d9e6d5', '#5d7a57');
      drawFlower(ctx, 935, 1165, 30, '#d9e6d5', '#5d7a57');
    }

    ctx.restore();
    return;
  }

  if (selectedTemplate === 'pink_film') {
    canvas.width = 2250;
    canvas.height = 3375;
    ctx.save();
    ctx.scale(2.5, 2.5);

    ctx.fillStyle = '#df6589';
    ctx.fillRect(0, 0, 900, 1350);

    ctx.save();
    ctx.fillStyle = '#fff5f7';
    ctx.font = 'italic 700 84px "Playfair Display", serif';
    ctx.textAlign = 'left';
    ctx.fillText('Our', 65, 420);
    ctx.fillText('Sweet', 65, 515);
    ctx.fillText('Story', 65, 610);

    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('LAGSYA & ALISYA', 68, 700);
    ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(dateInfo.full, 68, 735);
    ctx.restore();

    ctx.save();
    ctx.translate(410, -20);
    ctx.rotate(-0.04);
    ctx.fillStyle = '#fffaf7';
    ctx.fillRect(0, 0, 420, 1410);

    ctx.fillStyle = '#df6589';
    for (let fy = 30; fy < 1390; fy += 48) {
      ctx.fillRect(14, fy, 18, 26);
      ctx.fillRect(388, fy, 18, 26);
    }

    for (let i = 0; i < 3; i++) {
      const y = 55 + i * 440;
      drawCoverImage(ctx, boothShots[i], 48, y, 324, 410, filterType, 4);
    }
    ctx.restore();
    ctx.restore();
    return;
  }

  canvas.width = 2160;
  canvas.height = 6336;
  ctx.save();
  ctx.scale(3.6, 3.6);

  if (selectedTemplate === 'floral_pink') {
    ctx.fillStyle = '#f8dce0';
    ctx.fillRect(0, 0, 600, 1760);

    [110, 195, 300, 405, 490].forEach((fx, i) => {
      drawFlower(ctx, fx, i % 2 === 0 ? 52 : 66, 26);
      drawFlower(ctx, fx, i % 2 === 0 ? 1705 : 1690, 26);
    });

    for (let i = 0; i < 4; i++) {
      const y = 120 + i * 380;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(46, y - 6, 508, 356);
      drawCoverImage(ctx, boothShots[i], 52, y, 496, 344, filterType, 6);
    }

    ctx.fillStyle = '#4e362c';
    ctx.font = '700 34px "Caveat", cursive';
    ctx.textAlign = 'left';
    ctx.fillText('Enjoy Life', 64, 452);
    ctx.textAlign = 'right';
    ctx.fillText('You are loved', 536, 832);
    ctx.textAlign = 'left';
    ctx.fillText(`Be happy ♥  (${dateInfo.full})`, 64, 1592);

  } else if (selectedTemplate === 'maroon_stamp') {
    ctx.fillStyle = '#6b272c';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.fillStyle = '#f9ebe0';
    ctx.font = 'italic 700 40px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('Photo Booth', 300, 74);

    ctx.fillStyle = '#fdf7f0';
    ctx.fillRect(58, 105, 484, 1545);
    ctx.fillStyle = '#6b272c';
    for (let sy = 115; sy < 1645; sy += 26) {
      ctx.beginPath(); ctx.arc(58, sy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(542, sy, 8, 0, Math.PI * 2); ctx.fill();
    }

    for (let i = 0; i < 4; i++) {
      const y = 135 + i * 365;
      drawCoverImage(ctx, boothShots[i], 82, y, 436, 340, filterType, 6);
    }

    ctx.save();
    ctx.fillStyle = '#7c1f26';
    ctx.beginPath(); ctx.arc(495, 1605, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a33b43';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(495, 1605, 33, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f9ebe0';
    ctx.font = '700 24px "Playfair Display", serif';
    ctx.fillText('L&A', 495, 1613);
    ctx.restore();

    ctx.fillStyle = '#6b272c';
    ctx.font = '700 28px "Caveat", cursive';
    ctx.textAlign = 'left';
    ctx.fillText(`Lagsya & Alisya • ${dateInfo.full}`, 86, 1622);

  } else if (selectedTemplate === 'brown_polka') {
    ctx.fillStyle = '#2d211d';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.fillStyle = '#f5ede6';
    const dots = [
      [75, 220], [525, 160], [65, 580], [535, 520],
      [80, 960], [520, 890], [65, 1340], [530, 1280], [95, 1630]
    ];
    dots.forEach(pt => {
      ctx.beginPath(); ctx.arc(pt[0], pt[1], 12, 0, Math.PI * 2); ctx.fill();
    });

    ctx.fillStyle = '#f5ede6';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(dateInfo.d, 68, 95);
    ctx.fillText('•', 68, 120);
    ctx.fillText(dateInfo.m, 68, 145);

    ctx.fillStyle = '#faf5f0';
    ctx.fillRect(125, 95, 350, 1520);

    for (let i = 0; i < 4; i++) {
      const y = 120 + i * 365;
      drawCoverImage(ctx, boothShots[i], 145, y, 310, 340, filterType, 6);
    }

    ctx.save();
    ctx.translate(485, 1665);
    ctx.rotate(-0.18);
    ctx.fillStyle = '#f5ede6';
    ctx.font = '700 48px "Caveat", cursive';
    ctx.textAlign = 'center';
    ctx.fillText('Lagsya & Alisya', 0, 0);
    ctx.restore();

  } else if (selectedTemplate === 'bw_minimal') {
    ctx.fillStyle = '#261e1b';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(130, 80, 340, 1540);

    for (let i = 0; i < 4; i++) {
      const y = 105 + i * 370;
      drawCoverImage(ctx, boothShots[i], 148, y, 304, 345, 'bw', 2);
    }

    ctx.save();
    ctx.translate(480, 1665);
    ctx.rotate(-0.15);
    ctx.fillStyle = '#f7efe8';
    ctx.font = '700 44px "Caveat", cursive';
    ctx.textAlign = 'center';
    ctx.fillText(dateInfo.full, 0, 0);
    ctx.restore();

  } else if (selectedTemplate === 'vintage_news') {
    ctx.fillStyle = '#ede5d5';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.strokeStyle = '#3a3228';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 552, 1712);

    ctx.fillStyle = '#2b241d';
    ctx.font = '700 46px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('THE DAILY LOVE', 300, 82);

    ctx.fillRect(42, 96, 516, 3);
    ctx.font = '600 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`EDITION: LAGSYA & ALISYA   •   ${dateInfo.full}`, 300, 120);
    ctx.fillRect(42, 130, 516, 2);

    for (let i = 0; i < 4; i++) {
      const y = 152 + i * 375;
      drawCoverImage(ctx, boothShots[i], 52, y, 496, 348, filterType, 2);
    }

    ctx.fillStyle = '#2b241d';
    ctx.font = 'italic 700 28px "Playfair Display", serif';
    ctx.fillText('“Captured Moments That Last Forever”', 300, 1695);

  } else if (selectedTemplate === 'sky_gingham') {
    ctx.fillStyle = '#eef6fc';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.fillStyle = 'rgba(147, 197, 235, 0.28)';
    for (let gx = 0; gx < 600; gx += 40) ctx.fillRect(gx, 0, 20, 1760);
    for (let gy = 0; gy < 1760; gy += 40) ctx.fillRect(0, gy, 600, 20);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(44, 70, 512, 1590);

    for (let i = 0; i < 4; i++) {
      const y = 95 + i * 368;
      drawCoverImage(ctx, boothShots[i], 64, y, 472, 344, filterType, 10);
    }

    ctx.fillStyle = '#3d749e';
    ctx.font = '700 38px "Caveat", cursive';
    ctx.textAlign = 'center';
    ctx.fillText(`Lagsya & Alisya ☁️ ${dateInfo.full}`, 300, 1622);

  } else if (selectedTemplate === 'coquette_cherry') {
    ctx.fillStyle = '#fff3f6';
    ctx.fillRect(0, 0, 600, 1760);

    ctx.strokeStyle = '#e87a96';
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 28, 544, 1704);
    ctx.setLineDash([]);

    drawCherry(ctx, 85, 70, 32);
    drawCherry(ctx, 515, 70, 32);

    ctx.fillStyle = '#c43b5b';
    ctx.font = 'italic 700 36px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('Sweet Like Cherry', 300, 82);

    for (let i = 0; i < 4; i++) {
      const y = 115 + i * 372;
      drawCoverImage(ctx, boothShots[i], 58, y, 484, 346, filterType, 16);
    }

    drawCherry(ctx, 85, 1665, 32);
    drawCherry(ctx, 515, 1665, 32);
    ctx.fillStyle = '#c43b5b';
    ctx.font = '700 34px "Caveat", cursive';
    ctx.fillText(`xoxo Lagsya & Alisya • ${dateInfo.full}`, 300, 1675);

  } else if (selectedTemplate === 'y2k_pixel') {
    const grad = ctx.createLinearGradient(0, 0, 600, 1760);
    grad.addColorStop(0, '#c8b6ff');
    grad.addColorStop(0.5, '#ffd6ff');
    grad.addColorStop(1, '#bbd0ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 600, 1760);

    ctx.fillStyle = '#3c2a6e';
    ctx.fillRect(42, 42, 516, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('★ PHOTOBOOTH_2000.EXE', 60, 71);
    ctx.textAlign = 'right';
    ctx.fillText('[ - ] [ □ ] [ X ]', 540, 71);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(42, 86, 516, 1610);

    for (let i = 0; i < 4; i++) {
      const y = 110 + i * 370;
      drawCoverImage(ctx, boothShots[i], 62, y, 476, 344, filterType, 0);
    }

    ctx.fillStyle = '#3c2a6e';
    ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`✦ LAGSYA ♥ ALISYA • ${dateInfo.full} ✦`, 300, 1652);

  } else if (selectedTemplate === 'golden_sunset') {
    const grad = ctx.createLinearGradient(0, 0, 0, 1760);
    grad.addColorStop(0, '#ff9a76');
    grad.addColorStop(0.5, '#ffcad4');
    grad.addColorStop(1, '#f4a261');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 600, 1760);

    for (let i = 0; i < 4; i++) {
      const y = 85 + i * 380;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(48, y - 6, 504, 356);
      drawCoverImage(ctx, boothShots[i], 54, y, 492, 344, filterType, 6);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 700 38px "Playfair Display", serif';
    ctx.textAlign = 'center';
    ctx.fillText('Golden Hour With You', 300, 1662);
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`Lagsya & Alisya • ${dateInfo.full}`, 300, 1702);
  }

  ctx.restore();
}

// =======================================================
// INTERNAL GIF ENCODER (MURNI JS - TANPA LIBRARY LUAR)
// =======================================================
function encodeFramesToGifDataUrl(canvases, delayCs = 42) {
  const width = canvases[0].width;
  const height = canvases[0].height;
  const out = [];

  const writeStr = s => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
  const writeU16 = v => { out.push(v & 0xff, (v >> 8) & 0xff); };

  const palette = [];
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette.push([r * 51, g * 51, b * 51]);
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i / 39) * 255);
    palette.push([v, v, v]);
  }

  writeStr('GIF89a');
  writeU16(width);
  writeU16(height);
  out.push(0xf7, 0, 0);

  for (let i = 0; i < 256; i++) {
    out.push(palette[i][0], palette[i][1], palette[i][2]);
  }

  out.push(0x21, 0xff, 0x0b);
  writeStr('NETSCAPE2.0');
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  canvases.forEach(cvs => {
    const imgData = cvs.getContext('2d').getImageData(0, 0, width, height).data;
    const indices = new Uint8Array(width * height);

    for (let p = 0, idx = 0; p < imgData.length; p += 4, idx++) {
      const r = imgData[p], g = imgData[p + 1], b = imgData[p + 2];
      const ri = Math.min(5, Math.round(r / 51));
      const gi = Math.min(5, Math.round(g / 51));
      const bi = Math.min(5, Math.round(b / 51));
      indices[idx] = ri * 36 + gi * 6 + bi;
    }

    out.push(0x21, 0xf9, 0x04, 0x00);
    writeU16(delayCs);
    out.push(0x00, 0x00);

    out.push(0x2c);
    writeU16(0);
    writeU16(0);
    writeU16(width);
    writeU16(height);
    out.push(0x00);

    const minCodeSize = 8;
    out.push(minCodeSize);
    const lzwBytes = lzwEncode(indices, minCodeSize);
    for (let offset = 0; offset < lzwBytes.length; offset += 255) {
      const chunk = lzwBytes.slice(offset, offset + 255);
      out.push(chunk.length);
      for (let k = 0; k < chunk.length; k++) out.push(chunk[k]);
    }
    out.push(0x00);
  });

  out.push(0x3b);

  const u8 = new Uint8Array(out);
  let binary = '';
  for (let i = 0; i < u8.length; i += 8192) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
  }
  return 'data:image/gif;base64,' + btoa(binary);
}

function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let dict = new Map();

  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = code => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  emit(clearCode);
  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  emit(prefix);
  emit(endCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return bytes;
}

function buildGifDataUrlFromShots() {
  const validShots = boothShots.filter(Boolean);
  if (validShots.length < 2) return null;

  const filterType = document.getElementById('boothFilter').value;
  const dateInfo = getIndoDateShort();

  const frameCanvases = validShots.map((img, idx) => {
    const fc = document.createElement('canvas');
    fc.width = 480;
    fc.height = 600;
    const fctx = fc.getContext('2d');
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';

    fctx.fillStyle = '#fff9f6';
    fctx.fillRect(0, 0, 480, 600);

    fctx.strokeStyle = '#ead7cb';
    fctx.lineWidth = 4;
    fctx.strokeRect(10, 10, 460, 580);

    drawCoverImage(fctx, img, 26, 28, 428, 462, filterType, 10);

    fctx.fillStyle = '#573e30';
    fctx.font = '700 28px "Caveat", cursive';
    fctx.textAlign = 'center';
    fctx.fillText(`Lagsya & Alisya ♥  (${idx + 1}/${validShots.length})`, 240, 534);

    fctx.fillStyle = '#988073';
    fctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
    fctx.fillText(dateInfo.full, 240, 562);

    return fc;
  });

  const sequence = frameCanvases.length >= 3
    ? [...frameCanvases, ...frameCanvases.slice(1, -1).reverse()]
    : frameCanvases;

  generatedGifDataUrl = encodeFramesToGifDataUrl(sequence, 42);
  return generatedGifDataUrl;
}

async function generateBoothGif() {
  const validShots = boothShots.filter(Boolean);
  if (validShots.length < 2) {
    return alert('Minimal harus ada 2 foto dulu (jepret kamera atau pilih dari galeri) untuk membuat GIF animasi!');
  }

  const btnGif = document.getElementById('btnMakeGif');
  const origText = btnGif ? btnGif.textContent : '';
  if (btnGif) {
    btnGif.textContent = '⏳ Merangkai GIF...';
    btnGif.disabled = true;
  }

  await new Promise(r => setTimeout(r, 40));

  try {
    const gifUrl = buildGifDataUrlFromShots();
    const gifImg = document.getElementById('gifPreviewImg');
    if (gifImg && gifUrl) {
      gifImg.src = gifUrl;
      gifImg.style.display = 'block';
    }
    document.getElementById('boothCanvas').style.display = 'none';
    const backBtn = document.getElementById('btnBackToStrip');
    if (backBtn) backBtn.style.display = 'inline-block';

    showToast('Preview GIF siap! Kamu bisa langsung simpan GIF atau simpan keduanya.', true);
  } catch (err) {
    alert('Gagal membuat GIF: ' + err.message);
  } finally {
    if (btnGif) {
      btnGif.textContent = origText;
      btnGif.disabled = false;
    }
  }
}

async function saveGifDirectToGallery() {
  const validShots = boothShots.filter(Boolean);
  if (validShots.length < 2) {
    return alert('Minimal harus ada 2 foto dulu untuk menyimpan GIF animasi!');
  }
  const uploader = document.getElementById('boothUploader').value;
  closePhotobox();
  showToast('Merangkai & menyimpan GIF animasi ke Google Drive...');

  await new Promise(r => setTimeout(r, 40));
  try {
    const gifUrl = generatedGifDataUrl || buildGifDataUrlFromShots();
    galleryData = await callBackend('uploadPhotoToDrive', {
      pin: activePin,
      base64Data: gifUrl,
      fileName: `Photobox_GIF_${Date.now()}.gif`,
      mimeType: 'image/gif',
      meta: { album: 'Photobox', uploadedBy: uploader }
    });
    renderGallery(true);
    showToast('GIF animasi berhasil disimpan ke Google Drive!', true);
  } catch (err) {
    showToast('Gagal menyimpan GIF: ' + err.message, true);
  }
}

async function saveBothToGallery() {
  const validShots = boothShots.filter(Boolean);
  if (!validShots.length) {
    return alert('Ambil foto atau pilih foto dulu sebelum menyimpan.');
  }
  if (validShots.length < 2) {
    return alert('Untuk menyimpan Foto + GIF sekaligus, ambil minimal 2 pose foto dulu ya!');
  }

  const canvas = document.getElementById('boothCanvas');
  const photoDataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const uploader = document.getElementById('boothUploader').value;
  const stamp = Date.now();

  closePhotobox();
  showToast('1/2 • Menyimpan Foto Strip 4K ke Google Drive...');

  try {
    galleryData = await callBackend('uploadPhotoToDrive', {
      pin: activePin,
      base64Data: photoDataUrl,
      fileName: `Photobox_4K_${stamp}.jpg`,
      mimeType: 'image/jpeg',
      meta: { album: 'Photobox', uploadedBy: uploader }
    });
    renderGallery(true);

    showToast('2/2 • Merangkai & menyimpan GIF Animasi ke Google Drive...');
    await new Promise(r => setTimeout(r, 40));
    const gifUrl = generatedGifDataUrl || buildGifDataUrlFromShots();

    galleryData = await callBackend('uploadPhotoToDrive', {
      pin: activePin,
      base64Data: gifUrl,
      fileName: `Photobox_GIF_${stamp}.gif`,
      mimeType: 'image/gif',
      meta: { album: 'Photobox', uploadedBy: uploader }
    });
    renderGallery(true);
    showToast('Mantap! Foto 4K + GIF Animasi keduanya tersimpan di Google Drive!', true);
  } catch (err) {
    showToast('Gagal menyimpan keduanya: ' + err.message, true);
  }
}

function downloadBoothResult() {
  const gifEl = document.getElementById('gifPreviewImg');
  if (gifEl && gifEl.style.display !== 'none' && generatedGifDataUrl) {
    const link = document.createElement('a');
    link.download = `Photobox_GIF_Lagsya_Alisya_${Date.now()}.gif`;
    link.href = generatedGifDataUrl;
    link.click();
    return;
  }

  const canvas = document.getElementById('boothCanvas');
  const link = document.createElement('a');
  link.download = `Photobox_4K_Lagsya_Alisya_${Date.now()}.jpg`;
  link.href = canvas.toDataURL('image/jpeg', 0.98);
  link.click();
}

function downloadBothResults() {
  const validShots = boothShots.filter(Boolean);
  if (!validShots.length) return alert('Ambil foto dulu sebelum download.');

  const stamp = Date.now();
  const canvas = document.getElementById('boothCanvas');
  const linkPhoto = document.createElement('a');
  linkPhoto.download = `Photobox_4K_Lagsya_Alisya_${stamp}.jpg`;
  linkPhoto.href = canvas.toDataURL('image/jpeg', 0.98);
  linkPhoto.click();

  if (validShots.length >= 2) {
    const gifUrl = generatedGifDataUrl || buildGifDataUrlFromShots();
    setTimeout(() => {
      const linkGif = document.createElement('a');
      linkGif.download = `Photobox_GIF_Lagsya_Alisya_${stamp}.gif`;
      linkGif.href = gifUrl;
      linkGif.click();
    }, 350);
  }
}

async function saveBoothToGallery() {
  if (!boothShots.length) return alert('Ambil foto atau pilih foto dulu sebelum menyimpan ke galeri.');
  const canvas = document.getElementById('boothCanvas');
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const uploader = document.getElementById('boothUploader').value;
  const fileName = `Photobox_4K_${Date.now()}.jpg`;

  closePhotobox();
  showToast('Menyimpan hasil Photobox 4K ke Google Drive...');

  try {
    galleryData = await callBackend('uploadPhotoToDrive', {
      pin: activePin,
      base64Data: dataUrl,
      fileName: fileName,
      mimeType: 'image/jpeg',
      meta: { album: 'Photobox', uploadedBy: uploader }
    });
    renderGallery(true);
    showToast('Hasil Photobox 4K berhasil disimpan ke Google Drive!', true);
  } catch (err) {
    showToast('Gagal menyimpan: ' + err.message, true);
  }
}

// =======================================================
// PUSAT GAME SERU BERDUA & LEADERBOARD PER GAME
// =======================================================
let activeGamePlayer = 'Lagsya';
let activeGameTab = 'matrix';

const GAME_TITLES = {
  matrix: '🏆 Leaderboard: Matrix Memory (Skor Tertinggi)',
  reflex: '🏆 Leaderboard: Adu Refleks (Tercepat ms)',
  schulte: '🏆 Leaderboard: Urut 1–16 (Tercepat Detik)',
  tod: '🏆 Leaderboard: Truth or Dare (Total Ronde)'
};

function openGamesModal() {
  openModal('gamesModal');
  renderLeaderboard();
  initMatrixPreview();
  initSchultePreview();
}

function setActiveGamePlayer(name) {
  activeGamePlayer = name;
  todCurrentPlayer = name;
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

function getGameLeaderboards() {
  try {
    return JSON.parse(localStorage.getItem('galeri_game_leaderboards') || '{}');
  } catch (e) {
    return {};
  }
}

function saveGameScore(gameKey, player, value, displayLabel) {
  const all = getGameLeaderboards();
  if (!all[gameKey]) all[gameKey] = [];

  if (gameKey === 'tod') {
    const existing = all.tod.find(x => x.player === player);
    if (existing) {
      existing.value += 1;
      existing.label = `${existing.value} ronde`;
    } else {
      all.tod.push({ player, value: 1, label: '1 ronde' });
    }
  } else {
    all[gameKey].push({
      player,
      value,
      label: displayLabel,
      date: getIndoDateShort().full
    });
  }

  const lowerIsBetter = gameKey === 'reflex' || gameKey === 'schulte';
  all[gameKey].sort((a, b) => lowerIsBetter ? a.value - b.value : b.value - a.value);
  all[gameKey] = all[gameKey].slice(0, 6);

  localStorage.setItem('galeri_game_leaderboards', JSON.stringify(all));
  if (activeGameTab === gameKey) renderLeaderboard();
}

function renderLeaderboard() {
  const titleEl = document.getElementById('lbGameTitle');
  const listEl = document.getElementById('leaderboardList');
  if (!titleEl || !listEl) return;

  titleEl.textContent = GAME_TITLES[activeGameTab] || '🏆 Leaderboard';
  const rows = getGameLeaderboards()[activeGameTab] || [];

  if (!rows.length) {
    listEl.innerHTML = `<div style="font-size:0.78rem; color:#988073; text-align:center; padding:8px;">Belum ada skor tercatat. Ayo main duluan!</div>`;
    return;
  }

  const medals = ['🥇', '🥈', '🥉', '4.', '5.', '6.'];
  listEl.innerHTML = rows.map((r, idx) => `
    <div class="lb-row ${idx === 0 ? 'top-1' : ''}">
      <span>${medals[idx] || ''} ${r.player === 'Lagsya' ? '👨🏻' : '👩🏻'} <b>${r.player}</b></span>
      <span>${r.label} ${r.date ? `<small style="color:#988073;">(${r.date})</small>` : ''}</span>
    </div>
  `).join('');
}

function resetCurrentLeaderboard() {
  if (!confirm('Reset papan skor untuk game ini?')) return;
  const all = getGameLeaderboards();
  all[activeGameTab] = [];
  localStorage.setItem('galeri_game_leaderboards', JSON.stringify(all));
  renderLeaderboard();
}

// ---------------- GAME 1: MATRIX MEMORY ----------------
let matrixState = { level: 1, lives: 3, score: 0, pattern: new Set(), picked: new Set(), canClick: false };

function initMatrixPreview() {
  const grid = document.getElementById('matrixGrid');
  if (!grid || grid.children.length) return;
  grid.style.gridTemplateColumns = 'repeat(3, 1fr)';
  grid.innerHTML = Array.from({ length: 9 }, () => `<div class="matrix-cell"></div>`).join('');
}

function startMatrixGame() {
  matrixState = { level: 1, lives: 3, score: 0, pattern: new Set(), picked: new Set(), canClick: false };
  document.getElementById('btnStartMatrix').style.display = 'none';
  nextMatrixRound();
}

function nextMatrixRound() {
  const lvl = matrixState.level;
  const gridSize = lvl >= 7 ? 5 : lvl >= 3 ? 4 : 3;
  const totalCells = gridSize * gridSize;
  const targetCount = Math.min(totalCells - 2, lvl + 2);

  matrixState.pattern = new Set();
  matrixState.picked = new Set();
  matrixState.canClick = false;

  while (matrixState.pattern.size < targetCount) {
    matrixState.pattern.add(Math.floor(Math.random() * totalCells));
  }

  document.getElementById('matrixLevel').textContent = lvl;
  document.getElementById('matrixLives').textContent = '❤️'.repeat(matrixState.lives);
  document.getElementById('matrixScore').textContent = matrixState.score;
  document.getElementById('matrixStatus').textContent = `Perhatikan ${targetCount} kotak yang menyala...`;

  const grid = document.getElementById('matrixGrid');
  grid.style.gridTemplateColumns = `repeat(${gridSize}, 1fr)`;
  grid.innerHTML = Array.from({ length: totalCells }, (_, idx) => {
    const isLit = matrixState.pattern.has(idx) ? 'lit' : '';
    return `<div class="matrix-cell ${isLit}" onclick="clickMatrixCell(${idx}, this)"></div>`;
  }).join('');

  setTimeout(() => {
    document.querySelectorAll('#matrixGrid .matrix-cell').forEach(c => c.classList.remove('lit'));
    matrixState.canClick = true;
    document.getElementById('matrixStatus').textContent = 'Giliranmu! Klik kotak yang tadi menyala.';
  }, 1150);
}

function clickMatrixCell(idx, el) {
  if (!matrixState.canClick || matrixState.picked.has(idx)) return;

  if (matrixState.pattern.has(idx)) {
    matrixState.picked.add(idx);
    el.classList.add('correct');
    matrixState.score += 10 * matrixState.level;
    document.getElementById('matrixScore').textContent = matrixState.score;

    if (matrixState.picked.size === matrixState.pattern.size) {
      matrixState.canClick = false;
      matrixState.level += 1;
      document.getElementById('matrixStatus').textContent = 'Mantap! Lanjut level berikutnya...';
      setTimeout(nextMatrixRound, 700);
    }
  } else {
    el.classList.add('wrong');
    matrixState.lives -= 1;
    document.getElementById('matrixLives').textContent = matrixState.lives > 0 ? '❤️'.repeat(matrixState.lives) : '💔';

    if (matrixState.lives <= 0) {
      matrixState.canClick = false;
      document.getElementById('matrixStatus').textContent = `Game Over! Skor akhir ${activeGamePlayer}: ${matrixState.score} poin`;
      document.getElementById('btnStartMatrix').style.display = 'inline-flex';
      document.getElementById('btnStartMatrix').textContent = '↻ Main Matrix Lagi';
      if (matrixState.score > 0) {
        saveGameScore('matrix', activeGamePlayer, matrixState.score, `${matrixState.score} pts (Lv.${matrixState.level})`);
      }
    }
  }
}

// ---------------- GAME 2: ADU REFLEKS ----------------
let reflexState = { phase: 'idle', timer: null, startTime: 0, results: [] };

function handleReflexClick() {
  const box = document.getElementById('reflexBox');
  const icon = document.getElementById('reflexIcon');
  const main = document.getElementById('reflexMainText');
  const sub = document.getElementById('reflexSubText');

  if (reflexState.phase === 'idle') {
    if (reflexState.results.length >= 3) reflexState.results = [];
    reflexState.phase = 'wait';
    box.className = 'reflex-box state-wait';
    icon.textContent = '🛑';
    main.textContent = 'Tunggu Hijau... Jangan klik dulu!';
    sub.textContent = `Percobaan ${reflexState.results.length + 1} dari 3`;

    const delay = 1400 + Math.random() * 2400;
    reflexState.timer = setTimeout(() => {
      reflexState.phase = 'go';
      reflexState.startTime = performance.now();
      box.className = 'reflex-box state-go';
      icon.textContent = '🟢';
      main.textContent = 'KLIK SEKARANG!';
      sub.textContent = 'Secepat mungkin!';
    }, delay);
  } else if (reflexState.phase === 'wait') {
    clearTimeout(reflexState.timer);
    reflexState.phase = 'idle';
    box.className = 'reflex-box state-idle';
    icon.textContent = '😅';
    main.textContent = 'Kecepetan! Belum hijau!';
    sub.textContent = 'Klik lagi untuk mengulang percobaan ini.';
  } else if (reflexState.phase === 'go') {
    const ms = Math.round(performance.now() - reflexState.startTime);
    reflexState.results.push(ms);
    reflexState.phase = 'idle';

    const avg = Math.round(reflexState.results.reduce((a, b) => a + b, 0) / reflexState.results.length);
    document.getElementById('reflexRound').textContent = `${reflexState.results.length}/3`;
    document.getElementById('reflexAvg').textContent = `${avg} ms`;

    box.className = 'reflex-box state-idle';
    icon.textContent = '⚡';

    if (reflexState.results.length < 3) {
      main.textContent = `${ms} ms! Klik untuk percobaan ke-${reflexState.results.length + 1}`;
      sub.textContent = `Rata-rata sementara: ${avg} ms`;
    } else {
      main.textContent = `Selesai! Rata-rata ${activeGamePlayer}: ${avg} ms`;
      sub.textContent = 'Skor masuk leaderboard! Klik untuk main lagi.';
      saveGameScore('reflex', activeGamePlayer, avg, `${avg} ms`);
    }
  }
}

// ---------------- GAME 3: URUT ANGKA 1-16 ----------------
let schulteState = { nextNum: 1, startTime: 0, interval: null, running: false };

function initSchultePreview() {
  const grid = document.getElementById('schulteGrid');
  if (!grid || grid.children.length) return;
  grid.innerHTML = Array.from({ length: 16 }, (_, i) => `<div class="schulte-cell">${i + 1}</div>`).join('');
}

function startSchulteGame() {
  clearInterval(schulteState.interval);
  const nums = Array.from({ length: 16 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
  schulteState = { nextNum: 1, startTime: performance.now(), interval: null, running: true };

  document.getElementById('schulteTarget').textContent = '1';
  document.getElementById('btnStartSchulte').textContent = '↻ Acak Ulang';

  const grid = document.getElementById('schulteGrid');
  grid.innerHTML = nums.map(n => `<div class="schulte-cell" onclick="clickSchulteCell(${n}, this)">${n}</div>`).join('');

  schulteState.interval = setInterval(() => {
    const sec = ((performance.now() - schulteState.startTime) / 1000).toFixed(2);
    document.getElementById('schulteTimer').textContent = `${sec} dtk`;
  }, 50);
}

function clickSchulteCell(num, el) {
  if (!schulteState.running || num !== schulteState.nextNum) return;
  el.classList.add('done');
  schulteState.nextNum += 1;

  if (schulteState.nextNum <= 16) {
    document.getElementById('schulteTarget').textContent = schulteState.nextNum;
  } else {
    schulteState.running = false;
    clearInterval(schulteState.interval);
    const finalSec = Number(((performance.now() - schulteState.startTime) / 1000).toFixed(2));
    document.getElementById('schulteTarget').textContent = 'SELESAI!';
    document.getElementById('schulteTimer').textContent = `${finalSec} dtk`;
    saveGameScore('schulte', activeGamePlayer, finalSec, `${finalSec} detik`);
    showToast(`Keren! ${activeGamePlayer} selesai dalam ${finalSec} detik!`, true);
  }
}

// ---------------- GAME 4: TRUTH OR DARE BERDUA ----------------
const DEFAULT_TOD_CARDS = [
  { type: 'truth', cat: 'chill', text: 'Apa kesan pertama kamu waktu pertama kali ketemu aku, dan bagian mana yang ternyata beda banget dari ekspektasi?' },
  { type: 'truth', cat: 'chill', text: 'Kebiasaan kecilku apa yang diam-diam bikin kamu senyum sendiri kalau lagi inget?' },
  { type: 'truth', cat: 'chill', text: 'Kalau kita punya libur 3 hari tanpa mikirin kerjaan sama sekali, kamu pengen kita ngapain dan ke mana?' },
  { type: 'truth', cat: 'chill', text: 'Momen nge-date atau nongkrong kita yang mana yang paling pengen kamu ulang lagi persis kayak hari itu?' },
  { type: 'truth', cat: 'chill', text: 'Lagu apa yang kalau keputar otomatis langsung ngingetin kamu sama aku?' },
  { type: 'dare', cat: 'chill', text: 'Buka galeri HP kamu, tunjukin foto paling aib atau paling random dari kita berdua yang belum pernah di-post!' },
  { type: 'dare', cat: 'chill', text: 'Tiruin gaya bicara, ekspresi muka, atau kebiasaan khas pasanganmu pas lagi ngantuk atau lagi serius!' },
  { type: 'dare', cat: 'chill', text: 'Buka fitur Photobox di web ini sekarang dan foto 1 strip dengan pose paling konyol tanpa jaim!' },
  { type: 'dare', cat: 'chill', text: 'Sebutin 5 hal yang paling kamu suka dari pasanganmu dalam waktu kurang dari 10 detik!' },
  { type: 'truth', cat: 'deep', text: 'Di fase umur 20–30an yang lagi sibuk-sibuknya ngejar karier & stabilitas ini, dukungan kayak apa dari aku yang paling kamu butuhin?' },
  { type: 'truth', cat: 'deep', text: 'Apa ketakutan terbesar kamu soal masa depan yang jarang kamu ceritain ke orang lain?' },
  { type: 'truth', cat: 'deep', text: 'Kalau suatu hari kita lagi sama-sama capek, stres kerja, dan gampang sensitif, cara komunikasi kayak gimana yang paling aman buat kita?' },
  { type: 'truth', cat: 'deep', text: 'Apa definisi "hidup yang cukup dan bahagia" versi kamu 5 tahun ke depan bersama aku?' },
  { type: 'dare', cat: 'deep', text: 'Pegang tangan pasanganmu, tatap matanya 15 detik tanpa ketawa, lalu ucapin terima kasih buat satu hal spesifik yang dia lakuin belakangan ini.' },
  { type: 'dare', cat: 'deep', text: 'Kasih pelukan hangat minimal 20 detik tanpa ngomong apa-apa buat recharge energi pasanganmu.' },
  { type: 'truth', cat: 'spicy', text: 'Bagian fisik atau gestur tubuhku yang mana yang paling bikin kamu susah fokus kalau kita lagi deketan?' },
  { type: 'truth', cat: 'spicy', text: 'Momen paling romantis atau paling bikin jantung kamu deg-degan selama kita pacaran itu pas lagi ngapain?' },
  { type: 'truth', cat: 'spicy', text: 'Hal manis apa yang sebenarnya sering kamu pengenin aku lakuin tanpa perlu kamu kodein dulu?' },
  { type: 'dare', cat: 'spicy', text: 'Bisikin satu kalimat gombal atau pujian paling jujur ke telinga pasanganmu dengan suara pelan!' },
  { type: 'dare', cat: 'spicy', text: 'Cium kening atau pipi pasanganmu sekarang, lalu bilang kenapa kamu bersyukur punya dia!' }
];

let todCurrentPlayer = 'Lagsya';
let todCategory = 'all';
let todUsedTexts = new Set();

function getAllTodCards() {
  let custom = [];
  try { custom = JSON.parse(localStorage.getItem('galeri_custom_tod') || '[]'); } catch (e) {}
  return [...DEFAULT_TOD_CARDS, ...custom];
}

function nextTodTurn() {
  const next = activeGamePlayer === 'Lagsya' ? 'Alisya' : 'Lagsya';
  setActiveGamePlayer(next);
  const card = document.getElementById('todCard');
  card.classList.remove('is-truth', 'is-dare');
  document.getElementById('todBadge').textContent = `GILIRAN ${next.toUpperCase()}`;
  document.getElementById('todText').innerHTML = `Sekarang giliran <b>${next}</b>! Pilih <b>Truth</b> atau <b>Dare</b>.`;
}

function setTodCategory(cat, el) {
  todCategory = cat;
  document.querySelectorAll('.tod-cat').forEach(b => b.classList.remove('active'));
  if (el) el.classList.add('active');
}

function drawTodCard(mode) {
  const chosenType = mode === 'random' ? (Math.random() < 0.5 ? 'truth' : 'dare') : mode;
  const allCards = getAllTodCards();
  let pool = allCards.filter(c => c.type === chosenType && (todCategory === 'all' || c.cat === todCategory));
  let unplayed = pool.filter(c => !todUsedTexts.has(c.text));
  if (!unplayed.length) {
    pool.forEach(c => todUsedTexts.delete(c.text));
    unplayed = pool;
  }

  const picked = unplayed[Math.floor(Math.random() * unplayed.length)];
  todUsedTexts.add(picked.text);
  saveGameScore('tod', activeGamePlayer, 1, '1 ronde');

  const cardEl = document.getElementById('todCard');
  cardEl.classList.remove('is-truth', 'is-dare');
  cardEl.style.transform = 'scale(0.96)';

  setTimeout(() => {
    cardEl.classList.add(chosenType === 'truth' ? 'is-truth' : 'is-dare');
    cardEl.style.transform = 'scale(1)';
    const catLabels = { chill: '☕ Santai', deep: '🌙 Deep Talk', spicy: '🔥 Romantis' };
    document.getElementById('todBadge').textContent = `${chosenType.toUpperCase()} • ${activeGamePlayer.toUpperCase()}`;
    document.getElementById('todText').textContent = picked.text;
    document.getElementById('todSub').textContent = `Kategori: ${catLabels[picked.cat] || 'Custom'} • Jawab/lakukan dengan jujur ya!`;
  }, 120);
}

function addCustomTod() {
  const input = document.getElementById('customTodInput');
  const text = input.value.trim();
  if (!text) return alert('Tulis dulu pertanyaan atau tantangannya.');
  const type = document.getElementById('customTodType').value;
  const cat = document.getElementById('customTodCat').value;

  let custom = [];
  try { custom = JSON.parse(localStorage.getItem('galeri_custom_tod') || '[]'); } catch (e) {}
  custom.push({ type, cat, text });
  localStorage.setItem('galeri_custom_tod', JSON.stringify(custom));
  input.value = '';
  showToast('Kartu Truth/Dare baru berhasil ditambahkan!', true);
}

// =======================================================
// GALERI, PIN LOCK & DRIVE SYNC
// =======================================================
function handleImgError(imgEl, photoId) {
  if (imgEl.dataset.retried === '1') return;
  imgEl.dataset.retried = '1';
  if (base64Cache[photoId]) { imgEl.src = base64Cache[photoId]; return; }
  fallbackQueue.push({ imgEl, photoId });
  processFallbackQueue();
}

async function processFallbackQueue() {
  if (isProcessingFallback || !fallbackQueue.length) return;
  isProcessingFallback = true;
  const item = fallbackQueue.shift();

  try {
    const dataUrl = await callBackend('getPhotoFallbackBase64', { pin: activePin, fileId: item.photoId });
    if (dataUrl) {
      base64Cache[item.photoId] = dataUrl;
      item.imgEl.src = dataUrl;
    }
  } catch (e) {}
  isProcessingFallback = false;
  processFallbackQueue();
}

function renderDots() {
  const dots = document.querySelectorAll('#pinDots .dot');
  dots.forEach((d, idx) => d.classList.toggle('filled', idx < enteredPin.length));
}

function pressDigit(num) {
  if (enteredPin.length >= 6) return;
  document.getElementById('pinError').textContent = '';
  enteredPin += num;
  renderDots();
  if (enteredPin.length === 6) submitPin();
}

function backspacePin() {
  enteredPin = enteredPin.slice(0, -1);
  renderDots();
}

async function submitPin() {
  if (enteredPin.length < 4) {
    document.getElementById('pinError').textContent = 'Masukkan 6 digit PIN.';
    return;
  }
  const pinToTry = enteredPin;
  document.getElementById('pinError').style.color = '#9c745c';
  document.getElementById('pinError').textContent = 'Membuka galeri...';

  try {
    const data = await callBackend('unlockGallery', { pin: pinToTry });
    activePin = pinToTry;
    sessionStorage.setItem('galeri_pin', activePin);
    galleryData = data;
    document.getElementById('lockScreen').style.display = 'none';
    document.getElementById('appContent').style.display = 'block';
    renderGallery(true);
  } catch (err) {
    sessionStorage.removeItem('galeri_pin');
    document.getElementById('lockScreen').style.display = 'flex';
    document.getElementById('appContent').style.display = 'none';
    document.getElementById('pinError').style.color = '#d6526e';
    document.getElementById('pinError').textContent = err.message || 'PIN salah!';
    enteredPin = '';
    renderDots();
  }
}

async function syncDriveNow() {
  showToast('Menyinkronkan foto baru dari folder Drive...');
  try {
    galleryData = await callBackend('manualSyncDrive', { pin: activePin });
    renderGallery(true);
    showToast('Sinkronisasi selesai!', true);
  } catch (err) {
    showToast('Gagal sync: ' + err.message, true);
  }
}

function lockNow() {
  activePin = '';
  enteredPin = '';
  sessionStorage.removeItem('galeri_pin');
  renderDots();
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
  if (saved) {
    enteredPin = saved;
    renderDots();
    submitPin();
  }
});

async function handleChangePin() {
  const oldP = document.getElementById('oldPinInput').value.trim();
  const newP = document.getElementById('newPinInput').value.trim();
  if (!oldP || !newP) return alert('Isi PIN lama dan PIN baru.');

  showToast('Menyimpan PIN baru...');
  try {
    await callBackend('changeGalleryPin', { currentPin: oldP, newPin: newP });
    activePin = newP;
    sessionStorage.setItem('galeri_pin', newP);
    document.getElementById('oldPinInput').value = '';
    document.getElementById('newPinInput').value = '';
    closeModal('pinModal');
    showToast('PIN berhasil diperbarui!', true);
  } catch (err) {
    showToast('');
    alert(err.message);
  }
}

function showToast(msg, autoHide = false) {
  const el = document.getElementById('statusToast');
  if (!msg) { el.style.display = 'none'; return; }
  el.textContent = msg;
  el.style.display = 'block';
  if (autoHide) setTimeout(() => { el.style.display = 'none'; }, 3200);
}

function setAlbum(album, el) {
  activeAlbum = album;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderGallery(true);
}

function loadMorePhotos() {
  visibleLimit += 12;
  renderGallery(false);
}

function renderGallery(resetLimit = false) {
  if (resetLimit) visibleLimit = 12;

  document.getElementById('titleDisplay').textContent = galleryData.galleryTitle;
  document.getElementById('subtitleDisplay').textContent = galleryData.subtitle;

  filteredPhotos = galleryData.photos.filter(p => activeAlbum === 'Semua' || p.album === activeAlbum);
  document.getElementById('photoCount').textContent = `${filteredPhotos.length} momen`;

  const grid = document.getElementById('galleryGrid');
  const loadMoreWrap = document.getElementById('loadMoreWrap');

  if (!filteredPhotos.length) {
    grid.innerHTML = '<p style="color:#988073; text-align:center;">Belum ada foto di album ini.</p>';
    loadMoreWrap.style.display = 'none';
    return;
  }

  const slice = filteredPhotos.slice(0, visibleLimit);
  loadMoreWrap.style.display = filteredPhotos.length > visibleLimit ? 'block' : 'none';

  grid.innerHTML = slice.map((p, idx) => {
    const imgSrc = base64Cache[p.id] || p.url;
    return `
      <div class="polaroid-card ${p.pinned ? 'is-pinned' : ''}">
        <div class="card-actions">
          <button class="mini-btn" onclick="togglePin('${p.id}')">${p.pinned ? '📌 Lepas' : '📌 Pin'}</button>
          <button class="mini-btn del" onclick="deletePhoto('${p.id}')">Hapus</button>
        </div>
        <div class="photo-frame">
          <img src="${imgSrc}" referrerpolicy="no-referrer" loading="lazy" onerror="handleImgError(this, '${p.id}')" onclick="openLightbox(${idx})">
        </div>
        <div class="polaroid-footer">
          <div class="handwritten-date">${p.caption}</div>
          <div class="card-tags">
            ${p.pinned ? '<span class="pin-pill">♥ Favorit</span>' : ''}
            <span class="album-pill" title="Klik untuk ganti album" onclick="cycleAlbum('${p.id}', '${p.album || 'Random'}')">${p.album || 'Random'}</span>
            <span>• ${p.uploadedBy || 'Lagsya'}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function cycleAlbum(photoId, currentAlbum) {
  const order = ['Nongkrong & Makan', 'Jalan-jalan', 'Photobox', 'Random'];
  const next = order[(order.indexOf(currentAlbum) + 1) % order.length];
  showToast(`Memindahkan ke album "${next}"...`);
  try {
    galleryData = await callBackend('changePhotoAlbum', { pin: activePin, photoId, newAlbum: next });
    renderGallery(false);
    showToast(`Dipindahkan ke ${next}`, true);
  } catch (err) {
    showToast('Gagal memindahkan: ' + err.message, true);
  }
}

async function togglePin(photoId) {
  showToast('Memperbarui posisi foto...');
  try {
    galleryData = await callBackend('togglePinPhoto', { pin: activePin, photoId });
    renderGallery(false);
    showToast('');
  } catch (err) {
    showToast('Gagal pin: ' + err.message, true);
  }
}

function compressImage(file, maxWidth = 3840, quality = 0.88) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width, h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleBatchUpload() {
  const files = document.getElementById('photoInput').files;
  if (!files.length) return alert('Pilih minimal 1 foto dulu.');

  const meta = {
    album: document.getElementById('albumInput').value,
    uploadedBy: document.getElementById('uploaderInput').value
  };

  closeModal('uploadModal');
  try {
    for (let i = 0; i < files.length; i++) {
      showToast(`Mengunggah foto 4K ${i + 1} dari ${files.length}...`);
      const b64 = await compressImage(files[i]);
      const name = `Galeri_4K_${Date.now()}_${i + 1}.jpg`;
      galleryData = await callBackend('uploadPhotoToDrive', {
        pin: activePin,
        base64Data: b64,
        fileName: name,
        mimeType: 'image/jpeg',
        meta
      });
      renderGallery(false);
    }
    document.getElementById('photoInput').value = '';
    showToast('Semua foto 4K berhasil ditambahkan!', true);
  } catch (err) {
    showToast('Gagal upload: ' + err.message, true);
  }
}

async function deletePhoto(id) {
  if (!confirm('Hapus foto ini dari galeri dan Google Drive?')) return;
  showToast('Menghapus foto...');
  try {
    galleryData = await callBackend('deletePhotoFromDrive', { pin: activePin, photoId: id });
    renderGallery(false);
    showToast('Foto dihapus.', true);
  } catch (err) {
    showToast('Gagal menghapus: ' + err.message, true);
  }
}

function openEditModal() {
  document.getElementById('editTitle').value = galleryData.galleryTitle;
  document.getElementById('editSubtitle').value = galleryData.subtitle;
  openModal('editModal');
}

async function saveHeader() {
  const t = document.getElementById('editTitle').value.trim() || 'Galeri Berdua';
  const s = document.getElementById('editSubtitle').value.trim();
  closeModal('editModal');
  showToast('Menyimpan...');
  try {
    galleryData = await callBackend('updateHeader', { pin: activePin, title: t, subtitle: s });
    renderGallery(false);
    showToast('');
  } catch (err) {
    showToast('Gagal menyimpan: ' + err.message, true);
  }
}

function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }

function openLightbox(idx) {
  if (!filteredPhotos.length) return;
  currentIdx = idx;
  updateLightbox();
  openModal('lightbox');
}

function updateLightbox() {
  const p = filteredPhotos[currentIdx];
  const lbImg = document.getElementById('lbImg');
  lbImg.dataset.retried = '';
  lbImg.onerror = () => handleImgError(lbImg, p.id);
  lbImg.src = base64Cache[p.id] || p.fullUrl || p.url;
  document.getElementById('lbCaption').textContent = p.caption;
  document.getElementById('lbMeta').textContent = `${p.album} • Diunggah oleh ${p.uploadedBy}`;
}

function nextSlide() {
  currentIdx = (currentIdx + 1) % filteredPhotos.length;
  updateLightbox();
}

function prevSlide() {
  currentIdx = (currentIdx - 1 + filteredPhotos.length) % filteredPhotos.length;
  updateLightbox();
}

function startSlideshow() {
  if (!filteredPhotos.length) return alert('Belum ada foto untuk slideshow.');
  openLightbox(0);
  slideTimer = setInterval(nextSlide, 3500);
}

function stopSlideshow() {
  clearInterval(slideTimer);
  slideTimer = null;
  closeModal('lightbox');
}
