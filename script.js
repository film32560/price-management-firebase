/* =========================================================
   ระบบจัดการราคาสินค้า (Product Price Management System) - Firebase
   ส่วนประกอบ: 1) Utility  2) ข้อมูล  3) คำนวณ  4) UI กลาง
   5) หน้าต่าง ๆ  6) CSV/สำรองข้อมูล  7) Events  8) ล็อกอิน
   ========================================================= */
import * as cloud from './firebase-db.js';

/* ---------- 1) Utility ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const baht = n => '฿' + money(n);
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const thDate = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isValidDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00')) && isoDate(new Date(s + 'T00:00:00')) === s;
const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);
const norm = s => String(s).trim().replace(/\s+/g, ' ').toLowerCase();
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const MAX_PRICE = 999999999;
const DEFAULT_UNITS = ['ชิ้น', 'ขวด', 'กล่อง', 'แพ็ค', 'ถุง', 'กระป๋อง', 'กิโลกรัม', 'ลิตร', 'ฟอง', 'แผง'];
const cleanSizes = value => {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]/) : [];
  return [...new Set(list.map(v => String(v).trim()).filter(Boolean))].slice(0, 30);
};

/* ---------- 2) ข้อมูล (db คือสำเนาล่าสุดจาก Firestore) ---------- */
const emptyData = () => ({ version: 1, categories: [], units: [], products: [], prices: [], settings: { systemName: 'ระบบจัดการราคาสินค้า', userName: '', userRole: '' } });
let db = emptyData();

function sampleData() {
  const categories = ['เครื่องดื่ม', 'อาหารแห้ง', 'ของใช้ในบ้าน', 'เครื่องใช้ไฟฟ้า', 'เครื่องเขียน'];
  const items = [
    ['P001', 'น้ำดื่ม 1.5 ลิตร', 'เครื่องดื่ม', 'ตัวอย่าง A', 'แพ็ค', 55, ['แพ็ค 6 ขวด', 'แพ็ค 12 ขวด']],
    ['P002', 'ข้าวหอมมะลิ', 'อาหารแห้ง', 'ตัวอย่าง B', 'ถุง', 210, ['5 กก.', '10 กก.']],
    ['P003', 'น้ำมันพืช 1 ลิตร', 'อาหารแห้ง', 'ตัวอย่าง C', 'ขวด', 52, []],
    ['P004', 'ผงซักฟอก', 'ของใช้ในบ้าน', 'ตัวอย่าง D', 'ถุง', 165, ['2.7 กก.', '4.5 กก.']],
    ['P005', 'พัดลมตั้งพื้น 16 นิ้ว', 'เครื่องใช้ไฟฟ้า', 'ตัวอย่าง E', 'ชิ้น', 890, []],
    ['P006', 'สมุดปกอ่อน แพ็ค 12', 'เครื่องเขียน', 'ตัวอย่าง F', 'แพ็ค', 95, []]
  ];
  const trend = [0.95, 0.97, 1, 0.99, 1.03, 1.06];
  const products = [], prices = [];
  const now = Date.now();
  items.forEach(([code, name, category, brand, unit, base, sizes], i) => {
    const id = 'sample-' + code;
    products.push({ id, code, name, category, brand, unit, sizes: cleanSizes(sizes), description: 'ข้อมูลตัวอย่างสำหรับทดสอบระบบ ราคาไม่ใช่ราคาตลาดจริง', image: '', createdAt: now - (items.length - i) * 60000 });
    trend.forEach((t, k) => {
      const d = new Date(); d.setDate(d.getDate() - (trend.length - 1 - k) * 30 - i);
      const wave = i % 2 ? 2 - t : t; // บางสินค้าราคาขึ้น บางสินค้าราคาลง
      const sizeList = sizes.length ? sizes : [''];
      sizeList.forEach((size, si) => {
        prices.push({ id: `sample-${code}-${k}-${si}`, productId: id, size, price: round2(Math.round(base * wave * (size ? (si + 1) : 1) * 4) / 4), date: isoDate(d), note: '', createdAt: now - (trend.length - k) * 1000 });
      });
    });
  });
  const units = [...DEFAULT_UNITS];
  return { version: 1, categories, units, products, prices, settings: { systemName: 'ระบบจัดการราคาสินค้า', userName: 'ผู้ดูแลระบบ', userRole: 'Administrator' } };
}

/* ตรวจและคัดเฉพาะฟิลด์ที่รู้จัก ใช้ตอนกู้คืนจากไฟล์สำรอง */
function cleanData(raw) {
  const fail = msg => { throw new Error(msg); };
  if (!raw || !Array.isArray(raw.products) || !Array.isArray(raw.prices) || !Array.isArray(raw.categories)) fail('โครงสร้างไฟล์ไม่ถูกต้อง');
  const str = v => typeof v === 'string' ? v.trim() : '';
  const ids = new Set(), codes = new Set(), priceIds = new Set();
  const products = raw.products.map(p => {
    const o = {
      id: str(p?.id), code: str(p?.code), name: str(p?.name), category: str(p?.category), brand: str(p?.brand), unit: str(p?.unit),
      sizes: cleanSizes(p?.sizes),
      description: str(p?.description), image: /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p?.image) ? p.image : '',
      createdAt: Number(p?.createdAt) || 0
    };
    if (!o.id || !o.code || !o.name || !o.category || !o.unit || ids.has(o.id) || codes.has(norm(o.code))) fail('ข้อมูลสินค้าไม่ครบหรือรหัสซ้ำ');
    ids.add(o.id); codes.add(norm(o.code));
    return o;
  });
  const prices = raw.prices.map(r => {
    const o = { id: str(r?.id), productId: str(r?.productId), size: str(r?.size), price: Number(r?.price), date: str(r?.date), note: str(r?.note), createdAt: Number(r?.createdAt) || 0 };
    if (!o.id || priceIds.has(o.id) || !ids.has(o.productId) || !(o.price > 0 && o.price <= MAX_PRICE) || !isValidDate(o.date)) fail('ข้อมูลราคาไม่ถูกต้อง');
    const product = products.find(p => p.id === o.productId);
    if (o.size && (!product.sizes?.length || !product.sizes.includes(o.size))) fail('ขนาดของรายการราคาไม่ถูกต้อง');
    priceIds.add(o.id);
    return o;
  });
  const categories = [...new Set([...raw.categories.map(str), ...products.map(p => p.category)].filter(Boolean))];
  // ข้อมูลรุ่นเดิมยังไม่มีรายการหน่วยนับ จึงเริ่มจากค่าเริ่มต้น
  const units = [...new Set([...(Array.isArray(raw.units) ? raw.units.map(str) : DEFAULT_UNITS), ...products.map(p => p.unit)].filter(Boolean))];
  const s = raw.settings || {};
  return { version: 1, categories, units, products, prices, settings: { systemName: str(s.systemName) || 'ระบบจัดการราคาสินค้า', userName: str(s.userName) || 'ผู้ดูแลระบบ', userRole: str(s.userRole) } };
}

let saving = false;

function errorText(err) {
  if (err?.code === 'permission-denied') return 'ถูกปฏิเสธ: อาจมีรหัสสินค้าซ้ำที่เพิ่งเพิ่มจากเครื่องอื่น ข้อมูลยาวเกินกำหนด หรือบัญชีไม่มีสิทธิ์';
  if (err?.code === 'not-found') return 'รายการนี้ถูกลบจากเครื่องอื่นแล้ว';
  if (err?.code === 'resource-exhausted') return 'ใช้งานเกินโควตาของ Firebase';
  return err?.message || 'เกิดข้อผิดพลาด';
}

