// Camera barcode scanner for VINs (door-jamb / windshield stickers) and part boxes.
// Uses the phone's built-in barcode reader when there is one, otherwise ZXing.
import { html, useState, useEffect, useRef } from 'htm/preact';
import { Modal } from './ui.js';

const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
let zxingPromise = null;
function loadZxing() {
  zxingPromise ||= new Promise((res, rej) => {
    if (window.ZXing) return res(window.ZXing);
    const s = document.createElement('script');
    s.src = ZXING_URL;
    s.onload = () => res(window.ZXing);
    s.onerror = () => { zxingPromise = null; rej(new Error('Could not load the barcode reader. Check the internet connection.')); };
    document.head.appendChild(s);
  });
  return zxingPromise;
}

// ---- VIN helpers ----
const VIN_VALUES = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

// Turn whatever the barcode held into a VIN, or '' if it isn't one.
// (Code 39 VIN labels often add a leading "I" for "imported".)
export function cleanVin(text) {
  let v = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.length === 18 && /^[IA]/.test(v)) v = v.slice(1);
  if (v.length !== 17 || /[IOQ]/.test(v)) {
    const m = String(text || '').toUpperCase().match(/[A-HJ-NPR-Z0-9]{17}/);
    return m ? m[0] : '';
  }
  return v;
}
// North American VINs carry a check digit in position 9.
export function vinCheckOk(vin) {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return false;
  const sum = [...vin].reduce((t, ch, i) => t + (/\d/.test(ch) ? +ch : VIN_VALUES[ch]) * VIN_WEIGHTS[i], 0);
  const check = sum % 11 === 10 ? 'X' : String(sum % 11);
  return vin[8] === check;
}

// ---- decoding ----
async function makeDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const want = ['code_39', 'code_128', 'data_matrix', 'qr_code', 'upc_a', 'ean_13', 'pdf417'].filter(f => supported.includes(f));
      if (want.includes('code_39')) {
        const d = new window.BarcodeDetector({ formats: want });
        return async canvas => (await d.detect(canvas)).map(b => b.rawValue);
      }
    } catch {}
  }
  const Z = await loadZxing();
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.PDF_417]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  return async canvas => {
    try {
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      return [reader.decode(bmp).getText()];
    } catch { return []; }
    finally { reader.reset(); }
  };
}

function drawTo(canvas, src, w, h, rotate) {
  const scale = Math.min(1, 1280 / Math.max(w, h));
  const W = Math.round(w * scale), H = Math.round(h * scale);
  canvas.width = rotate ? H : W; canvas.height = rotate ? W : H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.save();
  if (rotate) { ctx.translate(H, 0); ctx.rotate(Math.PI / 2); }
  ctx.drawImage(src, 0, 0, W, H);
  ctx.restore();
}

// Try a still photo both ways round (stickers are often shot sideways).
async function decodeImage(decode, img) {
  const c = document.createElement('canvas');
  for (const rot of [false, true]) {
    drawTo(c, img, img.naturalWidth || img.width, img.naturalHeight || img.height, rot);
    const hits = await decode(c);
    if (hits.length) return hits;
  }
  return [];
}

// kind 'vin': only accepts a valid VIN. kind 'part': accepts any barcode.
export function ScanModal({ kind = 'vin', title, hint, onResult, onClose }) {
  const videoRef = useRef();
  const [state, setState] = useState('starting'); // starting | live | nocam | error
  const [msg, setMsg] = useState('');
  const [typed, setTyped] = useState('');
  const done = useRef(false);

  const accept = raw => {
    if (done.current) return true;
    const val = kind === 'vin' ? cleanVin(raw) : String(raw || '').trim();
    if (!val) return false;
    done.current = true;
    if (navigator.vibrate) navigator.vibrate(60);
    onResult(val);
    return true;
  };

  useEffect(() => {
    let stream, timer, live = true, decode;
    (async () => {
      try {
        decode = await makeDecoder();
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NoCamera' });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (!live) return stream.getTracks().forEach(t => t.stop());
        const v = videoRef.current;
        v.srcObject = stream;
        await v.play();
        setState('live');
        const c = document.createElement('canvas');
        let n = 0;
        const tick = async () => {
          if (!live || done.current) return;
          if (v.videoWidth) {
            drawTo(c, v, v.videoWidth, v.videoHeight, (n++ % 3) === 2); // every 3rd frame, try it sideways
            const hits = await decode(c);
            if (hits.some(accept)) return;
            if (kind === 'vin' && hits.length) setMsg('That barcode is not a VIN. Aim at the VIN barcode.');
          }
          timer = setTimeout(tick, 180);
        };
        tick();
      } catch (e) {
        if (!live) return;
        setState(e.name === 'NotAllowedError' || e.name === 'NoCamera' || e.name === 'NotFoundError' ? 'nocam' : 'error');
        setMsg(e.name === 'NotAllowedError' ? 'Camera access was blocked. Use "Take a photo" below, or allow the camera in Settings → Safari → Camera.' : e.name === 'NoCamera' || e.name === 'NotFoundError' ? 'No live camera here. Use "Take a photo" below.' : e.message);
      }
    })();
    return () => { live = false; clearTimeout(timer); stream && stream.getTracks().forEach(t => t.stop()); };
  }, []);

  const fromPhoto = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setMsg('Reading photo…');
    try {
      const decode = await makeDecoder();
      const img = new Image();
      img.src = URL.createObjectURL(f);
      await img.decode();
      const hits = await decodeImage(decode, img);
      URL.revokeObjectURL(img.src);
      if (!hits.some(accept)) setMsg(hits.length && kind === 'vin' ? 'Found a barcode, but it is not a VIN.' : 'No barcode found in that photo. Get closer and fill the frame with the barcode.');
    } catch (err) { setMsg(err.message); }
  };

  const typedOk = kind === 'vin' ? cleanVin(typed) : typed.trim();
  return html`<${Modal} title=${title || (kind === 'vin' ? 'Scan VIN' : 'Scan barcode')} onClose=${onClose}>
    <div class="scanner">
      ${state !== 'nocam' && state !== 'error' && html`<div class="scan-view">
        <video ref=${videoRef} playsInline muted autoplay></video>
        <div class="scan-frame"></div>
        ${state === 'starting' && html`<div class="scan-wait">Starting camera…</div>`}
      </div>`}
      <p class="small muted" style="margin:8px 0 0">${hint || (kind === 'vin' ? 'Point at the VIN barcode on the driver door jamb or the windshield sticker. It reads on its own.' : 'Point at the barcode on the box or label.')}</p>
      ${msg && html`<p class="small" style="color:var(--warn);margin:6px 0 0">${msg}</p>`}
      <div class="row" style="margin-top:10px">
        <label class="btn btn-sm">Take a photo instead<input type="file" accept="image/*" capture="environment" hidden onChange=${fromPhoto} /></label>
      </div>
      <div class="row" style="margin-top:10px;flex-wrap:nowrap">
        <input value=${typed} placeholder=${kind === 'vin' ? 'Or type the VIN' : 'Or type the number'} style=${kind === 'vin' ? 'text-transform:uppercase' : ''} onInput=${e => setTyped(e.target.value)} />
        <button class="btn btn-primary" disabled=${!typedOk} onClick=${() => accept(typed)}>Use</button>
      </div>
    </div>
  <//>`;
}
