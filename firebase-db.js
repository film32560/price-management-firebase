/* =========================================================
   ชั้นเชื่อมต่อ Firebase (Authentication + Cloud Firestore)
   โครงสร้างข้อมูล:
     members/{uid}   ผู้มีสิทธิ์ใช้งาน (ผู้ดูแลสร้างใน Console)
     profiles/{uid}  ชื่อและตำแหน่งของผู้ใช้แต่ละคน
     meta/app        ชื่อระบบ หมวดหมู่ หน่วยนับ
     products/{id}   สินค้า
     prices/{id}     ประวัติราคา
     codes/{key}     จองรหัสสินค้า ป้องกันรหัสซ้ำจากหลายเครื่อง
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, doc, collection, getDoc, onSnapshot, writeBatch, runTransaction, arrayUnion, arrayRemove }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = !Object.values(firebaseConfig).some(v => String(v).includes('YOUR_'));

let auth, store;
if (isConfigured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  store = getFirestore(app);
}

export const watchAuth = callback => onAuthStateChanged(auth, callback);
export const login = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const resetPassword = email => sendPasswordResetEmail(auth, email);
export const logout = () => signOut(auth);

/* คืนข้อมูลสมาชิก หรือ null ถ้ายังไม่ได้รับสิทธิ์ */
export async function getMember(uid) {
  const snap = await getDoc(doc(store, 'members', uid));
  return snap.exists() ? snap.data() : null;
}

const text = v => typeof v === 'string' ? v : '';
const safeImage = v => /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : '';
const toProduct = d => {
  const x = d.data();
  const sizes = Array.isArray(x.sizes) ? [...new Set(x.sizes.map(text).map(v => v.trim()).filter(Boolean))] : [];
  return { id: d.id, code: text(x.code), name: text(x.name), category: text(x.category), brand: text(x.brand), unit: text(x.unit), sizes, description: text(x.description), image: safeImage(x.image), createdAt: Number(x.createdAt) || 0 };
};
const toPrice = d => {
  const x = d.data();
  return { id: d.id, productId: text(x.productId), size: text(x.size), price: Number(x.price) || 0, date: text(x.date), note: text(x.note), createdAt: Number(x.createdAt) || 0 };
};

/* ติดตามข้อมูลแบบเรียลไทม์ ส่งข้อมูลรวมให้ onData ทุกครั้งที่มีการเปลี่ยนแปลง */
export async function subscribe(user, member, defaults, onData, onError) {
  // สร้างค่าเริ่มต้นครั้งแรกด้วย transaction เพื่อไม่ให้เขียนทับกัน
  const metaRef = doc(store, 'meta', 'app');
  await runTransaction(store, async t => {
    if (!(await t.get(metaRef)).exists()) t.set(metaRef, defaults);
  });

  const state = {};
  let timer;
  const emit = () => {
    if (!['meta', 'profile', 'products', 'prices'].every(k => k in state)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { meta, profile, products } = state;
      const ids = new Set(products.map(p => p.id));
      onData({
        version: 1,
        // รวมค่าที่สินค้าใช้อยู่ เผื่อถูกลบพร้อมกันจากอีกเครื่อง
        categories: [...new Set([...(meta.categories || []), ...products.map(p => p.category)].filter(Boolean))],
        units: [...new Set([...(meta.units || []), ...products.map(p => p.unit)].filter(Boolean))],
        products,
        prices: state.prices.filter(r => ids.has(r.productId) && r.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.date)),
        settings: {
          systemName: meta.systemName || defaults.systemName,
          userName: profile.userName || member.name || user.email,
          userRole: profile.userRole ?? member.role ?? ''
        }
      });
    }, 0);
  };
  const listen = (ref, key, map) => onSnapshot(ref, snap => { state[key] = map(snap); emit(); }, onError);
  const stops = [
    listen(metaRef, 'meta', s => s.data() || {}),
    listen(doc(store, 'profiles', user.uid), 'profile', s => s.data() || {}),
    listen(collection(store, 'products'), 'products', s => s.docs.map(toProduct)),
    listen(collection(store, 'prices'), 'prices', s => s.docs.map(toPrice))
  ];
  return () => stops.forEach(stop => stop());
}

const codeKey = code => 'c_' + encodeURIComponent(code.trim().replace(/\s+/g, ' ').toLowerCase());
const fields = ({ id, ...rest }) => rest;
const changedFields = (a, b) => Object.fromEntries(Object.entries(fields(b)).filter(([k, v]) => a[k] !== v));

