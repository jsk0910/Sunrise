fetch("/api/config").then((r) => r.json()).then((c) => {
  const a = c && c.adsense;
  if (!a || !/^ca-pub-\d+$/.test(a.client) || !/^\d+$/.test(a.slot)) return;
  const host = document.getElementById("ad");
  if (!host) return;
  const s = document.createElement("script");
  s.async = true; s.crossOrigin = "anonymous";
  s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(a.client);
  document.head.appendChild(s);
  const ins = document.createElement("ins");
  ins.className = "adsbygoogle"; ins.style.display = "block";
  ins.dataset.adClient = a.client; ins.dataset.adSlot = a.slot;
  ins.dataset.adFormat = "auto"; ins.dataset.fullWidthResponsive = "true";
  host.appendChild(ins);
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
}).catch(() => {});
fetch("/api/config").then((r) => r.json()).then((c) => {
  const el = document.getElementById("contact");
  if (el) el.textContent = c.contact || "";
}).catch(() => {});
