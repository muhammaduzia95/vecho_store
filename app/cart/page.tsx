import type { Metadata } from 'next';
import { needStore } from '@/lib/page';
import CartView from '@/components/CartView';

export const metadata: Metadata = { title: 'Your cart', robots: { index: false } };
export default async function Cart() {
  const s = await needStore();
  return <div className="wrap"><div className="coll-head" style={{ paddingTop: 24 }}><h1>Your cart</h1></div><CartView freeOver={s.settings.delivery.freeOver} /></div>;
}