/*
 * เปรียบเทียบข้อมูลก่อน/หลัง แล้วเขียนเฉพาะส่วนที่เปลี่ยน
 * แต่ละ "กลุ่ม" ต้องอยู่ใน batch เดียวกัน (เช่น สินค้ากับการจองรหัส)
 */
function buildGroups(before, after, uid) {
  const removals = [], writes = [];
  const group = (list, size = 500) => { const g = { ops: [], size }; list.push(g); return g.ops; };
  const index = list => new Map(list.map(x => [x.id, x]));
  const oldProducts = index(before.products), newProducts = index(after.products);
  const oldPrices = index(before.prices), newPrices = index(after.prices);
  const oldCodes = new Set(before.products.map(p => codeKey(p.code)));
  const newCodes = new Set(after.products.map(p => codeKey(p.code)));
  const ref = (name, id) => doc(store, name, id);

  for (const id of oldPrices.keys()) if (!newPrices.has(id)) group(removals).push(b => b.delete(ref('prices', id)));
  for (const [id, p] of oldProducts) {
    if (newProducts.has(id)) continue;
    const ops = group(removals);
    ops.push(b => b.delete(ref('products', id)));
    if (!newCodes.has(codeKey(p.code))) ops.push(b => b.delete(ref('codes', codeKey(p.code))));
  }

  // ชื่อระบบ หมวดหมู่ หน่วยนับ: ใช้ arrayUnion/arrayRemove เพื่อไม่ทับรายการที่เครื่องอื่นเพิ่ม
  const metaRef = ref('meta', 'app');
  for (const key of ['categories', 'units']) {
    const removed = before[key].filter(x => !after[key].includes(x));
    const added = after[key].filter(x => !before[key].includes(x));
    if (removed.length) group(writes).push(b => b.update(metaRef, { [key]: arrayRemove(...removed) }));
    if (added.length) group(writes).push(b => b.update(metaRef, { [key]: arrayUnion(...added) }));
  }
  if (before.settings.systemName !== after.settings.systemName) group(writes).push(b => b.update(metaRef, { systemName: after.settings.systemName }));
  const { userName, userRole } = after.settings;
  if (userName !== before.settings.userName || userRole !== before.settings.userRole) group(writes).push(b => b.set(ref('profiles', uid), { userName, userRole }));

  for (const [id, p] of newProducts) {
    const old = oldProducts.get(id);
    const diff = old && changedFields(old, p);
    if (old && !Object.keys(diff).length) continue;
    const ops = group(writes, JSON.stringify(old ? diff : p).length * 3);
    const key = codeKey(p.code);
    if (old && codeKey(old.code) !== key && !newCodes.has(codeKey(old.code))) ops.push(b => b.delete(ref('codes', codeKey(old.code))));
    // การ "set" ทับรหัสที่มีอยู่จะถูกกฎความปลอดภัยปฏิเสธ จึงกันรหัสซ้ำได้
    if (!oldCodes.has(key)) ops.push(b => b.set(ref('codes', key), { productId: id }));
    ops.push(old ? b => b.update(ref('products', id), diff) : b => b.set(ref('products', id), fields(p)));
  }
  for (const [id, r] of newPrices) {
    const old = oldPrices.get(id);
    const diff = old && changedFields(old, r);
    if (!old) group(writes).push(b => b.set(ref('prices', id), fields(r)));
    else if (Object.keys(diff).length) group(writes).push(b => b.update(ref('prices', id), diff));
  }
  return [...removals, ...writes];
}

/* งานทั่วไปอยู่ใน batch เดียว (สำเร็จหรือล้มเหลวพร้อมกัน) งานใหญ่แบ่งหลาย batch */
export async function save(before, after) {
  const groups = buildGroups(before, after, auth.currentUser.uid);
  let batch = writeBatch(store), count = 0, size = 0, done = 0;
  const flush = async () => {
    if (!count) return;
    try { await batch.commit(); }
    catch (err) { err.partial = done > 0; throw err; }
    done++;
    batch = writeBatch(store); count = 0; size = 0;
  };
  for (const g of groups) {
    if (count + g.ops.length > 400 || size + g.size > 5_000_000) await flush();
    g.ops.forEach(op => op(batch));
    count += g.ops.length; size += g.size;
  }
  await flush();
}
