/**
 * PENDATAAN SETELAN ANAK ASATIDZ: server dan dashboard.
 *
 * Tempel di Ekstensi -> Apps Script pada spreadsheet pendataan, jalankan
 * setupDashboard satu kali, lalu Terapkan -> Deployment baru -> Aplikasi web
 * (jalankan sebagai: Saya, akses: Siapa saja).
 *
 * @OnlyCurrentDoc
 */
const SHEET_DATA = "Data Anak";
const SHEET_DASHBOARD = "Dashboard";
// 31 Desember 2026 pukul 24.00 WIB. Samakan dengan app.js. Kelonggaran 15 menit
// untuk data yang masih terkirim saat pendataan ditutup.
const CLOSING_DATE_ISO = "2027-01-01T00:00:00+07:00";
const CLOSING_GRACE_MS = 15 * 60 * 1000;
const AGES = [5, 6, 7, 8, 9, 10, 11, 12];
const SIZES = ["Kids S", "Kids M", "Kids L", "Kids XL"];
const MAX_CHILDREN = 10;

const HEADERS = [
  "Waktu Input",
  "Kode",
  "Nama Orang Tua",
  "No WhatsApp",
  "Nama Anak",
  "Umur",
  "Size",
  "Nama Punggung",
  "No Punggung",
  "Catatan",
  "Diubah Ke",
  "Waktu Diubah",
];

function doGet() {
  return json_({ ok: true, message: "Server pendataan setelan aktif." });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.action === "lookup") return json_(lookup_(data));
    if (data.action !== "register" && data.action !== "revise") {
      return json_({ ok: false, error: "Permintaan tidak dikenal." });
    }
    const invalid = validate_(data);
    if (invalid) return json_({ ok: false, error: invalid });

    lock.waitLock(20000);
    return json_(data.action === "revise" ? revise_(data) : register_(data));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: "Server sedang sibuk. Coba lagi sebentar lagi." });
  } finally {
    lock.releaseLock();
  }
}

function register_(data) {
  const sheet = dataSheet_();
  // Kirim ulang karena koneksi putus tidak dicatat dua kali.
  const existing = rowsByCode_(sheet, data.code);
  if (existing.length) {
    return normalizeWa_(existing[0].values[3]) === normalizeWa_(data.parentWa)
      ? { ok: true, duplicate: true }
      : { ok: false, error: "Kode sudah dipakai. Muat ulang halaman, lalu isi lagi." };
  }
  if (isClosed_()) return { ok: false, error: "Pendataan sudah ditutup." };

  const now = new Date();
  const rows = data.children.map((c) =>
    [now, text_(data.code), text_(data.parentName), text_(data.parentWa)]
      .concat(childCells_(c), [text_(String(data.notes || "").slice(0, 300)), "", ""])
  );
  const start = sheet.getLastRow() + 1;
  const missing = start + rows.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  sheet.getRange(start, 1, rows.length, HEADERS.length).setValues(rows);
  SpreadsheetApp.flush();
  return { ok: true };
}

/** Kode dan nomor WhatsApp harus cocok keduanya. */
function find_(data) {
  const rows = /^KAF-[A-Z0-9]{6}$/.test(String(data.code)) ? rowsByCode_(dataSheet_(), data.code) : [];
  const wa = normalizeWa_(data.parentWa);
  return wa.length >= 8 && rows.length && normalizeWa_(rows[0].values[3]) === wa ? rows : null;
}

const NOT_FOUND = "Data tidak ditemukan. Periksa kode dan nomor WhatsApp yang dipakai saat mendaftar.";

function lookup_(data) {
  const rows = find_(data);
  if (!rows) return { ok: false, error: NOT_FOUND };
  if (isClosed_()) return { ok: false, error: "Pendataan sudah ditutup." };
  return {
    ok: true,
    parentName: String(rows[0].values[2]),
    revision: Number(rows[0].values[10]) || 0,
    children: rows.map(({ values: v }) => ({
      name: String(v[4]),
      age: Number(v[5]),
      size: String(v[6]),
      backName: String(v[7]),
      backNumber: String(v[8]),
    })),
  };
}

