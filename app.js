const video = document.getElementById('trafficVideo');
const canvas = document.getElementById('overlayCanvas');
const ctx = canvas.getContext('2d');
const sampleCanvas = document.getElementById('sampleCanvas');
const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

const modelStatus = document.getElementById('modelStatus');
const statusDot = document.getElementById('statusDot');
const totalCountEl = document.getElementById('totalCount');
const currentCountEl = document.getElementById('currentCount');
const topColorEl = document.getElementById('topColor');
const colorGrid = document.getElementById('colorGrid');
const eventLog = document.getElementById('eventLog');

let model = null;
let isRunning = false;
let totalPassed = 0;

// قائمة الألوان المدعومة
const colorDefs = {
  White:  { ar: 'أبيض',  hex: '#f8fafc', count: 0 },
  Black:  { ar: 'أسود',  hex: '#1e293b', count: 0 },
  Gray:   { ar: 'رمادي', hex: '#94a3b8', count: 0 },
  Red:    { ar: 'أحمر',  hex: '#ef4444', count: 0 },
  Blue:   { ar: 'أزرق',  hex: '#3b82f6', count: 0 },
  Yellow: { ar: 'أصفر',  hex: '#eab308', count: 0 },
  Green:  { ar: 'أخضر',  hex: '#22c55e', count: 0 },
  Other:  { ar: 'أخرى',  hex: '#a855f7', count: 0 }
};

// تتبع السيارات لمنع العد المكرر لنفس السيارة
let trackedCars = [];
let nextId = 1;

function renderColorGrid() {
  colorGrid.innerHTML = '';
  let maxColor = '—';
  let maxVal = 0;

  for (const [key, info] of Object.entries(colorDefs)) {
    if (info.count > maxVal) {
      maxVal = info.count;
      maxColor = info.ar;
    }
    const chip = document.createElement('div');
    chip.className = 'color-chip';
    chip.innerHTML = `
      <div class="color-info">
        <span class="swatch" style="background:${info.hex}"></span>
        <span>${info.ar}</span>
      </div>
      <strong>${info.count}</strong>
    `;
    colorGrid.appendChild(chip);
  }
  topColorEl.textContent = maxVal > 0 ? `${maxColor} (${maxVal})` : '—';
}

function addLog(text) {
  const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
  const div = document.createElement('div');
  div.className = 'log-line';
  div.textContent = `[${time}] ${text}`;
  eventLog.prepend(div);
  if (eventLog.children.length > 25) eventLog.lastChild.remove();
}

// تحويل RGB إلى أقرب اسم لون
function classifyColor(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const diff = max - min;
  const brightness = (r + g + b) / 3;

  if (brightness > 195 && diff < 35) return 'White';
  if (brightness < 65 && diff < 35) return 'Black';
  if (diff < 28) return 'Gray';

  if (r > g && r > b) {
    if (g > 130 && b < 110) return 'Yellow';
    return 'Red';
  }
  if (b > r && b > g) return 'Blue';
  if (g > r && g > b) return 'Green';
  return 'Other';
}

// استخراج اللون الغالب من وسط مربع السيارة
function detectVehicleColor(bbox) {
  const [x, y, w, h] = bbox;
  const sx = Math.max(0, x + w * 0.25);
  const sy = Math.max(0, y + h * 0.30);
  const sw = Math.max(4, w * 0.50);
  const sh = Math.max(4, h * 0.40);

  sampleCanvas.width = 20;
  sampleCanvas.height = 20;
  sampleCtx.drawImage(video, sx, sy, sw, sh, 0, 0, 20, 20);

  const data = sampleCtx.getImageData(0, 0, 20, 20).data;
  let r = 0, g = 0, b = 0, count = 0;

  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    count++;
  }
  return classifyColor(r / count, g / count, b / count);
}

// تحميل نموذج الذكاء الاصطناعي
async function loadModel() {
  try {
    model = await cocoSsd.load();
    modelStatus.textContent = 'AI Ready';
    statusDot.classList.remove('live');
    statusDot.classList.add('ready');
    addLog('COCO-SSD model loaded successfully.');
  } catch (e) {
    modelStatus.textContent = 'AI Error';
    addLog('Failed to load AI model.');
  }
}

// تشغيل الكاميرا
document.getElementById('btnCamera').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' }
    });
    video.srcObject = stream;
    video.play();
    startDetection();
  } catch {
    alert('تعذر تشغيل الكاميرا. تأكد من الصلاحية.');
  }
});

// رفع فيديو من الهاتف
document.getElementById('videoUpload').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  video.srcObject = null;
  video.src = URL.createObjectURL(file);
  video.play();
  startDetection();
});

// تصفير العدادات
document.getElementById('btnReset').addEventListener('click', () => {
  totalPassed = 0;
  trackedCars = [];
  totalCountEl.textContent = '0';
  for (const key in colorDefs) colorDefs[key].count = 0;
  renderColorGrid();
  addLog('Counters reset.');
});

function startDetection() {
  if (isRunning) return;
  isRunning = true;
  detectLoop();
}

async function detectLoop() {
  if (model && video.readyState >= 2) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const lineY = canvas.height * 0.55; // خط العد الأزرق

    const predictions = await model.detect(video);
    const vehicles = predictions.filter(p =>
      ['car', 'truck', 'bus'].includes(p.class) && p.score > 0.45
    );

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // رسم خط العد
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, lineY);
    ctx.lineTo(canvas.width, lineY);
    ctx.stroke();

    const now = Date.now();
    currentCountEl.textContent = vehicles.length;

    vehicles.forEach(v => {
      const [x, y, w, h] = v.bbox;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const colorKey = detectVehicleColor(v.bbox);
      const colorInfo = colorDefs[colorKey];

      // مطابقة مع أقرب سيارة متتبعة سابقاً
      let match = trackedCars.find(t =>
        Math.hypot(t.cx - cx, t.cy - cy) < Math.max(w, h) * 0.6
      );

      if (match) {
        const prevY = match.cy;
        match.cx = cx;
        match.cy = cy;
        match.lastSeen = now;

        // إذا عبرت خط العد ولم تحسب بعد
        if (!match.counted && ((prevY < lineY && cy >= lineY) || (prevY > lineY && cy <= lineY))) {
          match.counted = true;
          totalPassed++;
          colorDefs[colorKey].count++;
          totalCountEl.textContent = totalPassed;
          renderColorGrid();
          addLog(`#${match.id} ${v.class.toUpperCase()} - ${colorInfo.ar}`);
        }
      } else {
        match = { id: nextId++, cx, cy, counted: false, lastSeen: now };
        trackedCars.push(match);
      }

      // رسم المربع واسم اللون
      ctx.strokeStyle = colorInfo.hex;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      ctx.fillStyle = 'rgba(15, 23, 32, 0.85)';
      ctx.fillRect(x, Math.max(0, y - 22), 110, 20);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(`#${match.id} ${colorInfo.ar}`, x + 5, Math.max(14, y - 8));
    });

    // حذف السيارات التي خرجت من الشاشة
    trackedCars = trackedCars.filter(t => now - t.lastSeen < 1500);
  }

  requestAnimationFrame(detectLoop);
}

renderColorGrid();
loadModel();