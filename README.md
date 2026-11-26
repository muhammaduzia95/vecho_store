# Vecho storefront (*.vecho.pk and merchants' own domains)

One Next.js app serves every merchant store. The store is chosen by the address:
`name.vecho.pk` → `merchants.store_slug`, any other domain → `merchants.custom_domain`.
It reads the same MySQL database the dashboard (app.vecho.pk) writes to.

## Pages
- Home: scrolling messages (marquee), hero, categories, best sellers, new arrivals, social videos (Instagram/TikTok/YouTube), customer reviews, trust strip. Turned on/off and reordered in Dashboard → Store design.
- `/collections/all`, `/collections/sale`, `/collections/{category}`: search, sort, price filter, pages.
- `/products/{slug}`: sticky photo + video gallery, short description under the price, tabs for Details (long description), Delivery & returns, Reviews (+ write a review), WhatsApp order button, related products, sticky buy bar on mobile.
- `/cart`, `/checkout`: Cash on Delivery, JazzCash / Easypaisa / bank transfer with TID + screenshot, discount codes, delivery charges by city, COD limit, minimum order.
- `/orders/{token}`: thank-you page with the WhatsApp confirmation button; `/track`.
- `/contact`: form (fields and required fields set in Dashboard → Settings → Contact page) + full-width Google Map.
- `/pages/{slug}`: About and custom pages built from 20 section types (Dashboard → Pages).
- `/policy/shipping|returns|privacy|terms`: tabbed policies with their own SEO-friendly addresses.
- `sitemap.xml`, `robots.txt`, product structured data and meta tags per store.

## Run locally
```
cp .env.example .env     # DATABASE_URL, APP_SECRET
npm install
npm run dev              # open http://YOURSLUG.localhost:3003
```

## Deploy
Vercel project with domain `*.vecho.pk` (see DEPLOY-VERCEL.md). Env vars: `.env.example`.