function revise_(data) {
  const rows = find_(data);
  if (!rows) return { ok: false, error: NOT_FOUND };
  if (isClosed_()) return { ok: false, error: "Pendataan sudah ditutup." };
  if (rows.length !== data.children.length) {
    return { ok: false, error: "Jumlah anak tidak bisa diubah. Untuk menambah anak, kirim pendataan baru." };
  }
  const cells = data.children.map(childCells_);
  const revision = Number(rows[0].values[10]) || 0;
  if (revision !== data.baseRevision) {
    // Kirim ulang dari perubahan yang sebenarnya sudah tersimpan.
    const saved = rows.every((row, i) =>
      cells[i].every((cell, j) => String(row.values[4 + j]) === String(cell).replace(/^'/, ""))
    );
    return saved
      ? { ok: true }
      : { ok: false, error: "Data ini sudah diubah dari tempat lain. Buka lagi datanya, lalu ulangi." };
  }
  const sheet = dataSheet_();
  const now = new Date();
  rows.forEach((row, i) => {
    sheet.getRange(row.number, 5, 1, 5).setValues([cells[i]]);
    sheet.getRange(row.number, 11, 1, 2).setValues([[revision + 1, now]]);
  });
  SpreadsheetApp.flush();
  return { ok: true };
}

function validate_(data) {
  if (!/^KAF-[A-Z0-9]{6}$/.test(String(data.code))) return "Kode tidak valid. Muat ulang halaman.";
  const filled = (value, max) =>
    typeof value === "string" && value.trim() !== "" && value.length <= max;
  const digits = String(data.parentWa || "").replace(/\D/g, "").length;
  if (!filled(data.parentName, 100)) return "Nama orang tua belum benar.";
  if (!filled(data.parentWa, 25) || digits < 9 || digits > 15) return "Nomor WhatsApp belum benar.";
  const children = data.children;
  if (!Array.isArray(children) || !children.length || children.length > MAX_CHILDREN) {
    return `Isi 1 sampai ${MAX_CHILDREN} anak.`;
  }
  const valid = children.every(
    (c) =>
      c &&
      filled(c.name, 100) &&
      AGES.indexOf(c.age) >= 0 &&
      SIZES.indexOf(c.size) >= 0 &&
      filled(c.backName, 16) &&
      /^\d{1,3}$/.test(String(c.backNumber))
  );
  return valid ? "" : "Data anak belum lengkap. Periksa nama, umur 5-12 tahun, ukuran, dan punggung.";
}

function childCells_(c) {
  return [text_(c.name.trim()), c.age, text_(c.size), text_(c.backName.trim()), text_(c.backNumber)];
}

function rowsByCode_(sheet, code) {
  return sheet
    .getRange(1, 1, sheet.getLastRow(), HEADERS.length)
    .getValues()
    .map((values, i) => ({ number: i + 1, values: values }))
    .filter((row) => row.number > 1 && String(row.values[1]) === String(code));
}

function normalizeWa_(value) {
  return String(value || "").replace(/\D/g, "").replace(/^(62|0)+/, "");
}

/** Simpan sebagai teks: angka 0 di depan utuh dan "=" tidak menjadi rumus. */
function text_(value) {
  const str = String(value === undefined || value === null ? "" : value);
  return str ? "'" + str : "";
}

function isClosed_() {
  return Date.now() > new Date(CLOSING_DATE_ISO).getTime() + CLOSING_GRACE_MS;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function dataSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_DATA);
  if (!sheet) sheet = ss.insertSheet(SHEET_DATA);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
      .setFontWeight("bold").setBackground("#111111").setFontColor("#e0a93b");
    sheet.setFrozenRows(1);
    [140, 100, 170, 130, 200, 60, 80, 150, 100, 220, 80, 140].forEach((w, i) => sheet.setColumnWidth(i + 1, w));
  }
  return sheet;
}

