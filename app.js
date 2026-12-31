/** KONFIGURASI PANITIA. Umur, size, dan batas waktu harus sama dengan server.gs. */
const CONFIG = {
  adminWhatsApp: "6289633044451",
  appsScriptUrl: "https://script.google.com/macros/s/AKfycbwKs2VTmQGedYDe_5lb7jBnVQ-8snmVZ_iW32-RNlXm9CqIO5i9nfgvHh0Uz3IM_xzZ/exec",
  // 31 Desember 2026 pukul 24.00 WIB.
  closingDateIso: "2027-01-01T00:00:00+07:00",
  ages: [5, 6, 7, 8, 9, 10, 11, 12],
  sizes: ["Kids S", "Kids M", "Kids L", "Kids XL"],
  maxChildren: 10,
};
const CODE_PATTERN = /^KAF-[A-Z0-9]{6}$/;
const DRAFT_KEY = "kaf-setelan-draft";
const LAST_KEY = "kaf-setelan-terakhir";

const $ = (id) => document.getElementById(id);

const storage = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Penyimpanan tidak tersedia: halaman tetap berfungsi.
    }
  },
};

/* Kode disimpan supaya data yang dikirim ulang setelah koneksi putus
   tidak tercatat dua kali. */
function loadCode() {
  const saved = storage.get(DRAFT_KEY);
  if (CODE_PATTERN.test(saved)) return saved;
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // tanpa 0/O dan 1/I/L
  const random = crypto.getRandomValues(new Uint32Array(6));
  const code = "KAF-" + Array.from(random, (n) => chars[n % chars.length]).join("");
  storage.set(DRAFT_KEY, code);
  return code;
}

let nextId = 1;
const createChild = () => ({ id: nextId++, name: "", age: null, size: "", backName: "", backNumber: "" });
const childData = ({ name, age, size, backName, backNumber }) => ({
  name: name.trim(),
  age,
  size,
  backName: backName.trim(),
  backNumber,
});

const state = {
  code: loadCode(),
  children: [createChild()],
  activeId: 1,
  revision: null,
  isRecorded: false,
  isSubmitting: false,
  receiptText: "",
};

const isClosed = () => Date.now() >= new Date(CONFIG.closingDateIso).getTime();

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function showToast(message) {
  $("toast").textContent = message;
  $("toast").classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => $("toast").classList.add("hidden"), 2600);
}

function setError(id, message) {
  const field = $(id);
  if (field) field.classList.toggle("has-error", Boolean(message));
  const text = $(`err-${id}`);
  if (text) text.textContent = message;
}

/* DATA ANAK */
function renderChildren() {
  const choices = (child, field, values, label) =>
    values
      .map(
        (v) => `<button type="button" class="size-chip${child[field] === v ? " selected" : ""}"
          data-field="${field}" data-value="${v}" aria-pressed="${child[field] === v}">${label(v)}</button>`
      )
      .join("");

  $("childList").innerHTML = state.children
    .map(
      (c, i) => `
    <div class="jersey-item${c.id === state.activeId ? " active-preview" : ""}" data-id="${c.id}">
      <div class="jersey-item-top">
        <div class="jersey-item-title">Anak ${i + 1}</div>
        ${state.children.length > 1 && !state.revision ? `<button type="button" class="btn-mini btn-mini-danger" data-remove>Hapus</button>` : ""}
      </div>
      <div class="field-group">
        <label for="name-${c.id}">Nama Lengkap Anak <span class="req">*</span></label>
        <input type="text" id="name-${c.id}" data-field="name" maxlength="100" value="${escapeHtml(c.name)}" />
        <p class="field-error" id="err-name-${c.id}"></p>
      </div>
      <div class="field-group">
        <label>Umur (tahun) <span class="req">*</span></label>
        <div class="size-chips" id="age-${c.id}" tabindex="-1">${choices(c, "age", CONFIG.ages, (v) => v)}</div>
        <p class="field-error" id="err-age-${c.id}"></p>
      </div>
      <div class="field-group">
        <label>Ukuran Setelan <span class="req">*</span></label>
        <div class="size-chips" id="size-${c.id}" tabindex="-1">${choices(c, "size", CONFIG.sizes, (v) => v)}</div>
        <p class="field-error" id="err-size-${c.id}"></p>
      </div>
      <div class="field-row-2">
        <div class="field-group">
          <label for="backName-${c.id}">Nama Punggung <span class="req">*</span></label>
          <input type="text" id="backName-${c.id}" data-field="backName" maxlength="16" placeholder="Misal: ZAID" value="${escapeHtml(c.backName)}" />
          <p class="field-error" id="err-backName-${c.id}"></p>
        </div>
        <div class="field-group">
          <label for="backNumber-${c.id}">Nomor Punggung <span class="req">*</span></label>
          <input type="text" id="backNumber-${c.id}" data-field="backNumber" inputmode="numeric" maxlength="3" placeholder="Misal: 9" value="${escapeHtml(c.backNumber)}" />
          <p class="field-error" id="err-backNumber-${c.id}"></p>
        </div>
      </div>
    </div>`
    )
    .join("");
  $("addChildBtn").classList.toggle("hidden", state.children.length >= CONFIG.maxChildren);
}

