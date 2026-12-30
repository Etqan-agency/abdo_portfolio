#!/usr/bin/env node
// Builds the search-engine pages from content.json, index.html and blog.html:
//   /            Arabic home          /en/            English home
//   /blog/       Arabic articles      /en/blog/       English articles
//   sitemap.xml  with hreflang pairs
// The sources are never edited, so they can be replaced freely.
// Usage: node build-seo.mjs --src <dir with sources> --out <web root>
import fs from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const SRC = path.resolve(arg('src', '.'));
const OUT = path.resolve(arg('out', '_site'));
if (SRC === OUT) { console.error('--out must differ from --src'); process.exit(1); }
const SITE = 'https://abdullah-basyoni.com';
const LANGS = ['ar', 'en'];
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const warn = m => console.log('::warning::SEO build: ' + m);

const content = JSON.parse(read('content.json'));
const indexSrc = read('index.html');
const blogSrc = read('blog.html');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const rootRel = u => !u || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(u) ? u : '/' + u;
const absolute = u => !u ? '' : /^https?:/i.test(u) ? u : SITE + rootRel(u);
const prefix = l => l === 'en' ? '/en' : '';

const META = {
  ar: {
    title: 'عبدالله بسيوني | التسويق الرقمي واستراتيجية المحتوى',
    desc: 'عبدالله بسيوني، أخصائي تسويق رقمي. أساعد أصحاب الأعمال والفرق على تشخيص التحديات التسويقية وتحويلها إلى قرارات واضحة وخطوات عملية.',
    job: 'أخصائي تسويق رقمي', site: 'عبدالله بسيوني', locale: 'ar_EG',
    blogTitle: 'المدونة | عبدالله بسيوني',
    blogDesc: 'مقالات وأدلة عملية في استراتيجية التسويق والمحتوى والنمو من واقع العمل مع العلامات التجارية.'
  },
  en: {
    title: 'Abdullah Basyoni | Digital Marketing & Content Strategy',
    desc: 'Abdullah Basyoni, Digital Marketing Specialist. I help business owners and teams diagnose marketing challenges and turn them into clear decisions and practical steps.',
    job: 'Digital Marketing Specialist', site: 'Abdullah Basyoni', locale: 'en_US',
    blogTitle: 'Blog | Abdullah Basyoni',
    blogDesc: 'Practical notes, frameworks and guides on marketing strategy, content systems and growth by Abdullah Basyoni.'
  }
};
const UI = {
  ar: { work: 'الأعمال', services: 'الخدمات', method: 'المنهجية', blog: 'المدونة', contact: 'تواصل', talk: 'لنتحدث', other: 'English', home: 'الرئيسية',
    h1: 'مقالات في الاستراتيجية والمحتوى والنمو', sub: 'أدلة عملية وأنظمة تسويق من واقع العمل مع العلامات التجارية في السوق العربي.',
    all: 'الكل', search: 'ابحث في المقالات...', read: 'اقرأ المقال ←', min: 'دقائق قراءة', empty: 'لا توجد مقالات مطابقة.', none: 'المقالات قريبًا.',
    copy: 'نسخ الرابط', copied: 'تم النسخ', back: '→ كل المقالات', related: 'مقالات ذات صلة',
    cta: 'محتاج نظام تسويق أوضح لبراندك؟', ctaSub: 'ابعتلي التحدي الحالي عندك وهرد عليك بخطوات عملية واضحة.', ctaBtn: 'لنتحدث ↗', foot: '© 2026 عبدالله بسيوني', theme: 'تبديل المظهر', menu: 'القائمة' },
  en: { work: 'Work', services: 'Services', method: 'Method', blog: 'Blog', contact: 'Contact', talk: "Let's talk", other: 'العربية', home: 'Home',
    h1: 'Notes on Strategy, Content & Growth', sub: 'Practical guides and marketing systems from real client work across MENA markets.',
    all: 'All', search: 'Search articles...', read: 'Read article →', min: 'min read', empty: 'No matching articles found.', none: 'Articles coming soon.',
    copy: 'Copy link', copied: 'Copied', back: '← All articles', related: 'Related articles',
    cta: 'Need a clearer marketing system for your brand?', ctaSub: "Send me your current challenge and I'll reply with practical next steps.", ctaBtn: "Let's talk ↗", foot: '© 2026 Abdullah Basyoni', theme: 'Toggle theme', menu: 'Menu' }
};