/* แก้ในสำเนา แล้วส่งเฉพาะส่วนที่เปลี่ยนไป Firestore และรอเซิร์ฟเวอร์ยืนยัน */
async function commit(mutate) {
  if (saving) { toast('กำลังบันทึกรายการก่อนหน้า กรุณารอสักครู่', true); return false; }
  if (!navigator.onLine) { toast('ไม่มีการเชื่อมต่ออินเทอร์เน็ต ยังไม่ได้บันทึก', true); return false; }
  const before = db, draft = structuredClone(db);
  try { mutate(draft); }
  catch { toast('ข้อมูลนี้ถูกเปลี่ยนจากเครื่องอื่น กรุณาเปิดรายการใหม่', true); return false; }
  saving = true;
  document.body.classList.add('saving');
  const slow = setTimeout(() => toast('การเชื่อมต่อช้า กำลังรอเซิร์ฟเวอร์ยืนยัน อย่าเพิ่งปิดหน้านี้', true), 10000);
  try {
    await cloud.save(before, draft);
    return true;
  } catch (err) {
    console.error(err);
    toast(`บันทึกไม่สำเร็จ${err.partial ? ' (บันทึกได้บางส่วน กรุณาตรวจสอบแล้วทำซ้ำ)' : ''}: ${errorText(err)}`, true);
    return false;
  } finally {
    clearTimeout(slow);
    saving = false;
    document.body.classList.remove('saving');
  }
}

/* คืนเฉพาะฟิลด์ที่ผู้ใช้แก้จริง เพื่อไม่ทับการแก้ไขจากเครื่องอื่น */
const editedFields = (original, data) => Object.fromEntries(Object.entries(data).filter(([k, v]) => original[k] !== v));

/* ---------- 3) คำนวณ ---------- */
const getProduct = id => db.products.find(p => p.id === id);
const byDateAsc = (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt;
const pricesOf = (id, size) => db.prices
  .filter(r => r.productId === id && (size === undefined || r.size === size))
  .sort(byDateAsc);
const latestOf = (id, size) => pricesOf(id, size).at(-1);

function change(current, previous) {
  if (previous === undefined) return null;
  const diff = round2(current - previous);
  return { diff, pct: diff / previous * 100 };
}
/* เพิ่มราคาก่อนหน้าและส่วนต่างให้รายการที่เรียงเก่า→ใหม่แล้ว */
const withChanges = rows => rows.map((r, i) => ({ ...r, prev: rows[i - 1]?.price, change: change(r.price, rows[i - 1]?.price) }));

/* ---------- 4) UI กลาง ---------- */
function toast(message, isError = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' fail' : '');
  el.setAttribute('role', isError ? 'alert' : 'status');
  el.textContent = (isError ? '⚠ ' : '✓ ') + message;
  // ถ้ามี modal เปิดอยู่ ต้องวางใน modal จึงจะมองเห็น
  const host = $('dialog[open]');
  if (host) { const box = document.createElement('div'); box.className = 'toasts'; box.append(el); host.append(box); setTimeout(() => box.remove(), 4000); }
  else { $('#toasts').append(el); setTimeout(() => el.remove(), 4000); }
}

function confirmBox(text) {
  const d = $('#confirmDialog');
  $('#confirmText').textContent = text;
  d.returnValue = 'no';
  d.showModal();
  return new Promise(resolve => d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true }));
}

function openModal(title, html) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  $('#modal').showModal();
}
const closeModal = () => $('#modal').close();