function childFromEvent(e) {
  const card = e.target.closest("[data-id]");
  return card && state.children.find((c) => c.id === Number(card.dataset.id));
}

function setActive(child) {
  state.activeId = child.id;
  document
    .querySelectorAll("#childList [data-id]")
    .forEach((el) => el.classList.toggle("active-preview", Number(el.dataset.id) === child.id));
}

function refreshPreview() {
  const index = Math.max(0, state.children.findIndex((c) => c.id === state.activeId));
  const child = state.children[index];
  const name = child.backName.trim() || "NAMA";
  const number = child.backNumber || "9";

  $("previewLabel").textContent = `Anak ${index + 1}`;
  $("previewAge").textContent = child.age ? `${child.age} tahun` : "-";
  $("previewSize").textContent = child.size || "-";
  $("svgName").textContent = name;
  $("svgName").setAttribute("font-size", name.length > 9 ? Math.max(30, 460 / name.length) : 50);
  const scale = [0.62, 0.5, 0.36][number.length - 1];
  $("svgNumber").setAttribute("transform", `translate(203 385) scale(${scale} 1)`);
  $("svgNumber").innerHTML = [["#fff", 22], ["#000", 14], ["#d69a2d", 5]]
    .map(([color, width]) => `<text font-size="292" fill="${color}" stroke="${color}" stroke-width="${width}">${number}</text>`)
    .join("");

  $("sumQty").textContent = state.children.length;
  $("summaryList").innerHTML = state.children
    .map(
      (c, i) => `<li><span><strong>${i + 1}. ${escapeHtml(c.name.trim() || "(Nama belum diisi)")}</strong><br />
        ${escapeHtml(c.backName.trim() || "-")} #${c.backNumber || "-"}</span>
        <strong>${c.size || "-"}</strong></li>`
    )
    .join("");
}

function refreshAll() {
  document.body.classList.toggle("is-revising", Boolean(state.revision));
  $("submitError").classList.add("hidden");
  renderChildren();
  refreshPreview();
  refreshButton();
}

function refreshButton() {
  const showReceipt = state.isRecorded && !state.revision;
  const closed = isClosed() && !showReceipt;
  let label = "Kirim Data";
  if (closed) label = "Pendataan Sudah Ditutup";
  else if (state.isSubmitting) label = "Menyimpan...";
  else if (state.revision) label = "Simpan Perubahan";
  else if (showReceipt) label = "Lihat Bukti Pendataan";
  $("submitBtn").disabled = closed || state.isSubmitting;
  $("submitBtn").firstElementChild.textContent = label;
}

function validate() {
  const errors = [];
  const check = (id, invalid, message) => {
    setError(id, invalid ? message : "");
    if (invalid) errors.push(id);
  };
  if (!state.revision) {
    const digits = $("parentWa").value.replace(/\D/g, "").length;
    check("parentName", !$("parentName").value.trim(), "Isi nama orang tua.");
    check("parentWa", digits < 9 || digits > 15, "Isi nomor WhatsApp yang aktif.");
  }
  state.children.forEach((c) => {
    check(`name-${c.id}`, !c.name.trim(), "Isi nama lengkap anak.");
    check(`age-${c.id}`, !c.age, "Pilih umur anak.");
    check(`size-${c.id}`, !c.size, "Pilih ukuran setelan.");
    check(`backName-${c.id}`, !c.backName.trim(), "Isi nama punggung.");
    check(`backNumber-${c.id}`, !c.backNumber, "Isi nomor punggung.");
  });
  if (!errors.length) return true;
  const first = $(errors[0]);
  first.focus({ preventScroll: true });
  first.scrollIntoView({ behavior: "smooth", block: "center" });
  return false;
}

