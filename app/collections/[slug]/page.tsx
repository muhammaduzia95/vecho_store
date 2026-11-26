import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { needStore } from '@/lib/page';
import { categories, countProducts, productCards } from '@/lib/store';
import { Grid } from '@/components/ui';
import SortSelect from '@/components/SortSelect';

type P = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };
const PER = 24;

async function resolve(slug: string, mid: number) {
  if (slug === 'all') return { title: 'All products', description: '', categoryId: undefined, source: undefined };
  if (slug === 'sale') return { title: 'Sale', description: 'Products on sale', categoryId: undefined, source: 'sale' };
  const c = (await categories(mid)).find((x) => x.slug === slug);
  return c ? { title: c.name, description: c.description, categoryId: c.id, source: undefined } : null;
}
export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const s = await needStore();
  const c = await resolve((await params).slug, s.id);
  const q = (await searchParams).q;
  return c ? { title: q ? `Search: ${q}` : c.title, description: c.description || `Shop ${c.title.toLowerCase()} at ${s.name}. Cash on Delivery all over Pakistan.`, alternates: { canonical: '/collections/' + (await params).slug } } : {};
}

export default async function Collection({ params, searchParams }: P) {
  const s = await needStore();
  const slug = (await params).slug, sp = await searchParams;
  const c = await resolve(slug, s.id);
  if (!c) notFound();
  const q = (sp.q || '').trim().slice(0, 60), sort = ['popular', 'price-asc', 'price-desc'].includes(sp.sort || '') ? sp.sort! : 'new';
  const min = Math.max(0, Number(sp.min) || 0), max = Math.max(0, Number(sp.max) || 0), page = Math.max(1, Number(sp.page) || 1);
  const opts = { categoryId: c.categoryId, source: c.source, q, min, max };
  const [items, total, cats] = await Promise.all([productCards(s.id, { ...opts, sort, limit: PER, offset: (page - 1) * PER }), countProducts(s.id, opts), categories(s.id)]);
  const pages = Math.max(1, Math.ceil(total / PER));
  const qs = (o: Record<string, string | number | undefined>) => { const u = new URLSearchParams(); Object.entries({ q, sort: sort === 'new' ? '' : sort, min: min || '', max: max || '', ...o }).forEach(([k, v]) => { if (v) u.set(k, String(v)); }); const x = u.toString(); return x ? '?' + x : ''; };
  return (
    <div className="wrap">
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Home</Link><span>/</span><span>{c.title}</span></nav>
      <div className="coll-head"><h1>{q ? `Results for “${q}”` : c.title}</h1>{c.description && !q ? <p className="muted" style={{ marginTop: 6 }}>{c.description}</p> : null}</div>
      <div className="coll-layout">
        <aside className="filters" aria-label="Filters">
          <div><h3>Categories</h3><div className="foot-links" style={{ gap: 8 }}>
            <Link href={'/collections/all' + qs({ page: '' })} aria-current={slug === 'all' ? 'page' : undefined} style={{ fontWeight: slug === 'all' ? 700 : 400, textDecoration: 'none' }}>All products</Link>
            {cats.filter((x) => Number(x.n) > 0).map((x) => <Link key={x.id} href={'/collections/' + x.slug + qs({ page: '' })} style={{ fontWeight: slug === x.slug ? 700 : 400, textDecoration: 'none' }}>{x.name} <span className="muted">({Number(x.n)})</span></Link>)}
            <Link href={'/collections/sale' + qs({ page: '' })} style={{ fontWeight: slug === 'sale' ? 700 : 400, textDecoration: 'none', color: 'var(--danger)' }}>Sale</Link>
          </div></div>
          <form method="get"><h3>Price (Rs)</h3>{q ? <input type="hidden" name="q" value={q} /> : null}{sort !== 'new' ? <input type="hidden" name="sort" value={sort} /> : null}
            <div className="price-range"><input name="min" type="number" min={0} placeholder="Min" defaultValue={min || ''} aria-label="Minimum price" /><input name="max" type="number" min={0} placeholder="Max" defaultValue={max || ''} aria-label="Maximum price" /></div>
            <button className="btn btn-outline btn-block" style={{ marginTop: 10, minHeight: 40 }}>Apply</button></form>
        </aside>
        <div>
          <form className="toolbar" method="get">{q ? <input type="hidden" name="q" value={q} /> : null}{min ? <input type="hidden" name="min" value={min} /> : null}{max ? <input type="hidden" name="max" value={max} /> : null}
            <span className="muted">{total} product{total === 1 ? '' : 's'}</span><SortSelect value={sort} /></form>
          {items.length ? <Grid items={items} low={s.settings.notifications.lowStockAt} /> : <div className="empty"><h2>No products found</h2><p>Try a different search or category.</p><Link className="btn btn-primary" href="/collections/all">See all products</Link></div>}
          {pages > 1 ? <nav className="toolbar" style={{ justifyContent: 'center', marginTop: 32 }} aria-label="Pages">
            {page > 1 ? <Link className="btn btn-outline" href={'/collections/' + slug + qs({ page: page - 1 })}>Previous</Link> : null}<span className="muted">Page {page} of {pages}</span>
            {page < pages ? <Link className="btn btn-outline" href={'/collections/' + slug + qs({ page: page + 1 })}>Next</Link> : null}</nav> : null}
        </div>
      </div>
    </div>
  );
}