/* ตาราง: columns = [หัวคอลัมน์, ฟังก์ชันคืน HTML, class] */
function table(columns, rows, emptyText = 'ไม่พบข้อมูล') {
  const head = columns.map(c => `<th class="${c[2] || ''}">${c[0]}</th>`).join('');
  const body = rows.length
    ? rows.map(r => `<tr>${columns.map(c => `<td class="${c[2] || ''}" data-label="${c[0]}"><div>${c[1](r)}</div></td>`).join('')}</tr>`).join('')
    : `<tr><td class="empty" colspan="${columns.length}">${emptyText}</td></tr>`;
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
const stat = (label, value, sub = '') => `<div class="stat"><span>${label}</span><strong>${value}</strong><small>${sub}</small></div>`;
const thumb = p => p.image ? `<img class="thumb" src="${esc(p.image)}" alt="">` : '<span class="thumb" aria-hidden="true">📦</span>';

function changeHtml(c, part) {
  if (!c) return '<span class="flat">-</span>';
  const cls = c.diff > 0 ? 'up' : c.diff < 0 ? 'down' : 'flat';
  const arrow = c.diff > 0 ? '▲' : c.diff < 0 ? '▼' : '●';
  const sign = c.diff > 0 ? '+' : c.diff < 0 ? '−' : '';
  const diff = `${sign}${money(Math.abs(c.diff))}`;
  const pct = `${sign}${money(Math.abs(c.pct))}%`;
  return `<span class="${cls}">${arrow} ${part === 'diff' ? diff : part === 'pct' ? pct : `${diff} (${pct})`}</span>`;
}

/* เติมตัวเลือกใน select โดยคงค่าที่เลือกเดิมไว้ */
function fillSelect(el, options, fallback = '') {
  const old = el.value;
  el.innerHTML = options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  el.value = options.some(o => o[0] === old) ? old : (options.some(o => o[0] === fallback) ? fallback : options[0]?.[0] ?? '');
}
const sortedProducts = () => [...db.products].sort((a, b) => a.code.localeCompare(b.code, 'th', { numeric: true }));
const productOptions = () => sortedProducts().map(p => [p.id, `${p.code} - ${p.name}`]);
const categoryOptions = () => [['', 'ทุกหมวดหมู่'], ...db.categories.map(c => [c, c])];
const defaultProductId = () => sortedProducts().find(p => latestOf(p.id))?.id;

const charts = {};
function drawChart(canvasId, type, labels, values, label) {
  const canvas = document.getElementById(canvasId);
  const box = canvas.parentElement;
  charts[canvasId]?.destroy();
  delete charts[canvasId];
  $('.chart-fallback', box)?.remove();
  const message = !window.Chart ? 'โหลด Chart.js ไม่ได้ (ต้องเชื่อมต่ออินเทอร์เน็ต) ส่วนอื่นของระบบยังใช้งานได้' : !values.length ? 'ยังไม่มีข้อมูลสำหรับแสดงกราฟ' : '';
  canvas.hidden = !!message;
  if (message) { box.insertAdjacentHTML('beforeend', `<p class="chart-fallback">${message}</p>`); return; }
  charts[canvasId] = new Chart(canvas, {
    type,
    data: { labels, datasets: [{ label, data: values, borderColor: '#2563eb', backgroundColor: type === 'line' ? 'rgba(37,99,235,.12)' : '#3b82f6', fill: type === 'line', tension: 0, pointRadius: 4, maxBarThickness: 56, borderRadius: type === 'bar' ? 6 : 0 }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${label}: ${baht(c.parsed.y)}` } } },
      scales: { y: { beginAtZero: type === 'bar', ticks: { callback: v => '฿' + v.toLocaleString('th-TH') } }, x: { ticks: { maxRotation: 45, autoSkip: true } } }
    }
  });
}
const priceLine = (canvasId, rows) => drawChart(canvasId, 'line', rows.map(r => thDate(r.date)), rows.map(r => r.price), 'ราคา');

/* ---------- 5) หน้าต่าง ๆ ---------- */
function renderProducts() {
  fillSelect($('#productCategory'), categoryOptions());
  const q = norm($('#productSearch').value), cat = $('#productCategory').value, sort = $('#productSort').value;
  const items = sortedProducts()
    .filter(p => (!cat || p.category === cat) && (!q || norm(`${p.code} ${p.name} ${p.brand}`).includes(q)))
    .map(p => {
      const rows = pricesOf(p.id), last = p.sizes.length ? null : rows.at(-1);
      return { p, last, change: change(last?.price, rows.at(-2)?.price) };
    });
  // สินค้าที่ไม่มีข้อมูลสำหรับเรียง อยู่ท้ายรายการเสมอ
  const sorters = {
    new: (a, b) => b.p.createdAt - a.p.createdAt,
    changed: (a, b) => Math.abs(b.change?.pct ?? -1) - Math.abs(a.change?.pct ?? -1),
    low: (a, b) => (a.last?.price ?? Infinity) - (b.last?.price ?? Infinity),
    high: (a, b) => (b.last?.price ?? -1) - (a.last?.price ?? -1)
  };
  if (sorters[sort]) items.sort(sorters[sort]);
  $('#productCount').textContent = `แสดง ${items.length} จาก ${db.products.length} รายการ`;
  $('#productTable').innerHTML = table([
    ['สินค้า', ({ p }) => `<div class="product">${thumb(p)}<div><a href="#history" data-action="view-history" data-id="${esc(p.id)}">${esc(p.name)}</a><small>${esc([p.code, p.brand, p.category].filter(Boolean).join(' · '))}</small></div></div>`, 'main'],
    ['ราคาล่าสุด', ({ p, last }) => p.sizes.length
      ? p.sizes.map(size => {
          const r = latestOf(p.id, size);
          return r ? `<div><strong class="price">${baht(r.price)}</strong><small>${esc(size)} · ${thDate(r.date)}</small></div>` : `<div><strong class="price">-</strong><small>${esc(size)} · ยังไม่มีราคา</small></div>`;
        }).join('')
      : last ? `<strong class="price">${baht(last.price)}</strong><small>ต่อ${esc(p.unit)} · ${thDate(last.date)}</small>` : '<span class="flat">ยังไม่มีราคา</span>', 'num'],
    ['เปลี่ยนจากครั้งก่อน', x => changeHtml(x.change), 'num'],
    ['จัดการ', ({ p }) => `<span class="actions"><button type="button" class="btn" data-action="add-price" data-id="${esc(p.id)}">บันทึกราคา</button><button type="button" class="btn" data-action="view-history" data-id="${esc(p.id)}">ดูรายละเอียด</button></span>`, 'acts']
  ], items, db.products.length ? 'ไม่พบสินค้า ลองเปลี่ยนคำค้นหาหรือหมวดหมู่' : 'ยังไม่มีสินค้า กด “เพิ่มสินค้า” เพื่อเริ่มต้น');
}

/* ----- ฟอร์มสินค้า ----- */
const field = (name, label, control, cls = '') => `<label class="${cls}" data-field="${name}">${label}${control}<span class="error"></span></label>`;
const input = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value)}" ${attrs}>`;

function showErrors(form, errors) {
  $$('[data-field]', form).forEach(el => {
    const msg = errors[el.dataset.field] || '';
    el.classList.toggle('invalid', !!msg);
    $('.error', el).textContent = msg;
  });
  const first = Object.keys(errors)[0];
  if (first) { form.elements[first]?.focus(); toast('กรุณาตรวจสอบข้อมูลที่กรอก', true); }
  return !first;
}
const formValues = form => Object.fromEntries([...new FormData(form)].filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v.trim()]));

function nextCode() {
  const max = db.products.reduce((m, p) => Math.max(m, Number(/^P(\d+)$/i.exec(p.code)?.[1] || 0)), 0);
  return 'P' + String(max + 1).padStart(3, '0');
}

/* ช่องเลือกหมวดหมู่/หน่วยนับ พร้อมปุ่มเพิ่มรายการใหม่ในฟอร์ม */
const optionHtml = (values, selected, label) => `<option value="">-- เลือก${label} --</option>` +
  values.map(v => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
function listField(type, selected) {
  const { key, label } = LISTS[type];
  return `<div>${field(type, label + ' *', `<select name="${type}">${optionHtml(db[key], selected, label)}</select>`)}
    <div class="inline-form quick-add"><input data-new="${type}" maxlength="50" placeholder="หรือพิมพ์${label}ใหม่" aria-label="${label}ใหม่"><button type="button" class="btn" data-add="${type}">＋ เพิ่ม</button></div></div>`;
}
function bindQuickAdd(form) {
  const add = async type => {
    const el = $(`[data-new="${type}"]`, form), name = el.value.trim();
    if (!await addListItem(type, name)) return;
    const { key, label } = LISTS[type];
    form.elements[type].innerHTML = optionHtml(db[key], name, label);
    el.value = '';
    render();
  };
  $$('[data-add]', form).forEach(b => b.addEventListener('click', () => add(b.dataset.add)));
  $$('[data-new]', form).forEach(el => el.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); add(el.dataset.new); }
  }));
}
/* ย่อรูปเพื่อประหยัดพื้นที่จัดเก็บ */
function resizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('รองรับเฉพาะ JPG, PNG, WEBP, GIF'));
    if (file.size > 5 * 1024 * 1024) return reject(new Error('ไฟล์รูปต้องไม่เกิน 5 MB'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านไฟล์รูปไม่ได้')); };
    img.src = url;
  });
}