/* ---------------- posts ---------------- */
const now = Date.now();
const has = (p, l) => !!(p['title_' + l] && p['body_' + l]);
const posts = (Array.isArray(content.POSTS) ? content.POSTS : [])
  .filter(p => /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(p.slug || ''))
  .filter(p => p.status !== 'draft' && !(p.status === 'scheduled' && p.published_at && new Date(p.published_at).getTime() > now))
  .filter(p => LANGS.some(l => has(p, l)))
  .sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));
const inLang = l => posts.filter(p => has(p, l));
const postPath = (p, l) => `${prefix(l)}/blog/${p.slug}/`;
const postUrl = (p, l) => SITE + encodeURI(postPath(p, l));

/* Same Markdown rules as blog.html, with site-root asset paths. */
function renderMd(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  let out = '', inUl = false, inOl = false, inCode = false, buf = [];
  const close = () => { if (inUl) { out += '</ul>'; inUl = false; } if (inOl) { out += '</ol>'; inOl = false; } };
  const safe = u => /^\s*(javascript|data|vbscript):/i.test(u) ? '#' : rootRel(u);
  const inline = s => esc(s)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, a, u) => `<img loading="lazy" src="${safe(u)}" alt="${a}">`)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => /^(\/|#)|abdullah-basyoni\.com/.test(u) ? `<a href="${safe(u)}">${t}</a>` : `<a href="${safe(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  for (const raw of lines) {
    const l = raw.trim();
    if (l.startsWith('```')) { close(); if (inCode) { out += `<pre><code>${esc(buf.join('\n'))}</code></pre>`; buf = []; } inCode = !inCode; continue; }
    if (inCode) { buf.push(raw); continue; }
    if (!l) { close(); continue; }
    if (l.startsWith('### ')) { close(); out += `<h3>${inline(l.slice(4))}</h3>`; continue; }
    if (l.startsWith('## ')) { close(); out += `<h2>${inline(l.slice(3))}</h2>`; continue; }
    if (l.startsWith('> ')) { close(); out += `<blockquote>${inline(l.slice(2))}</blockquote>`; continue; }
    const ul = /^[-*]\s+/.test(l), ol = /^\d+\.\s+/.test(l);
    if (ul || ol) {
      if (ul && inOl) { out += '</ol>'; inOl = false; }
      if (ol && inUl) { out += '</ul>'; inUl = false; }
      if (ul && !inUl) { out += '<ul>'; inUl = true; }
      if (ol && !inOl) { out += '<ol>'; inOl = true; }
      out += `<li>${inline(l.replace(ul ? /^[-*]\s+/ : /^\d+\.\s+/, ''))}</li>`; continue;
    }
    close(); out += `<p>${inline(l)}</p>`;
  }
  close();
  return out;
}

