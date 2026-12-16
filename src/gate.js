// SHOYO — the small pages people see instead of the app: closed, sign in,
// "tap to open" for a guest link, and link used / expired. Self-contained:
// inline styles, the site's own fonts, no data from the database.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

const CSS = `
@font-face{font-family:Zen;src:url(/fonts/zenkaku-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Mincho;src:url(/fonts/shippori-400.woff2) format("woff2");font-display:swap}
@font-face{font-family:Mincho;src:url(/fonts/shippori-jp.woff2) format("woff2");font-display:swap;unicode-range:U+3000-9FFF}
@font-face{font-family:Brush;src:url(/fonts/yuji-jp.woff2) format("woff2");font-display:swap}
*{box-sizing:border-box;margin:0}
html,body{height:100%;overflow:hidden}
body{display:grid;place-items:center;padding:24px;background:#07070a radial-gradient(120% 90% at 50% 0%,#2a1018 0%,#0d0a10 45%,#060608 100%);color:#f4f0e9;font:15px/1.6 Zen,"Hiragino Sans","Yu Gothic",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
body:before{content:"";position:fixed;inset:-20%;background:radial-gradient(40% 30% at 70% 80%,rgb(255 84 112 / .14),transparent 70%),radial-gradient(35% 30% at 20% 30%,rgb(143 216 255 / .08),transparent 70%);pointer-events:none}
main{position:relative;width:min(380px,100%);display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center;animation:in .9s cubic-bezier(.22,.8,.24,1) both}
@keyframes in{from{opacity:0;transform:translateY(10px)}}
.seal{display:grid;place-items:center;width:44px;height:58px;border-radius:5px;background:#e5484d;color:#fff4ee;font:20px/1.05 Brush,"Yuji Syuku",Mincho,serif;box-shadow:inset 0 0 0 2px #e5484d,inset 0 0 0 3.5px rgb(255 255 255 / .55),0 8px 30px rgb(229 72 77 / .35)}
.word{font:13px Mincho,Georgia,serif;letter-spacing:.6em;margin-right:-.6em;color:rgb(244 240 233 / .8)}
.k{font:clamp(64px,18vw,96px)/1 Brush,"Yuji Syuku",Mincho,serif;color:rgb(244 240 233 / .92);text-shadow:0 0 40px rgb(255 84 112 / .25);margin:6px 0 -4px}
h1{font:400 22px/1.3 Mincho,Georgia,serif;letter-spacing:.04em}
p{color:rgb(244 240 233 / .66);font-size:14px}
.card{width:100%;display:flex;flex-direction:column;gap:12px;padding:18px;border-radius:18px;background:rgb(255 255 255 / .05);border:1px solid rgb(255 255 255 / .1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
input{width:100%;height:48px;padding:0 16px;border-radius:12px;border:1px solid rgb(255 255 255 / .16);background:rgb(0 0 0 / .3);color:inherit;font:inherit;font-size:16px;outline:none;transition:border-color .2s}
input:focus{border-color:rgb(255 114 176 / .8)}
button,.btn{display:inline-flex;align-items:center;justify-content:center;width:100%;height:48px;border:0;border-radius:12px;background:#f4f0e9;color:#120d10;font:500 15px Zen,system-ui,sans-serif;letter-spacing:.04em;cursor:pointer;text-decoration:none;transition:transform .15s}
button:active,.btn:active{transform:scale(.98)}
button[aria-busy=true]{opacity:.6;cursor:progress}
.ghost{background:transparent;color:rgb(244 240 233 / .6);height:auto;font-size:13px;text-decoration:none}
.err{color:#ff8a8f;font-size:13px}
.small{font-size:12px;color:rgb(244 240 233 / .42)}
@media (prefers-reduced-motion:reduce){main{animation:none}}`;

function html({ kanji, title, text = '', body = '', status = 200, headers = {} }) {
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#07070a">
<title>SHOYO 翔陽</title><link rel="icon" href="/icons/icon-32.png" sizes="32x32"><style>${CSS}</style></head>
<body><main>
<span class="seal" lang="ja" aria-hidden="true">翔<br>陽</span><span class="word">SHOYO</span>
<div class="k" lang="ja" aria-hidden="true">${kanji}</div>
<h1>${esc(title)}</h1>${text ? `<p>${text}</p>` : ''}${body}
</main></body></html>`;
  return new Response(page, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...SECURITY_HEADERS, ...headers },
  });
}

export const closedPage = () => html({
  kanji: '私', title: 'This page is private.',
  body: '<a class="ghost" href="/admin">Owner sign in</a>',
});

// Shows at once that the tap registered, and ignores further taps for a while.
const ONCE = `onsubmit="if(this.dataset.busy)return false;this.dataset.busy=1;var f=this,b=f.querySelector('button');b.dataset.t=b.textContent;b.textContent=b.dataset.wait;b.setAttribute('aria-busy','true');setTimeout(function(){delete f.dataset.busy;b.textContent=b.dataset.t;b.removeAttribute('aria-busy')},12000)"`;

export const loginPage = ({ error = '', locked = false, status = 200, next = '' } = {}) => html({
  kanji: '鍵', title: 'Settings are locked.', status,
  text: 'Enter your password. This device stays signed in for 30 days.',
  body: `<form class="card" method="post" action="/login${next ? `?next=${encodeURIComponent(next)}` : ''}" ${ONCE}>
    <input type="password" name="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required ${locked ? 'disabled' : 'autofocus'}>
    ${error ? `<span class="err" role="alert">${esc(error)}</span>` : ''}
    <button type="submit" data-wait="Checking…" ${locked ? 'disabled' : ''}>Unlock</button>
  </form><a class="ghost" href="${next ? esc(next) : '/'}">Back</a>`,
});

export const tapPage = (token, label, nonce) => html({
  kanji: '招', title: label ? `For ${label}` : 'You are invited.',
  text: 'This link opens once. When you close or refresh the page, it is gone.',
  body: `<form method="post" action="/v/${esc(token)}" style="width:100%" ${ONCE}><input type="hidden" name="n" value="${esc(nonce)}"><button type="submit" data-wait="Opening…">Open</button></form>`,
});

export const usedPage = (why) => html({
  kanji: '終', status: 410,
  title: why === 'expired' ? 'This link has expired.' : why === 'cancelled' ? 'This link was cancelled.' : why === 'missing' ? 'This link does not work.' : 'This link has already been used.',
  text: 'Each link opens only once. Ask for a new one.',
});

export const ownerLinkBad = () => html({
  kanji: '私', status: 410, title: 'This owner link no longer works.',
  text: 'Sign in with your password, then make a new owner link in Settings → Share.',
  body: '<a class="ghost" href="/admin">Owner sign in</a>',
});

export const tooMany = () => html({
  kanji: '待', status: 429, title: 'Too many tries.', text: 'Wait 15 minutes, then try again.',
});