function productForm(id) {
  const p = getProduct(id) || { code: nextCode(), name: '', category: '', brand: '', unit: '', sizes: [], description: '', image: '' };
  openModal(id ? 'แก้ไขสินค้า' : 'เพิ่มสินค้าใหม่', `
    <form id="productForm" novalidate>
      <div class="form-grid">
        ${field('code', 'รหัสสินค้า (Product ID) *', input('code', p.code, 'maxlength="30"'))}
        ${field('name', 'ชื่อสินค้า *', input('name', p.name, 'maxlength="120"'))}
        ${listField('category', p.category)}
        ${field('brand', 'ยี่ห้อ', input('brand', p.brand, 'maxlength="60"'))}
        ${listField('unit', p.unit)}
        ${field('sizes', 'ขนาดสินค้า (คั่นด้วยจุลภาค)', `<textarea name="sizes" rows="2" maxlength="500" placeholder="เช่น 250 มล., 500 มล., 1 ลิตร">${esc((p.sizes || []).join(', '))}</textarea>`, 'full')}
        ${field('image', 'รูปภาพสินค้า (ถ้ามี)', '<input type="file" name="image" accept="image/png,image/jpeg,image/webp,image/gif">')}
        ${field('description', 'รายละเอียดสินค้า', `<textarea name="description" rows="3" maxlength="1000">${esc(p.description)}</textarea>`, 'full')}
      </div>
      <div class="preview" id="preview"></div>
      <div class="actions end"><button type="button" class="btn" data-action="close-modal">ยกเลิก</button><button class="btn primary" id="saveProduct">บันทึกสินค้า</button></div>
    </form>`);
  const form = $('#productForm');
  bindQuickAdd(form);
  let image = p.image, busy = false;
  const preview = () => { $('#preview').innerHTML = image ? `<img src="${esc(image)}" alt="ตัวอย่างรูปสินค้า"><button type="button" class="btn small danger">ลบรูป</button>` : ''; };
  preview();
  $('#preview').addEventListener('click', e => { if (e.target.closest('button')) { image = ''; form.elements.image.value = ''; preview(); } });
  form.elements.image.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    busy = true; $('#saveProduct', form).disabled = true;
    try { image = await resizeImage(file); preview(); }
    catch (err) { e.target.value = ''; toast(err.message, true); }
    busy = false; $('#saveProduct', form).disabled = false;
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const v = formValues(form), errors = {};
    if (!v.code) errors.code = 'กรุณากรอกรหัสสินค้า';
    else if (db.products.some(x => x.id !== id && norm(x.code) === norm(v.code))) errors.code = 'รหัสสินค้านี้มีอยู่แล้ว';
    if (!v.name) errors.name = 'กรุณากรอกชื่อสินค้า';
    if (!v.category) errors.category = 'กรุณาเลือกหมวดหมู่';
    if (!v.unit) errors.unit = 'กรุณาเลือกหน่วยนับ';
    if (!showErrors(form, errors)) return;
    const sizes = cleanSizes(v.sizes);
    const data = { code: v.code, name: v.name, category: v.category, brand: v.brand, unit: v.unit, sizes, description: v.description, image };
    const ok = await commit(d => {
      if (id) {
        Object.assign(d.products.find(x => x.id === id), editedFields(p, data));
        if (sizes.length && !(p.sizes || []).length) {
          d.prices.forEach(r => { if (r.productId === id && !r.size) r.size = sizes[0]; });
        }
        d.prices = d.prices.filter(r => r.productId !== id || !sizes.length || sizes.includes(r.size));
      } else d.products.push({ id: newId(), createdAt: Date.now(), ...data });
    });
    if (ok) { closeModal(); render(); toast(id ? 'แก้ไขสินค้าสำเร็จ' : 'เพิ่มสินค้าสำเร็จ'); }
  });
}

async function deleteProduct(id) {
  const p = getProduct(id), n = pricesOf(id).length;
  if (!await confirmBox(`ลบสินค้า "${p.name}" พร้อมประวัติราคา ${n} รายการ? ไม่สามารถย้อนกลับได้`)) return;
  if (await commit(d => { d.products = d.products.filter(x => x.id !== id); d.prices = d.prices.filter(r => r.productId !== id); })) { if (currentPage() === 'history') location.hash = 'products'; render(); toast('ลบสินค้าสำเร็จ'); }
}

/* ----- ฟอร์มราคา (ใช้ทั้ง Modal บันทึกและแก้ไข) ----- */
function priceFields(r) {
  return `<div class="form-grid">
    <div class="full" data-field="productSearch">
      <label for="${r.formId}-search">เลือกสินค้า * (พิมพ์รหัสหรือชื่อเพื่อค้นหา)</label>
      <div class="combo">
        <input id="${r.formId}-search" name="productSearch" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${r.formId}-list" autocomplete="off" placeholder="🔍 ค้นหาหรือเลือกสินค้า" value="${esc(productLabel(r.productId))}">
        <ul class="combo-list" id="${r.formId}-list" role="listbox" hidden></ul>
      </div>
      <input type="hidden" name="productId" value="${esc(r.productId)}">
      <span class="error"></span>
    </div>
    ${field('size', 'ขนาดสินค้า', '<select name="size" id="priceSize"><option value="">-- เลือกขนาด --</option></select>')}
    ${field('price', 'ราคาสินค้า (บาท) *', input('price', r.price, 'type="number" min="0.01" step="0.01" inputmode="decimal"'))}
    ${field('date', 'วันที่บันทึกราคา *', input('date', r.date, `type="date" max="${today()}"`))}
    ${field('note', 'หมายเหตุเพิ่มเติม', `<textarea name="note" rows="2" maxlength="500">${esc(r.note)}</textarea>`, 'full')}
  </div>`;
}

const productLabel = id => { const p = getProduct(id); return p ? `${p.code} - ${p.name}` : ''; };

/* ช่องเลือกสินค้าแบบพิมพ์ค้นหาได้ */
function bindCombo(form, onChange = () => {}) {
  const box = form.elements.productSearch, hidden = form.elements.productId, list = $('.combo-list', form);
  let matches = [], active = -1;
  const close = () => { list.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); };
  const setActive = i => {
    active = i;
    $$('[role=option]', list).forEach((li, n) => li.setAttribute('aria-selected', n === i));
    const li = $$('[role=option]', list)[i];
    if (li) { box.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
  };
  const open = query => {
    const words = norm(query).split(' ');
    matches = sortedProducts().filter(p => words.every(w => norm(`${p.code} - ${p.name} ${p.brand}`).includes(w)));
    list.innerHTML = matches.map((p, i) => `<li role="option" id="${list.id}-${i}" data-index="${i}">${esc(productLabel(p.id))}<small>${esc([p.brand, p.category, p.unit].filter(Boolean).join(' · '))}</small></li>`).join('') || '<li class="empty">ไม่พบสินค้า</li>';
    list.hidden = false; box.setAttribute('aria-expanded', 'true');
    setActive(matches.length && query ? 0 : -1);
  };
  const pick = i => {
    const p = matches[i];
    if (!p) return;
    hidden.value = p.id; box.value = productLabel(p.id);
    const wrap = box.closest('[data-field]');
    wrap.classList.remove('invalid'); $('.error', wrap).textContent = '';
    close(); onChange();
  };
  box.addEventListener('focus', () => { box.select(); open(''); });
  box.addEventListener('click', () => { if (list.hidden) open(''); });
  box.addEventListener('input', () => { hidden.value = ''; onChange(); open(box.value); });
  box.addEventListener('blur', close);
  box.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) open('');
      if (matches.length) setActive((active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + matches.length) % matches.length);
    } else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  });
  // ใช้ mousedown กันช่องค้นหาเสียโฟกัสก่อนเลือก ส่วน click ใช้เลือกรายการ (เลื่อนด้วยนิ้วได้)
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const li = e.target.closest('[data-index]'); if (li) pick(Number(li.dataset.index)); });
}

function validatePrice(form) {
  const v = formValues(form), errors = {}, price = Number(v.price);
  const p = getProduct(v.productId);
  if (!getProduct(v.productId)) errors.productSearch = 'กรุณาเลือกสินค้าจากรายการ';
  else if (p.sizes?.length && !p.sizes.includes(v.size)) errors.size = 'กรุณาเลือกขนาดสินค้าของรายการนี้';
  else if (!p.sizes?.length) v.size = '';
  if (!v.price || !(price > 0 && price <= MAX_PRICE)) errors.price = 'ราคาต้องมากกว่า 0 และไม่เกิน ' + money(MAX_PRICE);
  else if (!/^\d+(\.\d{1,2})?$/.test(v.price)) errors.price = 'ใช้ทศนิยมได้ไม่เกิน 2 ตำแหน่ง';
  if (!isValidDate(v.date)) errors.date = 'กรุณาเลือกวันที่ให้ถูกต้อง';
  else if (v.date > today()) errors.date = 'ไม่สามารถบันทึกวันที่ในอนาคต';
  return showErrors(form, errors) ? { productId: v.productId, size: v.size, price, date: v.date, note: v.note } : null;
}