/* ---------------- article pages ---------------- */
const blogCss = ([...blogSrc.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n'))
  .replace(/url\((["']?)assets\//g, 'url($1/assets/');
if (!blogCss) warn('no <style> found in blog.html');
const fontLink = (blogSrc.match(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/) || [''])[0];
const C = content.CONTACT || {};
const person = l => ({ '@type': 'Person', name: META[l].site, alternateName: META[l === 'ar' ? 'en' : 'ar'].site, url: SITE + prefix(l) + '/' });
const fmtDate = (iso, l) => { const d = new Date(iso); return !iso || Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(l === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const minutes = t => Math.max(1, Math.round(String(t || '').trim().split(/\s+/).filter(Boolean).length / 180));
const cover = (p, l) => rootRel(p['cover_' + l] || p.cover || p.cover_en || p.cover_ar || '');
const alternates = map => map.ar && map.en
  ? `<link rel="alternate" hreflang="ar" href="${esc(map.ar)}">\n<link rel="alternate" hreflang="en" href="${esc(map.en)}">\n<link rel="alternate" hreflang="x-default" href="${esc(map.ar)}">`
  : '';

function page({ l, title, desc, canonical, alt, image, type, noindex, jsonld, main, otherHref }) {
  const u = UI[l], home = prefix(l) + '/', blog = prefix(l) + '/blog/';
  const cv = rootRel(content.DATA?.cv?.[l] || `assets/Abdullah-Basyoni-CV-${l.toUpperCase()}.pdf`);
  const links = ['work', 'services', 'method', 'contact'].map(k => `<a class="nl" href="${home}#${k}">${esc(u[k])}</a>`).join('');
  return `<!doctype html>
<html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}" translate="no">
<head>
<meta charset="utf-8">
<meta name="google" content="notranslate">
<meta name="viewport" content="width=device-width,initial-scale=1">
<script>try{document.documentElement.dataset.theme=localStorage.getItem('ab-theme')||'dark'}catch(e){}</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large'}">
<link rel="canonical" href="${esc(canonical)}">
${noindex ? '' : alternates(alt)}
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${esc(META[l].site)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:locale" content="${META[l].locale}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="theme-color" content="#0A0F18">
<link rel="icon" type="image/png" href="/assets/favicon.png">
<link rel="apple-touch-icon" href="/assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${fontLink}
<style>${blogCss}
.post-card,.feat-card,.rel-card{text-decoration:none;color:inherit}
.post-card[hidden],.feat-card[hidden]{display:none}
a.lang-toggle{text-decoration:none}
a.art-btn{display:inline-flex;align-items:center;text-decoration:none}
</style>
${jsonld.map(ld).join('\n')}
</head>
<body>
<div class="read-bar" id="readBar" aria-hidden="true"></div>
<nav class="nav" aria-label="Main">
  <div class="pill nav-main">
    <a class="mark" href="${home}" aria-label="${esc(META[l].site)}"><img src="/assets/logo-light.png" alt="" width="20" height="20"></a>
    ${links}
    <a class="nl is-active" href="${blog}">${esc(u.blog)}</a>
    <a class="nl lang-toggle" href="${esc(otherHref)}" data-lang="${l === 'ar' ? 'en' : 'ar'}">${esc(u.other)}</a>
    <a class="nav-cv" href="${esc(cv)}" download>CV ↓</a>
    <a class="nav-cta" href="${home}#contact">${esc(u.talk)}</a>
  </div>
  <div class="nav-m">
    <span class="pill" style="padding:4px"><a class="mark" href="${home}" aria-label="${esc(META[l].site)}"><img src="/assets/logo-light.png" alt="" width="20" height="20"></a></span>
    <button class="menu-btn" id="menuBtn" type="button" aria-expanded="false" aria-controls="menu" aria-label="${esc(u.menu)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  </div>
</nav>
<div class="menu" id="menu" hidden>
  ${['work', 'services', 'method', 'contact'].map(k => `<a href="${home}#${k}">${esc(u[k])}</a>`).join('')}
  <a href="${blog}">${esc(u.blog)}</a>
  <a class="m-link lang-toggle" href="${esc(otherHref)}" data-lang="${l === 'ar' ? 'en' : 'ar'}">${esc(u.other)}</a>
  <div class="menu-actions">
    <button class="menu-pill" type="button" data-theme-btn>${esc(u.theme)}</button>
    <a class="menu-pill" href="${esc(cv)}" download>CV ↓</a>
    <a class="menu-pill primary" href="${home}#contact">${esc(u.talk)}</a>
  </div>
</div>
<main class="wrap">
${main}
</main>
<footer class="sig-foot">
  <span>${esc(u.foot)}</span>
  <a class="sf-mark" href="${home}" aria-label="${esc(META[l].site)}"><img src="/assets/logo-light.png" alt="" width="22" height="22"></a>
  <span lang="ar">حاول كمان مرة</span>
</footer>
<button class="theme-float" type="button" data-theme-btn aria-label="${esc(u.theme)}" title="${esc(u.theme)}">☀</button>
${C.whatsapp ? `<a class="wa-float" href="https://wa.me/${esc(C.whatsapp)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15L2 22l5.1-1.3A10 10 0 1 0 12 2Zm5 13.9c-.2.6-1.2 1.2-1.700 1.200-.500.100-1 .2-3.300-.7-2.800-1.200-4.600-4-4.700-4.200-.1-.2-1.100-1.500-1.100-2.900s.700-2 1-2.300c.2-.3.500-.3.700-.3h.5c.2 0 .4 0 .6.500l.9 2.100c.1.200.1.400 0 .5l-.4.600-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.300 1.700 2.100 1.200 1.100 2.100 1.400 2.400 1.500.3.100.5.100.7-.1l1-1.200c.2-.3.4-.2.700-.1l2 .9c.3.200.5.300.600.400.1.200.1.800-.1 1.400Z"/></svg></a>` : ''}
<script>
(()=>{const d=document,q=s=>[...d.querySelectorAll(s)],root=d.documentElement;
const icon=()=>q('.theme-float').forEach(b=>b.textContent=root.dataset.theme==='light'?'☾':'☀');icon();
q('[data-theme-btn]').forEach(b=>b.onclick=()=>{root.dataset.theme=root.dataset.theme==='light'?'dark':'light';try{localStorage.setItem('ab-theme',root.dataset.theme)}catch(e){}icon()});
q('[data-lang]').forEach(a=>a.addEventListener('click',()=>{try{localStorage.setItem('ab-lang',a.dataset.lang)}catch(e){}}));
const m=d.getElementById('menu'),mb=d.getElementById('menuBtn');mb.onclick=()=>{m.hidden=!m.hidden;mb.setAttribute('aria-expanded',!m.hidden)};
const c=d.getElementById('copyPostBtn');if(c)c.onclick=async()=>{const t=c.textContent;try{await navigator.clipboard.writeText(location.href);c.textContent=c.dataset.done;setTimeout(()=>c.textContent=t,1600)}catch(e){}};
addEventListener('scroll',()=>{const max=Math.max(1,root.scrollHeight-innerHeight);d.getElementById('readBar').style.transform='scaleX('+Math.min(1,scrollY/max)+')'},{passive:true});
const s=d.getElementById('searchInput');let tag='';const filter=()=>{const v=(s?.value||'').trim().toLowerCase();let n=0;q('[data-tags]').forEach(el=>{const ok=(!tag||el.dataset.tags.split('|').includes(tag))&&el.textContent.toLowerCase().includes(v);el.hidden=!ok;n+=ok});const e=d.getElementById('emptyState');if(e)e.hidden=n>0};
s?.addEventListener('input',filter);q('.tag-btn').forEach(b=>b.onclick=()=>{tag=b.dataset.tag;q('.tag-btn').forEach(x=>x.setAttribute('aria-pressed',x===b));filter()});
})();
</script>
</body>
</html>
`;
}

const ctaBlock = l => `<section class="blog-cta"><div><h3>${esc(UI[l].cta)}</h3><p>${esc(UI[l].ctaSub)}</p></div><a class="blog-cta-btn" href="${prefix(l)}/#contact">${esc(UI[l].ctaBtn)}</a></section>`;
const meta = (p, l) => `<span>${esc((p.tags || [])[0] || UI[l].blog)}</span><span class="dim">· ${esc(fmtDate(p.published_at, l))} · ${minutes(p['body_' + l])} ${esc(UI[l].min)}</span>`;
const card = (p, l, cls) => {
  const img = cover(p, l), title = p['title_' + l];
  const media = img ? `<img loading="lazy" src="${esc(img)}" alt="${esc(title)}">` : '';
  return `<a class="${cls}-card" href="${esc(postPath(p, l))}" data-tags="${esc((p.tags || []).join('|'))}">
<div class="${cls === 'feat' ? 'feat-media' : 'post-cover'}">${media}</div>
<div class="${cls}-body"><div class="post-meta">${meta(p, l)}</div><h2 class="post-title">${esc(title)}</h2><p class="post-exc">${esc(p['excerpt_' + l] || '')}</p><span class="post-read">${esc(UI[l].read)}</span></div></a>`;
};

function articlePage(p, l) {
  const u = UI[l], other = l === 'ar' ? 'en' : 'ar';
  const title = p['title_' + l], desc = p['meta_desc_' + l] || p['excerpt_' + l] || '';
  const own = postUrl(p, l);
  const canonical = /^https:\/\//.test(p.canonical || '') && !p.canonical.includes('#') && !/blog\.html/.test(p.canonical) ? p.canonical : own;
  const img = cover(p, l);
  const image = absolute(p['og_image_' + l] || p.og_image || img || 'assets/og-image.jpg');
  const rest = inLang(l).filter(x => x.slug !== p.slug);
  const shares = x => (x.tags || []).some(t => (p.tags || []).includes(t));
  const related = [...rest.filter(shares), ...rest.filter(x => !shares(x))].slice(0, 3);
  const main = `<article class="reader">
<div class="art-head">
<nav class="crumb" aria-label="Breadcrumb"><a href="${prefix(l)}/">${esc(u.home)}</a><span>/</span><a href="${prefix(l)}/blog/">${esc(u.blog)}</a><span>/</span><span aria-current="page">${esc(title)}</span></nav>
<div class="post-meta">${meta(p, l)}</div>
<h1>${esc(title)}</h1>
<p class="art-lead">${esc(p['excerpt_' + l] || '')}</p>
<div class="art-bar"><div class="art-tags">${(p.tags || []).map(t => `<span>${esc(t)}</span>`).join('')}</div>
<div class="art-actions"><button type="button" class="art-btn" id="copyPostBtn" data-done="${esc(u.copied)}">${esc(u.copy)}</button><a class="art-btn" href="${prefix(l)}/blog/">${esc(u.back)}</a></div></div>
</div>
${img ? `<div class="art-cover"><img src="${esc(img)}" alt="${esc(title)}" fetchpriority="high"></div>` : ''}
<div class="prose">${renderMd(p['body_' + l])}</div>
${related.length ? `<section class="related"><h2>${esc(u.related)}</h2><div class="rel-grid">${related.map(r => `<a class="rel-card" href="${esc(postPath(r, l))}"><time>${esc(fmtDate(r.published_at, l))}</time><h3>${esc(r['title_' + l])}</h3></a>`).join('')}</div></section>` : ''}
${ctaBlock(l)}
</article>`;
  return page({
    l, main, canonical, image, desc, type: 'article', noindex: !!p.noindex,
    title: `${p['meta_title_' + l] || title} | ${META[l].site}`,
    alt: has(p, 'ar') && has(p, 'en') ? { ar: postUrl(p, 'ar'), en: postUrl(p, 'en') } : {},
    otherHref: has(p, other) ? postPath(p, other) : prefix(other) + '/blog/',
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: title, description: desc, image: [image], inLanguage: l,
        url: own, mainEntityOfPage: canonical, datePublished: p.published_at || undefined, dateModified: p.updated_at || p.published_at || undefined,
        keywords: (p.tags || []).join(', '), author: person(l), publisher: person(l) },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: u.home, item: SITE + prefix(l) + '/' },
        { '@type': 'ListItem', position: 2, name: u.blog, item: SITE + prefix(l) + '/blog/' },
        { '@type': 'ListItem', position: 3, name: title, item: own }] }
    ]
  });
}

function listPage(l) {
  const u = UI[l], list = inLang(l), other = l === 'ar' ? 'en' : 'ar';
  const tags = [...new Set(list.flatMap(p => p.tags || []))];
  const url = x => SITE + prefix(x) + '/blog/';
  const main = `<div class="index-view">
<nav class="crumb" aria-label="Breadcrumb"><a href="${prefix(l)}/">${esc(u.home)}</a><span>/</span><span aria-current="page">${esc(u.blog)}</span></nav>
<header class="blog-hero"><h1>${esc(u.h1)}</h1><p>${esc(u.sub)}</p></header>
${list.length ? `<div class="blog-controls"><div class="tag-bar" role="group"><button type="button" class="tag-btn" data-tag="" aria-pressed="true">${esc(u.all)}</button>${tags.map(t => `<button type="button" class="tag-btn" data-tag="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}</div><div class="search-box"><input type="search" id="searchInput" placeholder="${esc(u.search)}" aria-label="${esc(u.search)}"></div></div>` : ''}
${list.length > 1 ? card(list[0], l, 'feat') : ''}
<div class="post-grid">${list.slice(list.length > 1 ? 1 : 0).map(p => card(p, l, 'post')).join('')}</div>
<div class="empty-state" id="emptyState"${list.length ? ' hidden' : ''}>${esc(list.length ? u.empty : u.none)}</div>
${ctaBlock(l)}
</div>`;
  return page({
    l, main, type: 'website', title: META[l].blogTitle, desc: META[l].blogDesc, canonical: url(l),
    alt: { ar: url('ar'), en: url('en') }, otherHref: prefix(other) + '/blog/', image: SITE + '/assets/og-image.jpg',
    jsonld: [{ '@context': 'https://schema.org', '@type': 'Blog', name: META[l].blogTitle, url: url(l), inLanguage: l, author: person(l),
      blogPost: list.slice(0, 20).map(p => ({ '@type': 'BlogPosting', headline: p['title_' + l], url: postUrl(p, l), datePublished: p.published_at || undefined })) }]
  });
}

/* ---------------- home pages ---------------- */
function swap(html, find, put, what) {
  const found = typeof find === 'string' ? html.includes(find) : new RegExp(find.source, find.flags.replace('g', '')).test(html);
  if (!found) { warn(`index.html: "${what}" not found`); return html; }
  return html.replace(find, put);
}

function homePage(l) {
  const m = META[l], T = content.T?.[l] || {}, url = SITE + prefix(l) + '/';
  let h = indexSrc;
  h = swap(h, /<html lang="en" dir="ltr"/, `<html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}" data-pagelang="${l}"`, 'html tag');
  h = swap(h, /<title>[\s\S]*?<\/title>/, () => `<title>${esc(m.title)}</title>`, 'title');
  const setMeta = (attr, name, value) => { h = swap(h, new RegExp(`(<meta\\s+${attr}="${name}"\\s+content=")[^"]*(")`), (_, a, b) => a + esc(value) + b, name); };
  setMeta('name', 'description', m.desc);
  setMeta('property', 'og:site_name', m.site);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:title', m.title);
  setMeta('property', 'og:description', m.desc);
  setMeta('property', 'og:locale', m.locale);
  setMeta('property', 'og:locale:alternate', META[l === 'ar' ? 'en' : 'ar'].locale);
  setMeta('name', 'twitter:title', m.title);
  setMeta('name', 'twitter:description', m.desc);
  // Arabic is the default page: a visitor who chose English before goes to /en/.
  const redirect = l === 'ar' ? `\n  <script>try{if(localStorage.getItem('ab-lang')==='en')location.replace('/en/'+location.search+location.hash)}catch(e){}</script>` : '';
  h = swap(h, /<link rel="canonical" href="[^"]*">/, () => `<link rel="canonical" href="${url}">\n  ${alternates({ ar: SITE + '/', en: SITE + '/en/' })}${redirect}`, 'canonical');
  h = swap(h, /(<script\s+type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (all, a, json, b) => {
    try {
      const o = JSON.parse(json);
      Object.assign(o, { name: m.site, alternateName: META[l === 'ar' ? 'en' : 'ar'].site, jobTitle: m.job, url });
      if (o.description) o.description = m.desc;
      return a + JSON.stringify(o).replace(/</g, '\\u003c') + b + '\n  ' + ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: m.site, url, inLanguage: l });
    } catch (e) { warn('JSON-LD: ' + e.message); return all; }
  }, 'JSON-LD');

  // Initial text in the page's language (the same keys the page script fills in).
  h = h.replace(/(<(span|a|p|h1|h2|h3|h4|button|div|dt|dd|li|small|b|strong|em|label)\b[^<>]*\sdata-k="([\w]+)"[^<>]*>)([^<]*)(<\/\2>)/g,
    (all, open, tag, key, old, end) => T[key] ? open + esc(T[key]) + end : all);
  if (T.name1 && T.name2) h = h.replace(/(<h1[^>]*id="heroName"[^>]*>)<span>[^<]*<\/span><span>[^<]*<\/span>/, (_, a) => `${a}<span>${esc(T.name1)}</span><span>${esc(T.name2)}</span>`);

  h = h.replace(/href="blog\.html"/g, `href="${prefix(l)}/blog/"`);

  // Page script: the URL decides the language, and the toggle keeps the URL in step.
  h = swap(h, /(if \(s === 'ar' \|\| s === 'en'\) lang = s; \} catch \(e\) \{ \})/,
    `$1\n    if (document.documentElement.dataset.pagelang) lang = document.documentElement.dataset.pagelang;`, 'language start');
  h = swap(h, /(lang = lang === 'en' \? 'ar' : 'en';\s*try \{ localStorage\.setItem\('ab-lang', lang\); \} catch \(e\) \{ \})/,
    `$1\n      try { history.replaceState(history.state, '', (lang === 'en' ? '/en/' : '/') + location.search + location.hash); } catch (e) { }\n      $$$$('a[href$="/blog/"]').forEach(a => a.setAttribute('href', (lang === 'en' ? '/en' : '') + '/blog/'));`, 'language toggle');

  // Links for readers without JavaScript.
  const latest = inLang(l).filter(p => !p.noindex).slice(0, 12);
  h = swap(h, /<body[^>]*>/, tag => `${tag}\n  <noscript><div dir="${l === 'ar' ? 'rtl' : 'ltr'}"><p>${esc(m.desc)}</p><ul><li><a href="${prefix(l)}/blog/">${esc(UI[l].blog)}</a></li>${latest.map(p => `<li><a href="${esc(postPath(p, l))}">${esc(p['title_' + l])}</a></li>`).join('')}</ul></div></noscript>`, 'body');

  if (l === 'en') { // served from /en/, so paths must start at the site root
    h = swap(h, "const ASSET_BASE = '';", "const ASSET_BASE = '/';", 'ASSET_BASE');
    h = h.replace(/(["'`])assets\//g, '$1/assets/').replace(/url\((["']?)assets\//g, 'url($1/assets/').replace(/(["'])content\.json/g, '$1/content.json');
  }
  return h;
}

/* blog.html keeps working for old links, and sends published ones to their new address. */
function legacyBlog() {
  const slugs = Object.fromEntries(posts.map(p => [p.slug, LANGS.filter(l => has(p, l))]));
  const js = `<script>(()=>{if(location.search)return;const S=${JSON.stringify(slugs).replace(/</g, '\\u003c')};let l='ar';try{l=localStorage.getItem('ab-lang')==='en'?'en':'ar'}catch(e){}const h=decodeURIComponent(location.hash.slice(1));const p=x=>x==='en'?'/en':'';if(!h)location.replace(p(l)+'/blog/');else if(Object.hasOwn(S,h)){const x=S[h].includes(l)?l:S[h][0];location.replace(p(x)+'/blog/'+encodeURIComponent(h)+'/')}})()</script>`;
  return blogSrc.replace(/<meta charset="utf-8">/i, m => `${m}\n  <meta name="robots" content="noindex,follow">\n  <link rel="canonical" href="${SITE}/blog/">\n  ${js}`);
}

function sitemap() {
  const rows = [];
  const add = (map, lastmod) => {
    const links = map.ar && map.en ? ['ar', 'en', 'x-default'].map(h => `<xhtml:link rel="alternate" hreflang="${h}" href="${esc(map[h === 'en' ? 'en' : 'ar'])}"/>`).join('') : '';
    for (const l of LANGS) if (map[l]) rows.push(`  <url><loc>${esc(map[l])}</loc>${lastmod ? `<lastmod>${esc(String(lastmod).slice(0, 10))}</lastmod>` : ''}${links}</url>`);
  };
  add({ ar: SITE + '/', en: SITE + '/en/' });
  add({ ar: SITE + '/blog/', en: SITE + '/en/blog/' }, posts[0]?.published_at);
  for (const p of posts.filter(x => !x.noindex && !x.canonical)) {
    add(Object.fromEntries(LANGS.filter(l => has(p, l)).map(l => [l, postUrl(p, l)])), p.updated_at || p.published_at);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join('\n')}\n</urlset>\n`;
}

/* ---------------- write (everything is rendered first, so a failure writes nothing) ---------------- */
const files = new Map();
files.set('index.html', homePage('ar'));
files.set('en/index.html', homePage('en'));
for (const l of LANGS) {
  files.set(`${l === 'en' ? 'en/' : ''}blog/index.html`, listPage(l));
  for (const p of inLang(l)) files.set(`${l === 'en' ? 'en/' : ''}blog/${p.slug}/index.html`, articlePage(p, l));
}
files.set('blog.html', legacyBlog());
files.set('sitemap.xml', sitemap());

// Only blog/ and en/ are generated folders: clear them so unpublished articles disappear.
for (const d of ['blog', 'en']) fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
for (const [name, body] of files) {
  const f = path.join(OUT, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body);
}
console.log(`SEO build: ${posts.length} published article(s), ${files.size} files written.`);
