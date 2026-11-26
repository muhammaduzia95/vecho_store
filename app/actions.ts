'use server';
import { randomBytes } from 'node:crypto';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { exec, one, q, tx } from '@/lib/db';
import { getStore } from '@/lib/store';
import { saveFile } from '@/lib/storage';
import { normalizePhone, rs } from '@/lib/format';

/* Customer-facing actions. Everything is checked again here: prices, stock, delivery, payment rules. */
export type Res = { ok?: string; error?: string; at?: number; data?: Record<string, unknown> } | null;
const fail = (error: string): Res => ({ error, at: Date.now() });
const ok = (msg: string, data?: Record<string, unknown>): Res => ({ ok: msg, at: Date.now(), data });
const str = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? '').trim().slice(0, max);
const ipOf = async () => { const h = await headers(); return (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || ''; };
async function store() { const s = await getStore(); if (!s || !s.open) throw new Error('closed'); return s; }

/* ---------- Cart ---------- */
export type Line = { v: number; pid: number; slug: string; name: string; variant: string; price: number; compare: number; stock: number; track: number; image: string | null; weight: number };
export async function cartLines(ids: number[]): Promise<Line[]> {
  const s = await store();
  const list = ids.filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
  if (!list.length) return [];
  return q<Line>(`SELECT v.id AS v, p.id AS pid, p.slug, p.name, v.title AS variant, v.price, p.compare_at AS compare, v.stock, p.track_stock AS track, p.weight,
      (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY sort, id LIMIT 1) AS image
    FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id IN (?) AND p.merchant_id = ? AND p.status = 'active'`, [list, s.id]);
}

type Zone = { cities: string; fee: number };
async function shippingFor(mid: number, city: string, subtotal: number, freeOver: number) {
  if (freeOver && subtotal >= freeOver) return 0;
  const zones = await q<Zone>('SELECT cities, fee FROM delivery_zones WHERE merchant_id = ? ORDER BY sort, id', [mid]);
  const parsed = zones.map((z) => ({ fee: z.fee, cities: (JSON.parse(z.cities || '[]') as string[]).map((c) => c.toLowerCase()) }));
  const z = parsed.find((x) => x.cities.includes(city.toLowerCase())) || parsed.find((x) => x.cities.includes('*'));
  return z ? z.fee : 0;
}
async function discountFor(mid: number, code: string, subtotal: number) {
  if (!code) return { amount: 0, code: '', error: '' };
  const d = await one<{ id: number; code: string; type: string; value: number; min_order: number; uses: number; max_uses: number; ends_at: Date | null; starts_at: Date; active: number }>('SELECT * FROM discounts WHERE merchant_id = ? AND code = ?', [mid, code.toUpperCase()]);
  if (!d || !d.active || new Date(d.starts_at) > new Date()) return { amount: 0, code: '', error: 'This code isn’t valid.' };
  if (d.ends_at && new Date(d.ends_at) < new Date()) return { amount: 0, code: '', error: 'This code has expired.' };
  if (d.max_uses && d.uses >= d.max_uses) return { amount: 0, code: '', error: 'This code has been fully used.' };
  if (d.min_order && subtotal < d.min_order) return { amount: 0, code: '', error: `Add ${rs(d.min_order - subtotal)} more to use this code.` };
  const amount = Math.min(subtotal, d.type === 'percent' ? Math.round((subtotal * d.value) / 100) : d.value);
  return { amount, code: d.code, error: '' };
}
/** Live totals for the checkout summary. */
export async function quoteAction(input: { items: { v: number; q: number }[]; city: string; code: string }) {
  const s = await store();
  const lines = await cartLines(input.items.map((i) => i.v));
  const sub = input.items.reduce((a, i) => { const l = lines.find((x) => x.v === i.v); return a + (l ? l.price * Math.max(1, Math.min(999, i.q)) : 0); }, 0);
  const shipping = await shippingFor(s.id, input.city || '', sub, s.settings.delivery.freeOver);
  const d = await discountFor(s.id, String(input.code || '').trim().slice(0, 30), sub);
  return { sub, shipping, discount: d.amount, code: d.code, codeError: d.error, total: sub + shipping - d.amount };
}

/* ---------- Checkout ---------- */
export async function placeOrderAction(_: Res, fd: FormData): Promise<Res> {
  let token = '';
  try {
    const s = await store();
    if (str(fd, 'website')) return fail('Please try again.'); // bot trap
    const co = s.settings.checkout, pay = s.settings.payments;
    let items: { v: number; q: number }[] = [];
    try { items = (JSON.parse(String(fd.get('items') || '[]')) as { v: number; q: number }[]).filter((i) => Number.isInteger(i.v) && i.q > 0).slice(0, 50); } catch { items = []; }
    if (!items.length) return fail('Your cart is empty.');
    const name = str(fd, 'name', 100), phone = normalizePhone(str(fd, 'phone', 20)), email = str(fd, 'email', 190).toLowerCase();
    const address = str(fd, 'address', 300), city = str(fd, 'city', 60), landmark = str(fd, 'landmark', 150), note = co.notes ? str(fd, 'note', 500) : '';
    const method = str(fd, 'payment', 12);
    if (name.length < 2) return fail('Enter your full name.');
    if (!phone) return fail('Enter a valid mobile number, e.g. 0300 1234567.');
    if ((co.requireEmail || email) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Enter a valid email address.');
    if (address.length < 8) return fail('Enter your full delivery address (house, street, area).');
    if (!city) return fail('Enter your city.');
    const allowed = { cod: pay.cod, jazzcash: pay.jazzcash.on, easypaisa: pay.easypaisa.on, bank: pay.bank.on } as Record<string, boolean>;
    if (!allowed[method]) return fail('Choose a payment method.');
    const tid = str(fd, 'tid', 60);
    let proofUrl: string | null = null;
    if (method !== 'cod') {
      if (tid.length < 4) return fail('Enter the transaction ID (TID) of your payment.');
      const f = fd.get('proof');
      if (!(f instanceof File) || !f.size) return fail('Upload the screenshot of your payment.');
      try { proofUrl = (await saveFile(s.id, 'payments', f, { maxMb: 5, allowPdf: true })).url; } catch (e) { return fail((e as Error).message); }
    }
    const recent = await one<{ n: number }>('SELECT COUNT(*) AS n FROM orders WHERE merchant_id = ? AND phone = ? AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 MINUTE)', [s.id, phone]);
    if (Number(recent?.n) > 0) return fail('We just received an order from this number. Please wait a minute before ordering again.');
    const code = str(fd, 'code', 30);
    token = randomBytes(16).toString('hex');
    await tx(async (c) => {
      const lines: { pid: number; vid: number; name: string; variant: string; price: number; qty: number; img: string | null }[] = [];
      for (const it of items) {
        const [r] = await c.query<RowDataPacket[]>(`SELECT v.id, v.title, v.price, v.stock, p.id AS pid, p.name, p.track_stock, (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY sort, id LIMIT 1) AS img
          FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? AND p.merchant_id = ? AND p.status = 'active' FOR UPDATE`, [it.v, s.id]);
        const v = r[0];
        if (!v) throw new Error('USER:A product in your cart is no longer available. Please check your cart.');
        const qty = Math.min(999, Math.round(it.q));
        if (v.track_stock && v.stock < qty) throw new Error(`USER:Only ${Math.max(0, v.stock)} left of ${v.name}${v.title !== 'Default' ? ' (' + v.title + ')' : ''}. Please update your cart.`);
        lines.push({ pid: v.pid, vid: v.id, name: v.name, variant: v.title, price: v.price, qty, img: v.img });
      }
      const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
      if (co.minOrder && subtotal < co.minOrder) throw new Error('USER:The minimum order is ' + rs(co.minOrder) + '.');
      const d = await discountFor(s.id, code, subtotal);
      if (code && d.error) throw new Error('USER:' + d.error);
      const shipping = await shippingFor(s.id, city, subtotal, s.settings.delivery.freeOver);
      const total = subtotal + shipping - d.amount;
      if (method === 'cod' && pay.codLimit && total > pay.codLimit) throw new Error('USER:Cash on Delivery is available up to ' + rs(pay.codLimit) + '. Please choose another payment method.');
      const [cr] = await c.query<RowDataPacket[]>('SELECT id FROM customers WHERE merchant_id = ? AND phone = ?', [s.id, phone]);
      let cid = cr[0]?.id as number | undefined;
      if (!cid) { const [ins] = await c.query<ResultSetHeader>('INSERT INTO customers (merchant_id, name, phone, email, city, address) VALUES (?, ?, ?, ?, ?, ?)', [s.id, name, phone, email, city, address]); cid = ins.insertId; }
      else await c.query("UPDATE customers SET name = ?, address = ?, city = ?, email = IF(? <> '', ?, email) WHERE id = ?", [name, address, city, email, email, cid]);
      await c.query('SELECT id FROM merchants WHERE id = ? FOR UPDATE', [s.id]);
      const [mx] = await c.query<RowDataPacket[]>('SELECT COALESCE(MAX(number), 1000) AS n FROM orders WHERE merchant_id = ?', [s.id]);
      const [o] = await c.query<ResultSetHeader>(
        `INSERT INTO orders (merchant_id, number, public_token, customer_id, name, phone, email, address, city, landmark, customer_note, subtotal, shipping, discount, total, discount_code, payment_method, payment_status, payment_tid, payment_proof, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Store')`,
        [s.id, Number(mx[0].n) + 1, token, cid, name, phone, email, address, city, co.landmark ? landmark : '', note, subtotal, shipping, d.amount, total, d.code, method, method === 'cod' ? 'unpaid' : 'awaiting', tid, proofUrl]);
      for (const l of lines) {
        await c.query('INSERT INTO order_items (order_id, product_id, variant_id, name, variant, price, qty, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [o.insertId, l.pid, l.vid, l.name, l.variant, l.price, l.qty, l.img]);
        await c.query('UPDATE product_variants v JOIN products p ON p.id = v.product_id SET v.stock = v.stock - ? WHERE v.id = ? AND p.track_stock = 1', [l.qty, l.vid]);
      }
      if (d.code) await c.query('UPDATE discounts SET uses = uses + 1 WHERE merchant_id = ? AND code = ?', [s.id, d.code]);
      await c.query('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)', [o.insertId, 'pending', 'Order placed on the store']);
    });
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    if (m.startsWith('USER:')) return fail(m.slice(5));
    if (m === 'closed') return fail('This store isn’t taking orders right now.');
    console.error(e);
    return fail('We couldn’t place your order. Please try again.');
  }
  redirect('/orders/' + token);
}

/* ---------- Reviews ---------- */
export async function submitReviewAction(_: Res, fd: FormData): Promise<Res> {
  try {
    const s = await store();
    const rs_ = s.settings.reviews;
    if (!rs_.enabled) return fail('Reviews are turned off.');
    if (str(fd, 'website')) return fail('Please try again.');
    const pid = Number(fd.get('product_id')) || 0, rating = Math.round(Number(fd.get('rating')));
    const name = str(fd, 'name', 80), body = str(fd, 'body', 2000), phone = normalizePhone(str(fd, 'phone', 20));
    if (!(rating >= 1 && rating <= 5)) return fail('Choose a star rating.');
    if (name.length < 2) return fail('Enter your name.');
    if (!phone) return fail('Enter the mobile number you ordered with.');
    const p = await one<{ id: number }>("SELECT id FROM products WHERE id = ? AND merchant_id = ? AND status = 'active'", [pid, s.id]);
    if (!p) return fail('Product not found.');
    const order = await one<{ id: number; city: string }>("SELECT o.id, o.city FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.merchant_id = ? AND o.phone = ? AND oi.product_id = ? AND o.status = 'delivered' ORDER BY o.created_at DESC LIMIT 1", [s.id, phone, pid]);
    if (rs_.onlyBuyers && !order) return fail('Only customers who received this product can review it. Use the number you ordered with.');
    if (await one('SELECT id FROM reviews WHERE merchant_id = ? AND product_id = ? AND (order_id = ? OR (name = ? AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)))', [s.id, pid, order?.id || 0, name])) return fail('You’ve already reviewed this product. Thank you!');
    const approved = rs_.autoApprove && rating >= 4;
    await exec('INSERT INTO reviews (merchant_id, product_id, order_id, name, city, rating, body, status, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [s.id, pid, order?.id || null, name, order?.city || '', rating, body, approved ? 'approved' : 'pending', 'store']);
    return ok(approved ? 'Thank you! Your review is live.' : 'Thank you! Your review will appear after the store checks it.');
  } catch { return fail('We couldn’t send your review. Please try again.'); }
}

/* ---------- Contact form ---------- */
export async function sendMessageAction(_: Res, fd: FormData): Promise<Res> {
  try {
    const s = await store();
    if (str(fd, 'website')) return ok('Thanks! We’ll get back to you soon.');
    const f = s.settings.contact.fields;
    const name = str(fd, 'name', 100), email = str(fd, 'email', 190), rawPhone = str(fd, 'phone', 20), subject = str(fd, 'subject', 150), message = str(fd, 'message', 3000);
    const phone = rawPhone ? normalizePhone(rawPhone) : '';
    if (name.length < 2) return fail('Enter your name.');
    if (f.email.required && !email) return fail('Enter your email.');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Enter a valid email.');
    if (f.phone.required && !rawPhone) return fail('Enter your phone number.');
    if (rawPhone && !phone) return fail('Enter a valid mobile number, e.g. 0300 1234567.');
    if (f.subject.required && !subject) return fail('Enter a subject.');
    if (message.length < 5) return fail('Write your message.');
    const ip = await ipOf();
    const n = await one<{ n: number }>('SELECT COUNT(*) AS n FROM contact_messages WHERE merchant_id = ? AND ip = ? AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR)', [s.id, ip]);
    if (Number(n?.n) >= 5) return fail('You’ve sent several messages. Please message us on WhatsApp instead.');
    await exec('INSERT INTO contact_messages (merchant_id, name, email, phone, subject, message, ip) VALUES (?, ?, ?, ?, ?, ?, ?)', [s.id, name, email, phone, subject, message, ip.slice(0, 64)]);
    return ok('Thanks, ' + name.split(' ')[0] + '! We’ll get back to you soon.');
  } catch { return fail('We couldn’t send your message. Please try again.'); }
}

/* ---------- Order tracking ---------- */
export async function trackOrderAction(_: Res, fd: FormData): Promise<Res> {
  let token = '';
  try {
    const s = await store();
    const num = Number(str(fd, 'number', 12).replace(/\D/g, '')), phone = normalizePhone(str(fd, 'phone', 20));
    if (!num || !phone) return fail('Enter your order number and the mobile number you ordered with.');
    const o = await one<{ public_token: string | null; id: number }>('SELECT id, public_token FROM orders WHERE merchant_id = ? AND number = ? AND phone = ?', [s.id, num, phone]);
    if (!o) return fail('We couldn’t find that order. Check the number and phone.');
    token = o.public_token || randomBytes(16).toString('hex');
    if (!o.public_token) await exec('UPDATE orders SET public_token = ? WHERE id = ?', [token, o.id]);
  } catch { return fail('Please try again.'); }
  redirect('/orders/' + token);
}