function updatePriceSize(form, selected = '') {
  const p = getProduct(form.elements.productId.value);
  const select = form.elements.size;
  if (!select) return;
  select.innerHTML = p?.sizes?.length
    ? `<option value="">-- เลือกขนาด --</option>${p.sizes.map(size => `<option value="${esc(size)}">${esc(size)}</option>`).join('')}`
    : '<option value="">ไม่มีการแยกขนาด</option>';
  select.disabled = !p?.sizes?.length;
  select.value = p?.sizes?.includes(selected) ? selected : '';
}

function addPrice(productId = '') {
  if (!db.products.length) return toast('ยังไม่มีสินค้า กรุณาเพิ่มสินค้าก่อน', true);
  openModal('บันทึกราคา', `<form id="priceForm" novalidate>${priceFields({ formId: 'new', productId, size: '', price: '', date: today(), note: '' })}
    <p class="hint" id="lastPriceHint"></p><div class="actions end"><button type="button" class="btn" data-action="close-modal">ยกเลิก</button><button class="btn primary">💾 บันทึกราคา</button></div></form>`);
  const form = $('#priceForm');
  const updateLastHint = () => {
    const id = form.elements.productId.value, p = getProduct(id), size = form.elements.size.value;
    updatePriceSize(form, size);
    const l = p?.sizes?.length ? latestOf(id, size) : latestOf(id, '');
    $('#lastPriceHint').textContent = l ? `ราคาล่าสุด${p?.sizes?.length && size ? ` (${size})` : ''} ${baht(l.price)} เมื่อ ${thDate(l.date)}` : '';
  };
  bindCombo(form, updateLastHint);
  updateLastHint();
  form.elements.size.addEventListener('change', updateLastHint);
  form.elements[productId ? 'price' : 'productSearch'].focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = validatePrice(form);
    if (data && await commit(d => d.prices.push({ id: newId(), createdAt: Date.now(), ...data }))) {
      closeModal(); render(); toast('บันทึกราคาสำเร็จ');
    }
  });
}

const rowActions = r => `<span class="actions"><button type="button" class="btn small" data-action="edit-price" data-id="${esc(r.id)}">แก้ไข</button><button type="button" class="btn small danger" data-action="delete-price" data-id="${esc(r.id)}">ลบ</button></span>`;

function editPrice(id) {
  const r = db.prices.find(x => x.id === id);
  openModal('แก้ไขรายการราคา', `<form id="editPriceForm" novalidate>${priceFields({ ...r, formId: 'edit' })}<div class="actions end"><button type="button" class="btn" data-action="close-modal">ยกเลิก</button><button class="btn primary">บันทึกการแก้ไข</button></div></form>`);
  const form = $('#editPriceForm');
  bindCombo(form, () => updatePriceSize(form));
  updatePriceSize(form, r.size);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = validatePrice(e.target);
    if (data && await commit(d => Object.assign(d.prices.find(x => x.id === id), editedFields(r, data)))) { closeModal(); render(); toast('แก้ไขรายการราคาสำเร็จ'); }
  });
}

async function deletePrice(id) {
  if (!await confirmBox('ต้องการลบรายการราคานี้ใช่หรือไม่?')) return;
  if (await commit(d => { d.prices = d.prices.filter(r => r.id !== id); })) { render(); toast('ลบรายการราคาสำเร็จ'); }
}

/* ----- ประวัติและเปรียบเทียบราคาของสินค้า ----- */
function rangeError(from, to) { return from && to && from > to ? 'วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด' : ''; }

function renderHistory() {
  fillSelect($('#historyProduct'), productOptions(), defaultProductId());
  const id = $('#historyProduct').value, p = getProduct(id);
  $('#historyEmpty').hidden = !!p;
  $('#historyContent').hidden = !p;
  if (!p) return;
  const sizeSelect = $('#historySize');
  const oldSize = sizeSelect.value;
  sizeSelect.innerHTML = p.sizes?.length
    ? `<option value="">ทุกขนาด</option>${p.sizes.map(size => `<option value="${esc(size)}">${esc(size)}</option>`).join('')}`
    : '<option value="">ทุกขนาด</option>';
  sizeSelect.value = p.sizes?.includes(oldSize) ? oldSize : '';
  $('#historySizeField').hidden = !p.sizes?.length;
  const selectedSize = p.sizes?.length ? sizeSelect.value : '';

  $('#productInfo').innerHTML = `${thumb(p)}
    <div><h2>${esc(p.name)}</h2>
      <dl>${[['รหัส', p.code], ['หมวดหมู่', p.category], ['ยี่ห้อ', p.brand || '-'], ['หน่วยนับ', p.unit], ['ขนาด', p.sizes?.length ? p.sizes.join(', ') : 'ไม่แยกขนาด']].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${p.description ? `<p class="description">${esc(p.description)}</p>` : ''}</div>
    <div class="actions">${[['add-price', 'บันทึกราคา', 'primary'], ['edit-product', 'แก้ไขสินค้า', ''], ['delete-product', 'ลบสินค้า', 'danger']]
      .map(([a, t, cls]) => `<button type="button" class="btn ${cls}" data-action="${a}" data-id="${esc(p.id)}">${t}</button>`).join('')}</div>`;

  const all = withChanges(selectedSize ? pricesOf(id, selectedSize) : pricesOf(id));
  const from = $('#historyFrom').value, to = $('#historyTo').value;
  const error = rangeError(from, to);
  const rows = error ? [] : all.filter(r => inRange(r.date, from, to));
  const byPrice = [...rows].sort((a, b) => a.price - b.price || byDateAsc(a, b));
  const min = byPrice[0]?.price, max = byPrice.at(-1)?.price;
  const enough = rows.length > 1;
  const dates = price => {
    const found = rows.filter(r => r.price === price);
    return thDate(found.at(-1).date) + (found.length > 1 ? ` (ล่าสุด จาก ${found.length} รายการ)` : '');
  };
  const last = all.at(-1);
  $('#historyStats').innerHTML =
    stat('ราคาปัจจุบัน', last ? baht(last.price) : '-', last ? thDate(last.date) : 'ยังไม่มีราคา') +
    stat('เปลี่ยนจากครั้งก่อน', changeHtml(last?.change, 'diff'), last?.change ? `${changeHtml(last.change, 'pct')} จาก ${baht(last.prev)}` : '') +
    stat('ราคาต่ำสุด', rows.length ? baht(min) : '-', rows.length ? dates(min) : '') +
    stat('ราคาสูงสุด', rows.length ? baht(max) : '-', rows.length ? dates(max) : '') +
    stat('สูงสุดต่างจากต่ำสุด', enough ? baht(round2(max - min)) : '-', enough ? `${money((max - min) / min * 100)}%` : 'ต้องมีอย่างน้อย 2 รายการ');
  priceLine('historyChart', rows);

  const order = $('#historyOrder').value;
  const badge = r => !enough || min === max ? '' : r.price === min ? ' <span class="badge low">ต่ำสุด</span>' : r.price === max ? ' <span class="badge high">สูงสุด</span>' : '';
  $('#historyCount').textContent = `${rows.length} รายการ`;
  $('#historyTable').innerHTML = table([
    ['วันที่', r => thDate(r.date), 'nowrap'],
    ['ขนาด', r => esc(r.size || '-'), 'nowrap'],
    ['ราคา', r => `<strong>${baht(r.price)}</strong>${badge(r)}`, 'num'],
    ['เปลี่ยนจากครั้งก่อน', r => changeHtml(r.change), 'num'],
    ['หมายเหตุ', r => esc(r.note || '-'), 'wrap'],
    ['จัดการ', rowActions]
  ], order === 'price' ? byPrice : order === 'desc' ? [...rows].reverse() : rows, error || (all.length ? 'ไม่มีข้อมูลราคาในช่วงที่เลือก' : 'สินค้านี้ยังไม่มีประวัติราคา'));
  renderPeriods(id, selectedSize);
}

