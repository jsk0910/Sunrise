fetch("/api/config").then((r) => r.json()).then((c) => {
  const el = document.getElementById("contact");
  if (el) el.textContent = c.contact || "(운영자가 문의 이메일을 아직 등록하지 않았어요)";
}).catch(() => {});