/* SERVER */
async function callServer(payload) {
  const response = await fetch(CONFIG.appsScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function submit() {
  if (state.isSubmitting) return;
  if (isClosed()) return refreshButton();
  if (!validate()) return;

  const revision = state.revision;
  const children = state.children.map(childData);
  if (revision && JSON.stringify(children) === revision.original) {
    return showToast("Belum ada data yang diubah.");
  }
  const record = revision
    ? { code: revision.code, parentName: revision.parentName, parentWa: revision.parentWa, children }
    : { code: state.code, parentName: $("parentName").value.trim(), parentWa: $("parentWa").value.trim(), children };

  state.isSubmitting = true;
  $("submitError").classList.add("hidden");
  refreshButton();
  let message = "";
  let result = null;
  try {
    result = await callServer(
      revision
        ? { action: "revise", ...record, baseRevision: revision.number }
        : { action: "register", ...record, notes: $("notes").value.trim() }
    );
    if (!result.ok) message = result.error || "Coba kirim lagi.";
  } catch {
    message = "Koneksi terputus. Tekan tombol kirim sekali lagi; data tidak akan tercatat dua kali.";
  } finally {
    state.isSubmitting = false;
    refreshButton();
  }

  if (message) {
    $("submitError").textContent = `Data belum tersimpan. ${message}`;
    $("submitError").classList.remove("hidden");
    $("submitError").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  storage.set(LAST_KEY, { code: record.code, wa: record.parentWa });
  fillLastCode();
  if (revision) {
    const sameAsPage = state.isRecorded && revision.code === state.code;
    if (sameAsPage) revision.stash = { children: state.children, activeId: state.activeId };
    endRevision();
  } else {
    state.isRecorded = true;
    storage.set(DRAFT_KEY, null);
    refreshButton();
  }
  showReceipt(record, Boolean(revision), Boolean(result.duplicate));
}

function showReceipt(record, isRevision, isDuplicate) {
  $("modalTitle").textContent = isRevision ? "Perubahan Tersimpan" : "Data Sudah Tersimpan";
  $("receiptCode").textContent = record.code;
  const row = (label, value) =>
    `<div class="receipt-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
  $("receiptBody").innerHTML = `
    ${
      isDuplicate
        ? `<div class="sheet-status-banner warn">Data dengan kode ini sudah tersimpan sebelumnya. Kalau ada isian yang Anda ubah setelah pengiriman pertama, ubah lewat "Sudah mendaftar dan mau mengubah data?".</div>`
        : ""
    }
    <p class="revise-note">Simpan kode <strong>${record.code}</strong>. Kode ini dan nomor WhatsApp Anda dibutuhkan untuk mengubah data.</p>
    <div class="receipt-box"><h4>Orang Tua</h4>${row("Nama", record.parentName)}${row("WhatsApp", record.parentWa)}</div>
    ${record.children
      .map(
        (c, i) => `<div class="receipt-box"><h4>Anak ${i + 1}</h4>${row("Nama", c.name)}${row("Umur", `${c.age} tahun`)}
          ${row("Ukuran", c.size)}${row("Punggung", `${c.backName} #${c.backNumber}`)}</div>`
      )
      .join("")}`;
  state.receiptText = [
    `*${isRevision ? "PERUBAHAN DATA" : "PENDATAAN"} SETELAN ANAK ASATIDZ* (${record.code})`,
    `Orang tua: ${record.parentName}`,
    `No WA: ${record.parentWa}`,
    "",
    ...record.children.map(
      (c, i) => `${i + 1}. ${c.name}, ${c.age} tahun | ${c.size} | ${c.backName} #${c.backNumber}`
    ),
  ].join("\n");
  $("sendWaBtn").href = `https://wa.me/${CONFIG.adminWhatsApp}?text=${encodeURIComponent(state.receiptText)}`;
  $("newBtn").classList.toggle("hidden", isClosed());
  $("receiptModal").classList.remove("hidden");
}

/* UBAH DATA */
function fillLastCode() {
  const last = storage.get(LAST_KEY);
  if (!last || !CODE_PATTERN.test(last.code)) return;
  $("reviseCode").value = last.code;
  $("reviseWa").value = last.wa || "";
}

async function openRevision() {
  const code = $("reviseCode").value.trim().toUpperCase();
  const parentWa = $("reviseWa").value.trim();
  const button = $("reviseOpenBtn");
  const fail = (message) => ($("reviseError").textContent = message);
  if (state.isSubmitting || button.disabled) return;
  if (!CODE_PATTERN.test(code)) return fail("Kode harus seperti KAF-ABC234.");
  if (parentWa.replace(/\D/g, "").length < 9) return fail("Isi nomor WhatsApp yang dipakai saat mendaftar.");

  fail("");
  button.disabled = true;
  button.textContent = "Mencari...";
  try {
    const result = await callServer({ action: "lookup", code, parentWa });
    if (!result.ok) return fail(result.error || "Data belum bisa dibuka. Coba lagi.");
    state.revision = {
      code,
      parentWa,
      parentName: result.parentName,
      number: result.revision,
      original: JSON.stringify(result.children),
      stash: { children: state.children, activeId: state.activeId },
    };
    state.children = result.children.map((c) => ({ ...c, id: nextId++ }));
    state.activeId = state.children[0].id;
    $("reviseBannerText").textContent = `${code} atas nama ${result.parentName}`;
    refreshAll();
    $("reviseBanner").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch {
    fail("Data belum bisa dibuka. Periksa koneksi internet, lalu coba lagi.");
  } finally {
    button.disabled = false;
    button.textContent = "Buka Data";
  }
}

function endRevision() {
  Object.assign(state, state.revision.stash);
  state.revision = null;
  refreshAll();
}

function startNew() {
  storage.set(DRAFT_KEY, null);
  state.code = loadCode();
  state.isRecorded = false;
  state.children = [createChild()];
  state.activeId = state.children[0].id;
  // Data orang tua dibiarkan supaya tidak perlu diketik ulang.
  $("notes").value = "";
  $("receiptModal").classList.add("hidden");
  refreshAll();
  $("orderForm").scrollIntoView({ behavior: "smooth", block: "start" });
}

/* HITUNG MUNDUR */
function tick() {
  const seconds = Math.max(0, Math.floor((new Date(CONFIG.closingDateIso) - Date.now()) / 1000));
  const parts = [86400, 3600, 60, 1].map((unit, i) => Math.floor(seconds / unit) % [Infinity, 24, 60, 60][i]);
  ["cdDays", "cdHours", "cdMins", "cdSecs"].forEach((id, i) => ($(id).textContent = String(parts[i]).padStart(2, "0")));
  if (isClosed()) {
    clearInterval(tick.timer);
    $("closedNotice").classList.remove("hidden");
    $("reviseBox").classList.add("hidden");
    refreshButton();
  }
}

/* PERISTIWA */
$("childList").addEventListener("focusin", (e) => {
  const child = childFromEvent(e);
  if (child && child.id !== state.activeId) {
    setActive(child);
    refreshPreview();
  }
});

$("childList").addEventListener("input", (e) => {
  const child = childFromEvent(e);
  const field = e.target.dataset.field;
  if (!child || !field) return;
  if (field === "backNumber") e.target.value = e.target.value.replace(/\D/g, "").slice(0, 3);
  if (field === "backName") {
    const caret = e.target.selectionStart;
    e.target.value = e.target.value.toUpperCase();
    e.target.setSelectionRange(caret, caret);
  }
  child[field] = e.target.value;
  setError(e.target.id, "");
  refreshPreview();
});

$("childList").addEventListener("click", (e) => {
  const child = childFromEvent(e);
  if (!child) return;
  if (e.target.closest("[data-remove]")) {
    state.children = state.children.filter((c) => c !== child);
    if (state.activeId === child.id) state.activeId = state.children[0].id;
    renderChildren();
  } else {
    const chip = e.target.closest("button[data-field]");
    if (!chip) return;
    const { field, value } = chip.dataset;
    child[field] = field === "age" ? Number(value) : value;
    chip.parentElement.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("selected", b === chip);
      b.setAttribute("aria-pressed", String(b === chip));
    });
    setError(`${field}-${child.id}`, "");
    setActive(child);
  }
  refreshPreview();
});