function renderPeriods(id, size = '') {
  const [aFrom, aTo, bFrom, bTo] = ['aFrom', 'aTo', 'bFrom', 'bTo'].map(x => $('#' + x).value);
  const error = rangeError(aFrom, aTo) || rangeError(bFrom, bTo) || (!aFrom || !aTo || !bFrom || !bTo ? 'กรุณาเลือกวันที่ให้ครบทั้งสองช่วง' : '');
  const summary = (from, to) => {
    const v = pricesOf(id, size || undefined).filter(r => inRange(r.date, from, to)).map(r => r.price);
    return v.length ? { count: v.length, avg: round2(v.reduce((s, x) => s + x, 0) / v.length), min: Math.min(...v), max: Math.max(...v) } : { count: 0 };
  };
  const a = error ? { count: 0 } : summary(aFrom, aTo), b = error ? { count: 0 } : summary(bFrom, bTo);
  const rows = error ? [] : [['ราคาเฉลี่ย', 'avg'], ['ราคาต่ำสุด', 'min'], ['ราคาสูงสุด', 'max']].map(([label, key]) => ({ label, a: a[key], b: b[key] }));
  if (!error) rows.push({ label: 'จำนวนรายการ', a: a.count, b: b.count, isCount: true });
  const show = (v, isCount) => v === undefined ? 'ไม่มีข้อมูล' : isCount ? v : baht(v);
  $('#periodTable').innerHTML = table([
    ['ตัวชี้วัด', r => r.label],
    ['ช่วง A', r => show(r.a, r.isCount), 'num'],
    ['ช่วง B', r => show(r.b, r.isCount), 'num'],
    ['B เทียบ A', r => r.isCount || r.a === undefined || r.b === undefined ? '-' : changeHtml(change(r.b, r.a)), 'num']
  ], rows, error);
}

function initPeriodDates() {
  const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };
  $('#aFrom').value = ago(179); $('#aTo').value = ago(90);
  $('#bFrom').value = ago(89); $('#bTo').value = today();
}

/* ----- รายงาน ----- */
let report = { headers: [], rows: [], name: '' };

/* คอลัมน์: [หัวข้อ, ค่าดิบสำหรับ CSV, การแสดงผล, class] */
function buildReport() {
  const type = $('#reportType').value, cat = $('#reportCategory').value, from = $('#reportFrom').value, to = $('#reportTo').value;
  const isProducts = type === 'products';
  const error = rangeError(from, to);
  const matches = p => !cat || p.category === cat;
  const createdDate = p => isoDate(new Date(p.createdAt));
  let columns, data;
  if (isProducts) {
    data = sortedProducts().filter(p => matches(p) && inRange(createdDate(p), from, to)).map(p => ({ p, last: latestOf(p.id), count: pricesOf(p.id).length }));
    columns = [
      ['รหัสสินค้า', x => x.p.code], ['ชื่อสินค้า', x => x.p.name], ['หมวดหมู่', x => x.p.category], ['ยี่ห้อ', x => x.p.brand], ['หน่วยนับ', x => x.p.unit],
      ['ขนาดสินค้า', x => x.p.sizes?.length ? x.p.sizes.join(', ') : '-'],
      ['ราคาตามขนาด (บาท)', x => x.p.sizes?.length
        ? x.p.sizes.map(size => { const r = latestOf(x.p.id, size); return r ? `${size}: ${money(r.price)}` : `${size}: -`; }).join('\n')
        : x.last ? money(x.last.price) : '', null, 'wrap'],
      ['รายละเอียด', x => x.p.description, null, 'wrap'],
      ['วันที่เพิ่มสินค้า', x => createdDate(x.p), x => thDate(createdDate(x.p))],
      ['จำนวนรายการราคา', x => x.count, null, 'num'],
      ['ราคาล่าสุด (บาท)', x => x.last?.price ?? '', x => x.last ? money(x.last.price) : '-', 'num'],
      ['วันที่ราคาล่าสุด', x => x.last?.date ?? '', x => thDate(x.last?.date)]
    ];
  } else {
    // คำนวณ "ราคาก่อนหน้า" จากประวัติทั้งหมดก่อน แล้วจึงกรองวันที่
    data = sortedProducts().filter(matches).flatMap(p => withChanges(pricesOf(p.id)).map(r => ({ ...r, p }))).filter(r => inRange(r.date, from, to)).sort((a, b) => byDateAsc(b, a));
    columns = [
      ['วันที่', r => r.date, r => thDate(r.date)], ['รหัสสินค้า', r => r.p.code], ['ชื่อสินค้า', r => r.p.name], ['หมวดหมู่', r => r.p.category], ['หน่วยนับ', r => r.p.unit], ['ขนาด', r => r.size || '-'],
      ['ราคา (บาท)', r => r.price, r => money(r.price), 'num'],
      ['ราคาก่อนหน้า (บาท)', r => r.prev ?? '', r => r.prev === undefined ? '-' : money(r.prev), 'num'],
      ['ส่วนต่าง (บาท)', r => r.change ? r.change.diff : '', r => changeHtml(r.change, 'diff'), 'num'],
      ['เปลี่ยนแปลง (%)', r => r.change ? round2(r.change.pct) : '', r => changeHtml(r.change, 'pct'), 'num'],
      ['หมายเหตุ', r => r.note, null, 'wrap']
    ];
  }
  if (error) data = [];
  return {
    error, columns, data,
    title: isProducts ? 'รายงานข้อมูลสินค้าทั้งหมด' : 'รายงานประวัติราคาสินค้า',
    name: isProducts ? 'products' : 'price-history',
    filter: `หมวดหมู่: ${cat || 'ทั้งหมด'} · ${isProducts ? 'วันที่เพิ่มสินค้า' : 'วันที่บันทึกราคา'}: ${from ? thDate(from) : 'เริ่มต้น'} ถึง ${to ? thDate(to) : 'ล่าสุด'}`
  };
}

function renderReports() {
  fillSelect($('#reportCategory'), categoryOptions());
  report = buildReport();
  const isProducts = $('#reportType').value === 'products';
  $('#reportFromLabel').textContent = isProducts ? 'เพิ่มสินค้าตั้งแต่' : 'ราคาตั้งแต่วันที่';
  $('#reportToLabel').textContent = isProducts ? 'เพิ่มสินค้าถึง' : 'ถึงวันที่';
  $('#reportTitle').textContent = report.title;
  $('#reportMeta').textContent = `${$('#systemName').textContent} · ${report.filter} · ${report.data.length} รายการ · ออกรายงาน ${thDate(today())} โดย ${db.settings.userName}`;
  $('#reportTable').innerHTML = table(report.columns.map(([h, value, view, cls]) => [h, view || (x => esc(value(x) === '' ? '-' : value(x))), cls]), report.data, report.error || 'ไม่พบข้อมูลตามเงื่อนไข');
}

