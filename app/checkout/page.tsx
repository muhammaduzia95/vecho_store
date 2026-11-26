import type { Metadata } from 'next';
import { needStore } from '@/lib/page';
import CheckoutForm from '@/components/CheckoutForm';
import { CITIES } from '@/lib/format';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false } };
export default async function Checkout() {
  const s = await needStore();
  const p = s.settings.payments, co = s.settings.checkout;
  const methods = [
    p.cod ? { k: 'cod', label: 'Cash on Delivery', sub: 'Pay the rider when your order arrives' } : null,
    p.jazzcash.on ? { k: 'jazzcash', label: 'JazzCash', sub: 'Send to ' + p.jazzcash.number + ' (' + p.jazzcash.title + ')', acct: [['JazzCash number', p.jazzcash.number], ['Account title', p.jazzcash.title]] } : null,
    p.easypaisa.on ? { k: 'easypaisa', label: 'Easypaisa', sub: 'Send to ' + p.easypaisa.number + ' (' + p.easypaisa.title + ')', acct: [['Easypaisa number', p.easypaisa.number], ['Account title', p.easypaisa.title]] } : null,
    p.bank.on ? { k: 'bank', label: 'Bank transfer', sub: p.bank.bank, acct: [['Bank', p.bank.bank], ['Account title', p.bank.title], ['Account / IBAN', p.bank.iban]] } : null,
  ].filter(Boolean) as { k: string; label: string; sub: string; acct?: string[][] }[];
  return <div className="wrap"><CheckoutForm methods={methods} note={p.note} codLimit={p.codLimit} cfg={{ email: co.requireEmail, landmark: co.landmark, notes: co.notes, minOrder: co.minOrder }} cities={CITIES} /></div>;
}