$("addChildBtn").addEventListener("click", () => {
  const child = createChild();
  state.children.push(child);
  state.activeId = child.id;
  renderChildren();
  refreshPreview();
  $(`name-${child.id}`).focus();
});

["parentName", "parentWa"].forEach((id) => $(id).addEventListener("input", () => setError(id, "")));

$("orderForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (state.isRecorded && !state.revision) $("receiptModal").classList.remove("hidden");
  else submit();
});
$("reviseForm").addEventListener("submit", (e) => {
  e.preventDefault();
  openRevision();
});
$("reviseCancelBtn").addEventListener("click", () => {
  if (!state.isSubmitting) endRevision();
});
$("newBtn").addEventListener("click", startNew);
$("copyReceiptBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.receiptText);
    showToast("Ringkasan disalin.");
  } catch {
    showToast("Belum bisa menyalin otomatis. Salin manual dari layar.");
  }
});

document.querySelectorAll("[data-zoom-src]").forEach((btn) =>
  btn.addEventListener("click", () => {
    $("zoomImg").src = btn.dataset.zoomSrc;
    $("zoomImg").alt = btn.dataset.zoomTitle;
    $("zoomTitle").textContent = btn.dataset.zoomTitle;
    $("zoomModal").classList.remove("hidden");
  })
);
["receiptModal", "zoomModal"].forEach((id) =>
  $(id).addEventListener("click", (e) => {
    if (e.target === $(id) || e.target.closest(".btn-close-modal")) $(id).classList.add("hidden");
  })
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") ["receiptModal", "zoomModal"].forEach((id) => $(id).classList.add("hidden"));
});

fillLastCode();
refreshAll();
tick.timer = setInterval(tick, 1000);
tick();