/** Aman dijalankan ulang: hanya tab Dashboard yang digambar ulang. */
function setupDashboard() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_DASHBOARD);
  if (!sheet) {
    sheet = ss.getSheets()[0];
    if (sheet.getLastRow() > 0) sheet = ss.insertSheet(SHEET_DASHBOARD, 0);
    else sheet.setName(SHEET_DASHBOARD);
  }
  dataSheet_();

  const BLACK = "#111111";
  const GOLD = "#e0a93b";
  const CREAM = "#f3e6c8";
  const SOLID = SpreadsheetApp.BorderStyle.SOLID;
  const d = (col) => `'${SHEET_DATA}'!${col}`;

  sheet.getCharts().forEach((c) => sheet.removeChart(c));
  const all = sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns());
  all.breakApart();
  sheet.clear();
  sheet.setHiddenGridlines(true);
  all.setBackground("#f5f2ea").setFontFamily("Arial").setFontColor("#1f1f1f").setVerticalAlignment("middle");
  [20, 110, 90, 90, 90, 90, 90, 20, 130, 130, 130, 130, 20].forEach((w, i) => sheet.setColumnWidth(i + 1, w));

  sheet.getRange("A1:M2").setBackground(BLACK);
  sheet.setRowHeight(1, 46).setRowHeight(2, 28).setRowHeight(3, 14);
  sheet.getRange("B1:L1").merge().setValue("PENDATAAN SETELAN ANAK ASATIDZ")
    .setFontColor(GOLD).setFontSize(20).setFontWeight("bold");
  sheet.getRange("B2:L2").merge()
    .setValue("Anak asatidz ikhwan umur 5-12 tahun. Ditutup 31 Desember 2026 pukul 24.00 WIB. Terisi otomatis dari form.")
    .setFontColor("#ffffff").setFontSize(10);

  const card = (row, col, width, label, formula, format) => {
    sheet.getRange(row, col, 2, width).setBackground("#ffffff")
      .setBorder(null, true, null, null, null, null, GOLD, SpreadsheetApp.BorderStyle.SOLID_THICK);
    sheet.getRange(row, col, 1, width).merge().setValue(label).setFontColor("#666666").setFontSize(10).setFontWeight("bold");
    sheet.getRange(row + 1, col, 1, width).merge().setFormula(formula).setNumberFormat(format)
      .setFontSize(22).setFontWeight("bold").setHorizontalAlignment("left");
  };
  sheet.setRowHeight(4, 28).setRowHeight(5, 42).setRowHeight(6, 14);
  card(4, 2, 3, "JUMLAH ANAK (SETELAN)", `=COUNTIF(${d("B:B")};"KAF-*")`, '#,##0" anak"');
  card(4, 5, 3, "ORANG TUA",
    `=IFERROR(ROWS(UNIQUE(FILTER(REGEXREPLACE(REGEXREPLACE(${d("D2:D")}&"";"\\D";"");"^(62|0)";"");${d("B2:B")}<>"")));0)`,
    '#,##0" orang"');
  card(4, 9, 4, "PENDATAAN TERAKHIR", `=IF(COUNT(${d("A:A")})=0;"-";MAX(${d("A:A")}))`, "dd/mm/yyyy hh:mm");

  const heading = (a1, text) => sheet.getRange(a1).merge().setValue(text)
    .setBackground(BLACK).setFontColor(GOLD).setFontWeight("bold").setFontSize(11);
  sheet.setRowHeight(7, 30);
  heading("B7:G7", "  UMUR DAN UKURAN");
  heading("I7:L7", "  JUMLAH PER UKURAN");
  sheet.getRange("B8:G8").setValues([["Umur"].concat(SIZES, "Jumlah")]).setBackground(CREAM).setFontWeight("bold");
  AGES.forEach((age, i) => {
    const r = 9 + i;
    sheet.getRange(r, 2).setValue(age).setNumberFormat('0" tahun"');
    SIZES.forEach((size, j) =>
      sheet.getRange(r, 3 + j).setFormula(`=COUNTIFS(${d("F:F")};${age};${d("G:G")};"${size}")`)
    );
    sheet.getRange(r, 7).setFormula(`=SUM(C${r}:F${r})`).setFontWeight("bold");
  });
  sheet.getRange("B9:G16").setBackground("#ffffff").setBorder(null, null, true, null, null, true, "#e5dfd0", SOLID);
  sheet.getRange("B17").setValue("Total");
  ["C", "D", "E", "F", "G"].forEach((c) => sheet.getRange(`${c}17`).setFormula(`=SUM(${c}9:${c}16)`));
  sheet.getRange("B17:G17").setBackground(CREAM).setFontWeight("bold");
  sheet.getRange("B8:B17").setHorizontalAlignment("left");
  sheet.getRange("C8:G17").setHorizontalAlignment("center");
  sheet.setRowHeights(8, 10, 28);
  sheet.getRange("I8:L17").setBackground("#ffffff");

  sheet.setRowHeight(18, 14).setRowHeight(19, 30).setRowHeights(20, 2, 34);
  heading("B19:L19", "  PERLU DICEK PANITIA");
  const names = d("E2:E");
  [
    ["Anak yang terdata lebih dari sekali",
      `=IFERROR(TEXTJOIN(", ";TRUE;UNIQUE(FILTER(${names};${names}<>"";COUNTIFS(${names};${names};${d("D2:D")};${d("D2:D")})>1)));"Aman")`],
    ["Baris dengan umur atau size kosong/tidak sesuai",
      `=IF(G17=COUNTA(${names});"Aman";(COUNTA(${names})-G17)&" baris")`],
  ].forEach(([label, formula], i) => {
    const r = 20 + i;
    sheet.getRange(r, 2, 1, 6).merge().setValue(label);
    sheet.getRange(r, 9, 1, 4).merge().setFormula(formula).setFontWeight("bold").setWrap(true);
  });
  sheet.getRange("B20:L21").setBackground("#ffffff").setBorder(null, null, true, null, null, true, "#e5dfd0", SOLID);
  const checks = sheet.getRange("I20:L21");
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("Aman").setFontColor("#15803d").setRanges([checks]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextDoesNotContain("Aman").setFontColor("#b91c1c").setRanges([checks]).build(),
  ]);

  sheet.insertChart(
    sheet.newChart().asColumnChart()
      .addRange(sheet.getRange("B8:F8")).addRange(sheet.getRange("B17:F17"))
      .setTransposeRowsAndColumns(true).setNumHeaders(1)
      .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_ROWS)
      .setColors(["#b8811f"])
      .setOption("legend", { position: "none" })
      .setOption("vAxis", { minValue: 0, format: "0", gridlines: { color: "#e5e7eb" } })
      .setOption("bar", { groupWidth: "50%" })
      .setOption("width", 500).setOption("height", 268)
      .setPosition(8, 9, 10, 6)
      .build()
  );
  sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach((p) => p.remove());
  sheet.protect().setDescription("Dashboard terisi otomatis").setWarningOnly(true);
  SpreadsheetApp.flush();
}