/* ----- ตั้งค่า ----- */
function renderHeader() {
  const s = db.settings;
  $('#systemName').textContent = s.systemName;
  $('#userName').textContent = s.userName;
  $('#userRole').textContent = s.userRole;
  $('#avatar').textContent = [...s.userName.replace(/^[เแโใไ]+/, '')][0] || '?';
  document.title = s.systemName;
}

function renderSettings() {
  const f = $('#settingsForm');
  // ไม่เขียนทับสิ่งที่กำลังพิมพ์ เมื่อมีข้อมูลใหม่จากเครื่องอื่น
  if (!f.dataset.dirty) ['systemName', 'userName', 'userRole'].forEach(k => { f.elements[k].value = db.settings[k]; });
  Object.keys(LISTS).forEach(renderList);
  $('#storageInfo').textContent = `สินค้า ${db.products.length} รายการ · ราคา ${db.prices.length} รายการ`;
}

/* หมวดหมู่และหน่วยนับใช้ตรรกะเดียวกัน (ชื่อชนิดตรงกับฟิลด์ของสินค้า) */
const LISTS = {
  category: { key: 'categories', label: 'หมวดหมู่' },
  unit: { key: 'units', label: 'หน่วยนับ' }
};

function renderList(type) {
  $(`#${type}List`).innerHTML = db[LISTS[type].key].map((name, i) => {
    const n = db.products.filter(p => p[type] === name).length;
    return `<li><div>${esc(name)}<small>ใช้กับ ${n} สินค้า</small></div><button type="button" class="btn small" data-action="edit-${type}" data-id="${i}">แก้ไข</button><button type="button" class="btn small danger" data-action="delete-${type}" data-id="${i}">ลบ</button></li>`;
  }).join('') || `<li class="empty">ยังไม่มี${LISTS[type].label}</li>`;
}

function listError(type, name, skip = -1) {
  const { key, label } = LISTS[type];
  if (!name) return `กรุณากรอกชื่อ${label}`;
  return db[key].some((x, i) => i !== skip && norm(x) === norm(name)) ? `มี${label}นี้แล้ว` : '';
}

async function addListItem(type, name) {
  const msg = listError(type, name);
  if (msg) { toast(msg, true); return false; }
  const ok = await commit(d => d[LISTS[type].key].push(name));
  if (ok) toast(`เพิ่ม${LISTS[type].label}สำเร็จ`);
  return ok;
}

function editListItem(type, i) {
  const { key, label } = LISTS[type], old = db[key][i];
  openModal('แก้ไข' + label, `<form id="editListForm" novalidate>${field(type, `ชื่อ${label} *`, input(type, old, 'maxlength="50"'))}<div class="actions end"><button type="button" class="btn" data-action="close-modal">ยกเลิก</button><button class="btn primary">บันทึก</button></div></form>`);
  $('#editListForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = e.target.elements[type].value.trim(), msg = listError(type, name, i);
    if (!showErrors(e.target, msg ? { [type]: msg } : {})) return;
    if (await commit(d => { d[key] = d[key].map(x => x === old ? name : x); d.products.forEach(p => { if (p[type] === old) p[type] = name; }); })) { closeModal(); render(); toast(`แก้ไข${label}สำเร็จ`); }
  });
}

async function deleteListItem(type, i) {
  const { key, label } = LISTS[type], name = db[key][i];
  const used = db.products.filter(p => p[type] === name).length;
  if (used) return toast(`ลบไม่ได้ มีสินค้า ${used} รายการใช้${label}นี้อยู่ กรุณาแก้ไขสินค้าก่อน`, true);
  if (!await confirmBox(`ลบ${label} "${name}"?`)) return;
  if (await commit(d => { d[key] = d[key].filter(x => x !== name); })) { render(); toast(`ลบ${label}สำเร็จ`); }
}

/* ---------- 6) CSV / สำรองข้อมูล ---------- */
function download(filename, content, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function csvCell(value) {
  let s = String(value ?? '');
  // ป้องกัน CSV/Formula injection เมื่อเปิดใน Excel (ตัวเลขติดลบไม่ถูกแก้)
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function exportCsv() {
  report = buildReport();
  if (!report.data.length) return toast(report.error || 'ไม่มีข้อมูลสำหรับส่งออก', true);
  const lines = [report.columns.map(c => csvCell(c[0])), ...report.data.map(x => report.columns.map(c => csvCell(c[1](x))))];
  // BOM ทำให้ Excel อ่านภาษาไทยได้ถูกต้อง
  download(`${report.name}-${today()}.csv`, '﻿' + lines.map(l => l.join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('ส่งออกไฟล์ CSV สำเร็จ');
}

async function restoreBackup(file) {
  let data;
  try { data = cleanData(JSON.parse(await file.text())); }
  catch (err) { return toast('กู้คืนไม่ได้: ' + (err instanceof SyntaxError ? 'ไฟล์ไม่ใช่ JSON' : err.message), true); }
  // ชื่อและตำแหน่งเป็นข้อมูลของผู้ใช้แต่ละคน จึงไม่แทนที่ด้วยค่าจากไฟล์
  data.settings = { ...db.settings, systemName: data.settings.systemName };
  if (!await confirmBox(`แทนที่ข้อมูลกลางที่ทุกเครื่องใช้ร่วมกันด้วยไฟล์นี้ (สินค้า ${data.products.length}, ราคา ${data.prices.length} รายการ)?`)) return;
  if (await commit(d => Object.assign(d, data))) { render(); toast('กู้คืนข้อมูลสำเร็จ'); }
}

/* ---------- 7) Routing และ Events ---------- */
const pages = { products: renderProducts, history: renderHistory, reports: renderReports, settings: renderSettings };
const currentPage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'products';

function render() {
  const page = currentPage();
  $$('.page').forEach(el => el.classList.toggle('active', el.id === 'page-' + page));
  $$('.sidebar a').forEach(a => {
    const on = a.dataset.page === page;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  pages[page]();
}

const actions = {
  'add-product': () => productForm(),
  'edit-product': productForm,
  'delete-product': deleteProduct,
  'add-price': addPrice,
  'edit-price': editPrice,
  'delete-price': deletePrice,
  'view-history': id => {
    fillSelect($('#historyProduct'), productOptions());
    $('#historyProduct').value = id;
    $('#historyFrom').value = $('#historyTo').value = '';
    if (location.hash === '#history') render(); else location.hash = 'history';
  },
  'close-modal': closeModal,
  'edit-category': i => editListItem('category', Number(i)),
  'delete-category': i => deleteListItem('category', Number(i)),
  'edit-unit': i => editListItem('unit', Number(i)),
  'delete-unit': i => deleteListItem('unit', Number(i))
};

function bindEvents() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    e.preventDefault();
    actions[el.dataset.action](el.dataset.id);
  });
  const setMenu = open => document.body.classList.toggle('menu-open', open);
  $('#menuBtn').addEventListener('click', () => setMenu(true));
  $('#backdrop').addEventListener('click', () => setMenu(false));
  $('#sidebar').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  window.addEventListener('hashchange', () => { setMenu(false); render(); window.scrollTo(0, 0); });

  $('#confirmYes').addEventListener('click', () => $('#confirmDialog').close('yes'));
  $('#confirmNo').addEventListener('click', () => $('#confirmDialog').close('no'));

  $('#productSearch').addEventListener('input', renderProducts);
  ['productCategory', 'productSort'].forEach(id => $('#' + id).addEventListener('change', renderProducts));
  ['historyProduct', 'historySize', 'historyFrom', 'historyTo', 'historyOrder', 'aFrom', 'aTo', 'bFrom', 'bTo'].forEach(id => $('#' + id).addEventListener('change', renderHistory));
  $('#historyReset').addEventListener('click', () => { $('#historyFrom').value = $('#historyTo').value = ''; renderHistory(); });
  ['reportType', 'reportCategory', 'reportFrom', 'reportTo'].forEach(id => $('#' + id).addEventListener('change', renderReports));
  $('#reportReset').addEventListener('click', () => { ['reportCategory', 'reportFrom', 'reportTo'].forEach(id => { $('#' + id).value = ''; }); renderReports(); });
  $('#exportCsv').addEventListener('click', exportCsv);
  $('#printReport').addEventListener('click', () => {
    renderReports();
    if (report.error) return toast(report.error, true);
    window.print();
  });

  $('#settingsForm').addEventListener('input', e => { e.currentTarget.dataset.dirty = '1'; });
  $('#settingsForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, v = Object.fromEntries(['systemName', 'userName', 'userRole'].map(k => [k, f.elements[k].value.trim()]));
    if (!v.systemName || !v.userName) return toast('กรุณากรอกชื่อระบบและชื่อผู้ใช้งาน', true);
    if (await commit(d => { d.settings = v; })) { delete f.dataset.dirty; renderHeader(); render(); toast('บันทึกการตั้งค่าสำเร็จ'); }
  });
  Object.keys(LISTS).forEach(type => $(`#${type}Form`).addEventListener('submit', async e => {
    e.preventDefault();
    const el = e.target.elements[type];
    if (await addListItem(type, el.value.trim())) { el.value = ''; render(); }
  }));

  $('#backupBtn').addEventListener('click', () => {
    download(`ppms-backup-${today()}.json`, JSON.stringify(db, null, 2), 'application/json');
    toast('ดาวน์โหลดไฟล์สำรองแล้ว');
  });
  $('#restoreInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await restoreBackup(file);
  });
  const replaceData = async (question, build, done) => {
    if (!await confirmBox(question)) return;
    if (await commit(d => Object.assign(d, build()))) { render(); toast(done); }
  };
  $('#sampleBtn').addEventListener('click', () => replaceData('แทนที่ข้อมูลของทุกเครื่องด้วยข้อมูลตัวอย่าง? ควรสำรองข้อมูลก่อน', () => { const { settings, ...data } = sampleData(); return data; }, 'โหลดข้อมูลตัวอย่างสำเร็จ'));
  $('#clearBtn').addEventListener('click', () => replaceData('ลบสินค้าและราคาทั้งหมดของทุกเครื่อง? (หมวดหมู่ หน่วยนับ และการตั้งค่ายังอยู่) ควรสำรองข้อมูลก่อน', () => ({ products: [], prices: [] }), 'ลบข้อมูลสำเร็จ'));

}

/* ---------- 8) ล็อกอินและเริ่มระบบ ---------- */
let stopData = null;
let ready = false;

/* หน้าจอก่อนเข้าระบบ: view = loading | login | denied | message */
function showAuth(view, message = '') {
  document.body.classList.add('locked');
  $('#authMessage').textContent = message;
  $('#loginForm').hidden = view !== 'login';
  $('#deniedBox').hidden = view !== 'denied';
  $('#retryBtn').hidden = view !== 'message';
}

function onData(data) {
  db = data;
  renderHeader();
  if (!ready) {
    ready = true;
    document.body.classList.remove('locked');
  }
  render();
}

function stopWithError(err) {
  console.error(err);
  stopData?.(); stopData = null; ready = false;
  db = emptyData();
  $$('dialog[open]').forEach(d => d.close());
  showAuth('message', 'เชื่อมต่อข้อมูลไม่ได้: ' + (err?.code === 'permission-denied' ? 'ไม่มีสิทธิ์ ตรวจสอบกฎ Firestore และรายชื่อ members' : errorText(err)));
}

const authErrors = {
  'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
  'auth/too-many-requests': 'ลองหลายครั้งเกินไป กรุณารอสักครู่',
  'auth/network-request-failed': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้',
  'auth/operation-not-allowed': 'ยังไม่ได้เปิดใช้ Email/Password ใน Firebase Authentication',
  'auth/unauthorized-domain': 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication'
};

function bindAuthEvents() {
  const form = $('#loginForm');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const email = form.elements.email.value.trim(), password = form.elements.password.value;
    if (!email || !password) { $('#authMessage').textContent = 'กรุณากรอกอีเมลและรหัสผ่าน'; return; }
    const button = $('button[type=submit]', form);
    button.disabled = true; $('#authMessage').textContent = 'กำลังเข้าสู่ระบบ...';
    try { await cloud.login(email, password); form.reset(); }
    catch (err) { $('#authMessage').textContent = authErrors[err.code] || errorText(err); }
    button.disabled = false;
  });
  $('#forgotBtn').addEventListener('click', async () => {
    const email = form.elements.email.value.trim();
    if (!email) { $('#authMessage').textContent = 'กรอกอีเมลก่อน แล้วกดลืมรหัสผ่าน'; return; }
    try { await cloud.resetPassword(email); $('#authMessage').textContent = 'หากอีเมลนี้มีบัญชี ระบบจะส่งลิงก์ตั้งรหัสผ่านให้'; }
    catch (err) { $('#authMessage').textContent = authErrors[err.code] || errorText(err); }
  });
  const signOutAndReload = async () => {
    if (saving) return toast('กำลังบันทึกข้อมูล กรุณารอสักครู่', true);
    await cloud.logout();
    history.replaceState(null, '', location.pathname);
    location.reload(); // ล้างข้อมูลที่ค้างบนหน้าจอและในหน่วยความจำ
  };
  $$('.logout-btn').forEach(b => b.addEventListener('click', signOutAndReload));
  $('#retryBtn').addEventListener('click', () => location.reload());
}

function start() {
  initPeriodDates();
  bindEvents();
  bindAuthEvents();
  window.addEventListener('beforeunload', e => { if (saving) e.preventDefault(); });
  window.addEventListener('offline', () => toast('ขาดการเชื่อมต่อ ข้อมูลอาจไม่เป็นปัจจุบัน', true));
  window.addEventListener('online', () => toast('กลับมาออนไลน์แล้ว'));
  if (!cloud.isConfigured) return showAuth('message', 'ยังไม่ได้ตั้งค่า Firebase: กรุณาใส่ค่าในไฟล์ firebase-config.js ตามคู่มือ');

  let session = 0;
  cloud.watchAuth(async user => {
    const current = ++session;
    stopData?.(); stopData = null; ready = false;
    db = emptyData();
    $$('dialog[open]').forEach(d => d.close());
    if (!user) return showAuth('login');
    showAuth('loading', 'กำลังโหลดข้อมูล...');
    try {
      const member = await cloud.getMember(user.uid);
      if (current !== session) return;
      if (!member) {
        $('#deniedUid').textContent = user.uid;
        return showAuth('denied', `บัญชี ${user.email} ยังไม่ได้รับสิทธิ์ใช้งาน`);
      }
      const sample = sampleData();
      const defaults = { systemName: sample.settings.systemName, categories: sample.categories, units: sample.units };
      const stop = await cloud.subscribe(user, member, defaults, data => { if (current === session) onData(data); }, stopWithError);
      if (current !== session) stop(); else stopData = stop;
    } catch (err) {
      if (current === session) stopWithError(err);
    }
  });
}
start();
