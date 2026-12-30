// =====================================================================
//  ระบบลงเวลา สกป.ชุมพลบุรี  —  Apps Script เวอร์ชัน 3 (มีระบบ login พนักงาน)
// ---------------------------------------------------------------------
//  ตั้งค่าที่ Project Settings > Script properties
//    ADMIN_PIN            (จำเป็น) PIN ผู้ดูแล อย่างน้อย 6 หลัก  ถ้าไม่ตั้ง เมนูผู้ดูแลจะใช้ไม่ได้
//    ค่าอื่นเปลี่ยนได้จากหน้าเว็บ (ตั้งค่าระบบ) หรือใส่เองที่นี่:
//    COOP_LAT, COOP_LNG, GEO_RADIUS_M, GEO_MAX_ACCURACY_M, GEO_ENFORCED, PHOTO_REQUIRED,
//    WORK_START, WORK_END, AFTERNOON_START, SCAN_OPEN, SCAN_CLOSE, CHECKOUT_CLOSE, OUTING_START, OUTING_END,
//    KPI_START, KPI_END, KPI_LATE, KPI_EARLY
//  วันหยุดนักขัตฤกษ์: ใส่วันที่ (เช่น 2026-12-07) ในคอลัมน์ A ของชีต "วันหยุด" (ระบบสร้างให้เอง)
// =====================================================================

const APP_VERSION = 4;
const TZ = 'Asia/Bangkok';
const SHEET_EMP = 'รายชื่อพนักงาน';
const SHEET_LOG = 'ประวัติลงเวลา';
const SHEET_OUT = 'บันทึกออกนอกพื้นที่';
const SHEET_HOL = 'วันหยุด';
const SHEET_AUDIT = 'บันทึกการแก้ไข';
const PHOTO_FOLDER = 'ภาพยืนยันลงเวลา_สกป_ชุมพลบุรี';
const SHEET_PDPA = 'บันทึกการยินยอม PDPA';
// ฉบับข้อความยินยอม  ถ้าแก้ข้อความใน index.html ให้เพิ่มเลขนี้ และ PDPA_VERSION ใน index.html ให้ตรงกัน
// พนักงานทุกคนจะต้องกดยอมรับใหม่ 1 ครั้ง
const PDPA_VERSION = '1';
const PDPA_HEADERS = ['วันเวลาที่บันทึก', 'รหัสพนักงาน', 'ชื่อ-สกุล', 'แผนก', 'รหัสเครื่อง (6 ตัวท้าย)', 'ฉบับข้อความ', 'ผล', 'เบราว์เซอร์', 'เวลาที่กดยอมรับบนมือถือ'];
// รูปเข้ารหัส: ไฟล์ใน Drive เป็นตัวอักษรอ่านไม่ออก ต้องเปิดผ่านแอป (ผู้ดูแล + PIN) เท่านั้น
const PHOTO_ENC_MAGIC = 'SKPENC1';

// ป้ายประกาศจากผู้ดูแล (พนักงานเห็นในแอปหลังเข้าสู่ระบบ)
const SHEET_ANN = 'ประกาศ';
const ANN = { ID: 1, TITLE: 2, MSG: 3, LEVEL: 4, START: 5, END: 6, ON: 7, REV: 8, UPDATED: 9, WIDTH: 9 };
const ANN_HEADERS = ['รหัสประกาศ', 'หัวข้อ', 'ข้อความ', 'ประเภท', 'เริ่มแสดง', 'แสดงถึง (ว่าง = ไม่กำหนด)', 'เปิดใช้', 'ฉบับที่', 'แก้ไขล่าสุด'];
const ANN_LEVELS = { urgent: 'ด่วน', important: 'สำคัญ', info: 'ทั่วไป', party: 'ข่าวดี' };   // เรียงตามลำดับที่แสดงก่อน
const ANN_MAX_TITLE = 80;
const ANN_MAX_MSG = 600;
const ANN_MAX_SHOW = 5;               // พนักงานเห็นพร้อมกันไม่เกินกี่ประกาศ

// เช็กเวลางานผ่าน LINE Bot (พนักงานเห็นเฉพาะของตัวเอง)
//   LINE_KEY ใน Script properties = รหัสลับที่ LINE Bot ใช้เรียกระบบนี้  สร้างด้วยฟังก์ชัน createLineKey
//   ยังไม่มี LINE_KEY = ปิดใช้งาน (ปุ่ม "เชื่อม LINE" ในแอปจะไม่ขึ้น)
const SHEET_LINE = 'ผูก LINE';
const LINE_HEADERS = ['วันเวลาที่ผูก', 'รหัสพนักงาน', 'ชื่อ-สกุล', 'บัญชี LINE (เข้ารหัสแล้ว)'];
const LINE_CODE_SEC = 10 * 60;        // รหัสผูก LINE ใช้ได้ 10 นาที

const DEFAULTS = {
  COOP_LAT: '15.349312',
  COOP_LNG: '103.412188',
  GEO_RADIUS_M: '120',
  GEO_MAX_ACCURACY_M: '100',
  GEO_ENFORCED: 'true',
  PHOTO_REQUIRED: 'true',
  WORK_START: '08:30',
  WORK_END: '16:30',
  AFTERNOON_START: '13:00', // เวลาเริ่มงานช่วงบ่าย ใช้กับ "ลาครึ่งวันเช้า" (เข้าไม่เกินเวลานี้ไม่นับสาย)
  SCAN_OPEN: '05:30',
  SCAN_CLOSE: '22:00',      // หลังเวลานี้สแกน "เข้า" ไม่ได้
  CHECKOUT_CLOSE: '23:59',  // สแกน "ออก" ได้ถึงเวลานี้ (สำหรับคนอยู่ OT ดึก)
  OUTING_START: '08:00',
  OUTING_END: '16:30',
  KPI_START: '',            // รอบประเมิน KPI (yyyy-MM-dd) ว่างทั้งคู่ = ปีปฏิทินปัจจุบัน
  KPI_END: '',
  KPI_LATE: '3',            // หักกี่คะแนนต่อการมาสาย 1 ครั้ง
  KPI_EARLY: '4'            // หักกี่คะแนนต่อการออกก่อนเวลา 1 ครั้ง
};
const CONFIG_KEYS = Object.keys(DEFAULTS);
const MIN_CHECKOUT_GAP_MINS = 30;
const MIN_OUTING_RETURN_MINS = 2;
const MAX_PHOTO_CHARS = 3000000;      // ประมาณ 2.2 MB
const MIN_PASSWORD_LEN = 6;
const MIN_PIN_LEN = 6;
const MAX_FAILS = 5;
const LOCKOUT_SEC = 15 * 60;
const MAX_FAILS_NEW_DEVICES = 10;  // PIN ผิดรวมกันทุกเครื่องที่ยังไม่เคยเข้าเมนูผู้ดูแล (เครื่องที่เคยเข้าได้ไม่ถูกล็อกตาม)
const MAX_ADMIN_DEVICES = 10;      // จำเครื่องผู้ดูแลที่เคยใส่ PIN ถูกไว้กี่เครื่อง
const FIRST_CODE_DAYS = 7;         // รหัสเข้าใช้ครั้งแรกที่ผู้ดูแลออกให้ ใช้ได้กี่วัน
const DEVICE_SELF_MOVE_DAYS = 7;   // พนักงานย้ายไปมือถืออีกเครื่องเองได้ 1 ครั้งต่อ 7 วัน (ใช้รหัสผ่าน)
const MAX_PLACES = 6;              // 1 บัญชีจำเบราว์เซอร์ในมือถือเครื่องเดียวกันได้กี่ที่  เกินนี้ตัดที่ไม่ได้ใช้นานสุดออก

// คอลัมน์ (เริ่มที่ 1)
const EMP = { ID: 1, NAME: 2, DEPT: 3, DEVICE: 5, PWHASH: 6, SALT: 7, TOKEN: 8, MODEL: 9, OPENED: 10, PLACES: 11, WIDTH: 11 };
const EMP_HEADERS = ['รหัสพนักงาน', 'ชื่อ-สกุล', 'แผนก', '', 'รหัสเครื่องที่ผูก', 'รหัสผ่าน (เข้ารหัสแล้ว)', 'salt', 'token (เข้ารหัสแล้ว)', 'รุ่นมือถือ', 'เปิดจาก (เบราว์เซอร์)', 'ข้อมูลเครื่อง (ระบบใช้ ห้ามแก้)'];
const LOG = { DATE: 1, EMP: 2, NAME: 3, DEPT: 4, IN: 5, IN_ST: 6, OUT: 7, OUT_ST: 8, DIST: 9, COORDS: 10, PHOTO_IN: 11, PHOTO_OUT: 12, NOTE: 13, REASON: 14, REVIEW: 15, WIDTH: 15 };
const LOG_HEADERS = ['วันที่', 'รหัสพนักงาน', 'ชื่อ-สกุล', 'แผนก', 'เวลาเข้า', 'สถานะเข้า', 'เวลาออก', 'สถานะออก', 'ระยะ (ม.)', 'พิกัด', 'ภาพตอนเข้า', 'ภาพตอนออก', 'หมายเหตุ', 'เหตุที่เข้าหลังเวลา', 'ผลตรวจผู้ดูแล'];

// เหตุที่เข้าหลังเวลา (พนักงานเลือกเองตอนสแกนครั้งแรกหลังเวลาเข้างาน)
const REASON = { LATE: 'มาสาย', HALFDAY: 'ลาครึ่งวันเช้า', OFFICIAL: 'ไปราชการ/งานนอกสถานที่', FORGOT: 'ลืมสแกนเข้า' };
const REASON_CODES = { late: REASON.LATE, halfday: REASON.HALFDAY, official: REASON.OFFICIAL, forgot_in: REASON.FORGOT, forgot_out: REASON.FORGOT };
const REVIEW = { PENDING: 'รอตรวจ', OK: 'อนุมัติ', NO: 'ไม่อนุมัติ' };
const OUT = { DATE: 1, EMP: 2, NAME: 3, DEPT: 4, CAT: 5, REASON: 6, OUT: 7, RET: 8, DUR: 9, STATUS: 10, PHOTO_OUT: 11, PHOTO_RET: 12, WIDTH: 12 };
const OUT_HEADERS = ['วันที่', 'รหัสพนักงาน', 'ชื่อ-สกุล', 'แผนก', 'ประเภท', 'รายละเอียด/ภารกิจ', 'เวลาออก', 'เวลากลับ', 'ระยะเวลา (นาที)', 'สถานะ', 'ภาพตอนออก', 'ภาพตอนกลับ'];

// ล้างข้อมูลทดสอบ: ล้างได้เฉพาะรายการที่ลงวันที่ไม่เกินวันนี้เท่านั้น
// กันเผลอกดล้างข้อมูลจริงหลังเริ่มใช้งานจริง 1 ม.ค. 2570  ห้ามเลื่อนวันนี้ถ้ามีข้อมูลจริงแล้ว
const CLEAR_MAX_DATE = '2026-12-31';
const CLEAR_BATCH_MS = 20 * 1000;     // จัดการรูปรอบละกี่วินาที (หน้าเว็บเรียกซ้ำจนครบ)

// ข้อผิดพลาดที่ตั้งใจส่งให้ผู้ใช้เห็น
function UserError(message, extra) { this.message = message; this.extra = extra || {}; }
function fail(message, extra) { throw new UserError(message, extra); }

// =====================================================================
//  ทางเข้า
// =====================================================================
function doGet() {
  // สาธารณะ: ส่งเฉพาะค่าตั้งค่า ไม่มีข้อมูลพนักงาน
  return jsonOut({ ok: true, version: APP_VERSION, config: publicConfig() });
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut({ ok: false, message: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
  }
  try {
    const handler = HANDLERS[String(data.type || '')];
    if (!handler) {
      return jsonOut({ ok: false, outdated: true, message: 'หน้าเว็บเป็นเวอร์ชันเก่า กรุณาปิดแล้วเปิดหน้าเว็บใหม่' });
    }
    return jsonOut(handler(data));
  } catch (err) {
    if (err instanceof UserError) return jsonOut(Object.assign({ ok: false, message: err.message }, err.extra));
    const code = 'E-' + Utilities.formatDate(new Date(), TZ, 'HHmmss');
    console.error(code + ' ' + (err && err.stack ? err.stack : err));
    if (/lock|timeout|ล็อก/i.test(String(err))) {
      return jsonOut({ ok: false, retry: true, message: 'มีคนใช้งานพร้อมกันจำนวนมาก กรุณากดลองใหม่อีกครั้ง' });
    }
    return jsonOut({ ok: false, retry: true, message: 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่ (รหัส ' + code + ')' });
  }
}

const HANDLERS = {
  login: handleLogin,
  logout: handleLogout,
  change_password: handleChangePassword,
  me: handleMe,
  scan: handleScan,
  outing: handleOuting,
  line_code: handleLineCode,
  line_unlink: handleLineUnlink,
  line_bot: handleLineBot,
  admin_verify: (d) => { requireAdmin(d); return { ok: true }; },
  admin_change_pin: handleAdminChangePin,
  admin_data: handleAdminData,
  admin_photo: handleAdminPhoto,
  admin_record: handleAdminRecord,
  admin_review: handleAdminReview,
  admin_reset_device: handleAdminResetDevice,
  admin_save_employee: handleAdminSaveEmployee,
  admin_delete_employee: handleAdminDeleteEmployee,
  admin_delete_log: handleAdminDeleteLog,
  admin_set_config: handleAdminSetConfig,
  admin_clear_preview: handleAdminClearPreview,
  admin_clear_run: handleAdminClearRun,
  admin_clear_photos: handleAdminClearPhotos,
  admin_clear_undo: handleAdminClearUndo,
  admin_save_announcement: handleAdminSaveAnnouncement,
  admin_toggle_announcement: handleAdminToggleAnnouncement,
  admin_delete_announcement: handleAdminDeleteAnnouncement
};

// =====================================================================
//  ค่าตั้งค่า
// =====================================================================
function getConfig() {
  const props = PropertiesService.getScriptProperties();
  const c = {};
  CONFIG_KEYS.forEach((k) => {
    const v = props.getProperty(k);
    c[k] = (v === null || v === '') ? DEFAULTS[k] : String(v);
  });
  const kpi = kpiPeriod(c.KPI_START, c.KPI_END);
  return {
    coopLat: Number(c.COOP_LAT),
    coopLng: Number(c.COOP_LNG),
    radiusM: Number(c.GEO_RADIUS_M) || 120,
    maxAccuracyM: Number(c.GEO_MAX_ACCURACY_M) || 100,
    geoEnforced: c.GEO_ENFORCED.toLowerCase() !== 'false',
    photoRequired: c.PHOTO_REQUIRED.toLowerCase() !== 'false',
    workStart: c.WORK_START,
    workEnd: c.WORK_END,
    afternoonStart: c.AFTERNOON_START,
    scanOpen: c.SCAN_OPEN,
    scanClose: c.SCAN_CLOSE,
    checkoutClose: c.CHECKOUT_CLOSE,
    outingStart: c.OUTING_START,
    outingEnd: c.OUTING_END,
    minCheckoutGapMins: MIN_CHECKOUT_GAP_MINS,
    minOutingReturnMins: MIN_OUTING_RETURN_MINS,
    kpiStart: kpi.start,
    kpiEnd: kpi.end,
    kpiCustom: kpi.custom,
    kpiLate: Number(c.KPI_LATE),
    kpiEarly: Number(c.KPI_EARLY),
    pdpaVersion: PDPA_VERSION,
    lineEnabled: Boolean(props.getProperty('LINE_KEY'))
  };
}
function publicConfig() { return getConfig(); }

function validDateStr(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(5, 7)) >= 1 && Number(v.slice(5, 7)) <= 12 &&
    Number(v.slice(8)) >= 1 && shiftDate(v, 0) === v;
}
// รอบประเมิน KPI: ทุกคน (พนักงานและผู้ดูแล) คิดคะแนนจากช่วงวันเดียวกัน
function kpiPeriod(start, end) {
  if (validDateStr(start) && validDateStr(end) && start <= end) return { start, end, custom: true };
  const y = todayStr().slice(0, 4);
  return { start: y + '-01-01', end: y + '-12-31', custom: false };
}

// =====================================================================
//  ชีต
// =====================================================================
function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheetWithHeaders(name, headers) {
  let sh = ss().getSheetByName(name);
  if (!sh) {
    sh = ss().insertSheet(name);
    sh.appendRow(headers);
    return sh;
  }
  // ชีตเก่าที่มีคอลัมน์ไม่พอ (เช่น ลบคอลัมน์ว่างทิ้ง) เพิ่มคอลัมน์ให้เอง กันระบบล่ม
  if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
  const first = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  headers.forEach((h, i) => {
    if (h && !first[i]) sh.getRange(1, i + 1).setValue(h);
  });
  return sh;
}

function readRows(sh, width) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  // อ่านเท่าที่ชีตมีคอลัมน์ แล้วเติมช่องว่างให้ครบ (ชีตเก่าอาจมีคอลัมน์น้อยกว่า)
  const w = Math.min(width, sh.getMaxColumns());
  return sh.getRange(2, 1, last - 1, w).getValues().map((r) => (w < width ? r.concat(new Array(width - w).fill('')) : r));
}

// เขียนเป็นข้อความเสมอ กัน Google Sheets แปลงวันที่/เวลาเอง
function writeRow(sh, rowNum, values) {
  const r = sh.getRange(rowNum, 1, 1, values.length);
  r.setNumberFormat('@');
  r.setValues([values.map((v) => (v === null || v === undefined) ? '' : String(v))]);
}
function writeCells(sh, rowNum, col, values) {
  const r = sh.getRange(rowNum, col, 1, values.length);
  r.setNumberFormat('@');
  r.setValues([values.map((v) => (v === null || v === undefined) ? '' : String(v))]);
}
function appendRowText(sh, values) { writeRow(sh, sh.getLastRow() + 1, values); }

function audit(actor, action, detail) {
  const sh = sheetWithHeaders(SHEET_AUDIT, ['วันเวลา', 'ผู้ทำ', 'การกระทำ', 'รายละเอียด']);
  appendRowText(sh, [Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), actor, action, detail]);
}

function loadEmployees() {
  const sh = sheetWithHeaders(SHEET_EMP, EMP_HEADERS);
  return { sh, rows: readRows(sh, EMP.WIDTH) };
}
function empFromRow(r, idx) {
  const emp = {
    row: idx + 2,
    id: normId(r[EMP.ID - 1]),
    name: String(r[EMP.NAME - 1] || '').trim(),
    dept: String(r[EMP.DEPT - 1] || '').trim(),
    deviceId: String(r[EMP.DEVICE - 1] || '').trim(),
    pwHash: String(r[EMP.PWHASH - 1] || '').trim(),
    salt: String(r[EMP.SALT - 1] || '').trim(),
    tokenHash: String(r[EMP.TOKEN - 1] || '').trim(),
    model: String(r[EMP.MODEL - 1] || '').trim(),
    opened: String(r[EMP.OPENED - 1] || '').trim()
  };
  emp.places = readPlaces(emp, r[EMP.PLACES - 1]);
  return emp;
}

// ---------------------------------------------------------------------
//  เบราว์เซอร์แต่ละตัวเก็บรหัสเครื่องของตัวเอง เว็บจึงไม่รู้แน่ชัดว่า 2 เบราว์เซอร์อยู่ในมือถือเครื่องเดียวกัน
//  ระบบจึงเทียบระบบปฏิบัติการและรุ่นที่หน้าเว็บอ่านได้เอง:
//    ต่างกันชัดเจน = มือถืออีกเครื่อง (ใช้กฎย้ายเครื่อง)   ตรงกันหรือไม่ทราบรุ่น = เครื่องเดิม (เข้าได้ และจดประวัติไว้)
//  คอลัมน์ K เก็บทุกที่ที่เข้าใช้: d รหัสเครื่อง, t token (เข้ารหัสแล้ว), o ระบบ, m รุ่น, b เบราว์เซอร์, a วันที่เพิ่ม, l ใช้ล่าสุด, s รุ่นตรงกับมือถือของใคร
//  คอลัมน์ E และ H คือที่ที่เข้าสู่ระบบล่าสุด  ข้อมูลเดิมก่อนมีคอลัมน์ K จึงใช้ต่อได้เลย
// ---------------------------------------------------------------------
function readPlaces(emp, raw) {
  if (!emp.deviceId) return [];
  let list = [];
  try {
    const v = JSON.parse(String(raw || '[]'));
    if (Array.isArray(v)) list = v.filter((p) => p && validDeviceId(p.d));
  } catch (e) { /* ข้อมูลเสีย ใช้เฉพาะคอลัมน์ E และ H */ }
  let main = list.find((p) => p.d === emp.deviceId);
  if (!main) {
    main = { d: emp.deviceId, o: osOf(emp.opened), m: '', b: emp.opened };
    list.push(main);
  }
  main.t = emp.tokenHash;
  return list;
}
function placeOf(emp, deviceId) {
  const id = String(deviceId || '').trim();
  return emp.places.find((p) => p.d === id) || null;
}
function osOf(browser) {
  return /iPhone/i.test(browser) ? 'iPhone' : /Android/i.test(browser) ? 'Android' : '';
}
// iPhone ที่เปิดแบบเว็บเดสก์ท็อปจะอ่านรุ่นได้เป็น iPad จึงถือว่าไม่ทราบรุ่น
function autoModel(v) {
  const m = cleanModel(v);
  return m === 'iPad' ? '' : m;
}
function phoneDiffers(a, b) {
  return Boolean((a.o && b.o && a.o !== b.o) || (a.m && b.m && a.m !== b.m));
}
function isOtherPhone(places, here) {
  if (places.some((p) => p.m && p.m === here.m && !phoneDiffers(p, here))) return false;
  return places.some((p) => phoneDiffers(p, here));
}
function trimPlaces(list, keepId) {
  const out = list.slice();
  while (out.length > MAX_PLACES) {
    let drop = -1;
    out.forEach((p, i) => { if (p.d !== keepId && (drop < 0 || String(p.l || '') < String(out[drop].l || ''))) drop = i; });
    out.splice(drop, 1);
  }
  return out;
}
// บันทึก token และข้อมูลทุกที่ของพนักงาน 1 คน (ต้องอยู่ใน withLock)
function savePlaces(sh, emp) {
  const main = placeOf(emp, emp.deviceId);
  writeCells(sh, emp.row, EMP.TOKEN, [(main && main.t) || '']);
  writeCells(sh, emp.row, EMP.PLACES, [JSON.stringify(emp.places)]);
}
function findEmp(rows, empId) {
  const id = normId(empId);
  for (let i = 0; i < rows.length; i++) {
    if (normId(rows[i][EMP.ID - 1]) === id && id) return empFromRow(rows[i], i);
  }
  return null;
}
function publicEmp(emp) { return { id: emp.id, name: emp.name, dept: emp.dept }; }

// รุ่นมือถือที่พนักงานยืนยัน/แก้เอง หรือที่หน้าเว็บเดาให้ (ข้อความสั้น ๆ ไม่เกิน 60 ตัว)
// ตัดเครื่องหมาย = + - @ ตัวแรกออก กัน Google Sheets มองเป็นสูตร
function cleanModel(v) {
  return String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+/, '').slice(0, 60);
}

function loadHolidays() {
  const sh = sheetWithHeaders(SHEET_HOL, ['วันที่ (yyyy-MM-dd)', 'ชื่อวันหยุด']);
  return readRows(sh, 2).map((r) => ({ date: fmtDate(r[0]), name: String(r[1] || '').trim() })).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date));
}

function isDayOff(dateStr, holidays) {
  const parts = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay(); // 0 = อาทิตย์
  if (dow === 0 || dow === 6) return true;
  return holidays.some((h) => h.date === dateStr);
}

// =====================================================================
//  ความปลอดภัย: hash, token, จำกัดจำนวนครั้ง
// =====================================================================
function sha256Hex(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}
function hashPassword(password, salt) {
  let h = salt + ':' + password;
  for (let i = 0; i < 300; i++) h = sha256Hex(salt + h);
  return h;
}
function newSecret() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function checkLockout(key, max, message) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get('fail:' + key) || 0);
  if (n >= (max || MAX_FAILS)) fail(message || 'ใส่รหัสผิดเกิน ' + MAX_FAILS + ' ครั้ง ระบบล็อกไว้ 15 นาที กรุณารอแล้วลองใหม่');
}
function recordFail(key) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get('fail:' + key) || 0) + 1;
  c.put('fail:' + key, String(n), LOCKOUT_SEC);
  return MAX_FAILS - n;
}
function clearFails(key) { CacheService.getScriptCache().remove('fail:' + key); }

function requireAdmin(d) {
  const saved = String(PropertiesService.getScriptProperties().getProperty('ADMIN_PIN') || '').trim();
  if (!saved) fail('ยังไม่ได้ตั้งรหัส ADMIN_PIN ใน Apps Script (Project Settings > Script properties)');
  // นับ PIN ผิดแยกรายเครื่อง คนอื่นใส่ผิดจึงไม่ทำให้เครื่องของผู้ดูแลถูกล็อก
  // เครื่องที่ยังไม่เคยเข้าได้ มียอดรวมกันอีกชั้น กันคนเปลี่ยนรหัสเครื่องไปเรื่อยๆ เพื่อเดา PIN
  const dev = validDeviceId(d.deviceId) ? sha256Hex(String(d.deviceId)).slice(0, 16) : '';
  const known = Boolean(dev) && adminDevices().indexOf(dev) >= 0;
  const own = 'pin:' + (dev || 'none');
  checkLockout(own);
  if (!known) {
    checkLockout('pin:new', MAX_FAILS_NEW_DEVICES, 'มีการใส่ PIN ผิดหลายครั้งจากหลายเครื่อง ระบบพักการเข้าจากเครื่องใหม่ไว้ 15 นาที ' +
      'กรุณาใช้เครื่องที่เคยเข้าเมนูผู้ดูแลแล้ว หรือรอแล้วลองใหม่');
  }
  if (String(d.pin || '').trim() !== saved) {
    const left = recordFail(own);
    if (!known) recordFail('pin:new');
    fail(left > 0 ? 'รหัส PIN ผู้ดูแลไม่ถูกต้อง (เหลือ ' + left + ' ครั้ง)' : 'ใส่ PIN ผิดเกิน ' + MAX_FAILS + ' ครั้ง ระบบล็อกเครื่องนี้ไว้ 15 นาที');
  }
  clearFails(own);
  if (dev && !known) saveAdminDevices([dev].concat(adminDevices()));
}

// เครื่องที่เคยใส่ PIN ถูก (เก็บเป็นรหัสย่อ อ่านกลับเป็นรหัสเครื่องไม่ได้)
function adminDevices() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_DEVICES') || '').split(',').filter(Boolean);
}
function saveAdminDevices(list) {
  PropertiesService.getScriptProperties().setProperty('ADMIN_DEVICES', list.slice(0, MAX_ADMIN_DEVICES).join(','));
}

// รหัสผ่านพนักงานก็นับแยก: มือถือที่ผูกไว้แล้วไม่ถูกล็อกตามเครื่องอื่นที่มาเดารหัส
function loginLockKey(emp, deviceId) {
  return (placeOf(emp, deviceId) ? 'login-own:' : 'login:') + emp.id;
}

// =====================================================================
//  รหัสเข้าใช้ครั้งแรก: ผู้ดูแลออกให้ตอนเพิ่มพนักงานหรือกดรีเซ็ต
//  กันคนอื่นชิงตั้งรหัสผ่านของบัญชีที่ยังไม่มีใครใช้  เก็บเฉพาะค่าที่เข้ารหัสแล้ว
// =====================================================================
function issueFirstCode(empId) {
  const code = ('00000' + (parseInt(sha256Hex(newSecret()).slice(0, 12), 16) % 1000000)).slice(-6);
  PropertiesService.getScriptProperties().setProperty('FIRSTCODE_' + empId, sha256Hex(empId + ':' + code) + '|' + Date.now());
  return code;
}
function firstCodeState(empId, code) {
  const p = String(PropertiesService.getScriptProperties().getProperty('FIRSTCODE_' + empId) || '').split('|');
  if (!p[0] || Date.now() - Number(p[1]) > FIRST_CODE_DAYS * 86400000) return 'none';
  return sha256Hex(empId + ':' + String(code || '').trim()) === p[0] ? 'ok' : 'wrong';
}
function clearFirstCode(empId) { PropertiesService.getScriptProperties().deleteProperty('FIRSTCODE_' + empId); }

function validDeviceId(id) { return /^[A-Za-z0-9-]{12,80}$/.test(String(id || '')); }

// ตรวจ token + เครื่อง แล้วคืนข้อมูลพนักงาน
function requireEmployee(d) {
  const token = String(d.token || '');
  const deviceId = String(d.deviceId || '').trim();
  if (!token) fail('กรุณาเข้าสู่ระบบก่อน', { needLogin: true });
  const th = sha256Hex(token);
  const { rows } = loadEmployees();
  for (let i = 0; i < rows.length; i++) {
    const emp = empFromRow(rows[i], i);
    const place = emp.places.find((p) => p.t && p.t === th);
    if (place) {
      if (place.d !== deviceId) {
        fail('บัญชีนี้ใช้ได้เฉพาะมือถือที่ผูกไว้ กรุณาเข้าสู่ระบบใหม่ หรือแจ้งผู้ดูแลให้รีเซ็ตเครื่อง', { needLogin: true });
      }
      return emp;
    }
  }
  fail('หมดเวลาเข้าสู่ระบบ หรือผู้ดูแลรีเซ็ตบัญชีแล้ว กรุณาเข้าสู่ระบบใหม่', { needLogin: true });
}

// =====================================================================
//  พนักงาน: login / logout / เปลี่ยนรหัสผ่าน / ข้อมูลของฉัน
// =====================================================================
function handleLogin(d) {
  const empId = normId(d.empId);
  const password = String(d.password || '');
  const deviceId = String(d.deviceId || '').trim();
  if (!empId || !password) fail('กรุณากรอกรหัสพนักงานและรหัสผ่าน');
  if (!validDeviceId(deviceId)) fail('ไม่พบรหัสเครื่อง กรุณาโหลดหน้าเว็บใหม่');

  const res = withLock(() => {
    const { sh, rows } = loadEmployees();
    const emp = findEmp(rows, empId);
    if (!emp) { checkLockout('login:' + empId); recordFail('login:' + empId); fail('รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง'); }
    const lockKey = loginLockKey(emp, deviceId);
    checkLockout(lockKey);

    // มือถือเครื่องนี้ผูกกับคนอื่นอยู่หรือไม่
    for (let i = 0; i < rows.length; i++) {
      const other = empFromRow(rows[i], i);
      if (other.id !== emp.id && placeOf(other, deviceId)) {
        if (emp.pwHash && hashPassword(password, emp.salt) === emp.pwHash) {
          audit(emp.id, 'ไม่ให้เข้า: มือถือเครื่องนี้เป็นของคนอื่น', 'เครื่อง ' + deviceId.slice(-6) + ' ผูกกับ ' + other.id);
        }
        fail('มือถือเครื่องนี้ผูกกับบัญชี ' + other.id + ' อยู่แล้ว (1 เครื่อง ใช้ได้ 1 คน)');
      }
    }

    let firstTime = false;
    if (!emp.pwHash) {
      // เข้าครั้งแรก: ตั้งรหัสผ่านของตัวเอง
      if (password.length < MIN_PASSWORD_LEN) fail('เข้าใช้ครั้งแรก กรุณาตั้งรหัสผ่านอย่างน้อย ' + MIN_PASSWORD_LEN + ' ตัว', { firstTime: true });
      if (emp.deviceId && emp.deviceId !== deviceId) fail('บัญชีนี้ผูกกับมือถือเครื่องอื่นแล้ว กรุณาแจ้งผู้ดูแลให้กด “รีเซ็ตเครื่อง/รหัสผ่าน”');
      if (!emp.deviceId) {
        const st = firstCodeState(emp.id, d.firstCode);
        if (st === 'none') fail('บัญชีนี้ยังไม่ได้ตั้งรหัสผ่าน กรุณาขอรหัสเข้าใช้ครั้งแรก (6 หลัก) จากผู้ดูแล', { needCode: true });
        if (!String(d.firstCode || '').trim()) fail('กรุณาใส่รหัสเข้าใช้ครั้งแรก (6 หลัก) ที่ได้จากผู้ดูแล', { needCode: true });
        if (st !== 'ok') {
          const left = recordFail(lockKey);
          fail(left > 0 ? 'รหัสเข้าใช้ครั้งแรกไม่ถูกต้อง (เหลือ ' + left + ' ครั้ง)' : 'ใส่รหัสผิดเกิน ' + MAX_FAILS + ' ครั้ง ระบบล็อกไว้ 15 นาที', { needCode: true });
        }
      }
      emp.salt = newSecret().slice(0, 16);
      emp.pwHash = hashPassword(password, emp.salt);
      firstTime = true;
    } else if (hashPassword(password, emp.salt) !== emp.pwHash) {
      const left = recordFail(lockKey);
      fail(left > 0 ? 'รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง (เหลือ ' + left + ' ครั้ง)' : 'ใส่รหัสผิดเกิน ' + MAX_FAILS + ' ครั้ง ระบบล็อกไว้ 15 นาที');
    }
    // รหัสผ่านถูก: ที่เดิมหรือเบราว์เซอร์อื่นในมือถือเครื่องเดิม เข้าได้เลย และที่อื่นไม่ถูกออกจากระบบ
    // มือถืออีกเครื่อง: ย้ายเองได้ 1 ครั้งทุก DEVICE_SELF_MOVE_DAYS วัน เครื่องเดิมออกจากระบบ  เกินกว่านั้นต้องให้ผู้ดูแลรีเซ็ต
    const here = { o: osOf(d.browser), m: autoModel(d.phone) };
    const known = placeOf(emp, deviceId);
    const oldTail = emp.deviceId.slice(-6);
    let movedDevice = false;
    let switchedBack = false;
    let similar = '';
    if (!known && isOtherPhone(emp.places, here)) {
      const props = PropertiesService.getScriptProperties();
      const moveKey = 'DEVMOVE_' + emp.id;
      const prevKey = 'DEVPREV_' + emp.id;   // รหัสเครื่องของมือถือที่ผูกไว้ก่อนหน้า (คั่นด้วย ,)
      const last = props.getProperty(moveKey);
      const daysSince = last ? (Date.now() - Number(last)) / 86400000 : Infinity;
      if (String(props.getProperty(prevKey) || '').split(',').indexOf(deviceId) >= 0) {
        switchedBack = true;   // กลับไปใช้มือถือเครื่องก่อนหน้าของตัวเอง ไม่นับเป็นการย้าย
      } else if (daysSince < DEVICE_SELF_MOVE_DAYS) {
        const nextDate = Utilities.formatDate(new Date(Number(last) + DEVICE_SELF_MOVE_DAYS * 86400000), TZ, 'dd/MM/yyyy');
        fail('บัญชีนี้ใช้กับมือถืออีกเครื่องอยู่ และเพิ่งย้ายไปเมื่อไม่นานนี้ กรุณาใช้มือถือเครื่องนั้น ' +
          'หรือแจ้งผู้ดูแลให้กด “รีเซ็ตเครื่อง/รหัสผ่าน” (ย้ายเองได้อีกครั้งวันที่ ' + nextDate + ')');
      } else {
        props.setProperty(moveKey, String(Date.now()));
        movedDevice = true;
      }
      props.setProperty(prevKey, emp.places.map((p) => p.d).join(','));
      emp.places = [];
      // รุ่นตรงกับมือถือของพนักงานคนอื่น: อาจเป็นเรื่องบังเอิญ จดไว้ให้ผู้ดูแลดูเท่านั้น ไม่ห้ามเข้า
      if (here.m) {
        similar = rows.map(empFromRow).filter((x) => x.id && x.id !== emp.id && x.places.some((p) => p.m === here.m && !phoneDiffers(p, here)))
          .map((x) => x.id).slice(0, 3).join(', ');
      }
    }
    clearFails(lockKey);
    if (firstTime) clearFirstCode(emp.id);
    const token = newSecret();
    const model = cleanModel(d.model) || (movedDevice || switchedBack ? '' : emp.model);
    const opened = cleanModel(d.browser);
    const place = {
      d: deviceId, t: sha256Hex(token), o: here.o || (known && known.o) || '', m: here.m || (known && known.m) || '', b: opened,
      a: (known && known.a) || todayStr(), l: todayStr()
    };
    if (similar || (known && known.s)) place.s = similar || known.s;
    const added = !known && !firstTime && !movedDevice && !switchedBack;
    const places = trimPlaces(emp.places.filter((p) => p.d !== deviceId).concat(place), deviceId);
    writeCells(sh, emp.row, EMP.DEVICE, [deviceId, emp.pwHash, emp.salt, place.t, model, opened, JSON.stringify(places)]);
    if (added) audit(emp.id, 'เข้าใช้จากเบราว์เซอร์อื่นในมือถือ', 'เครื่อง ' + deviceId.slice(-6) + ' | ' + opened + ' | ' + (place.m ? 'รุ่น ' + place.m : 'ไม่ทราบรุ่น'));
    if (firstTime) audit(emp.id, 'ลงทะเบียนครั้งแรก', 'ผูกเครื่อง ' + deviceId.slice(-6) + (model ? ' | รุ่น ' + model : ''));
    if (switchedBack) audit(emp.id, 'สลับกลับมือถือเครื่องก่อนหน้า', 'เครื่อง ' + oldTail + ' → ' + deviceId.slice(-6) + ' | ' + String(d.browser || '').slice(0, 40));
    if (movedDevice) audit(emp.id, 'ย้ายเครื่องเอง (ใช้รหัสผ่าน)', 'เครื่องเดิม ' + oldTail + ' → เครื่องใหม่ ' + deviceId.slice(-6) + ' | ' + String(d.browser || '').slice(0, 40) + (model ? ' | รุ่น ' + model : '') + (similar ? ' | รุ่นตรงกับมือถือของ ' + similar : ''));
    return { ok: true, token, firstTime, movedDevice, switchedBack, profile: publicEmp(emp) };
  });
  res.pdpaOk = hasConsent(res.profile, deviceId) || recordConsent(res.profile, d);
  return res;
}

function handleLogout(d) {
  const emp = requireEmployee(d);
  return withLock(() => {
    const { sh, rows } = loadEmployees();
    const cur = findEmp(rows, emp.id);
    const place = cur && placeOf(cur, d.deviceId);
    if (place) { place.t = ''; savePlaces(sh, cur); }   // ออกเฉพาะที่นี่
    return { ok: true };
  });
}

function handleChangePassword(d) {
  const emp = requireEmployee(d);
  const cur = String(d.currentPassword || '');
  const next = String(d.newPassword || '');
  checkLockout(loginLockKey(emp, d.deviceId));
  if (hashPassword(cur, emp.salt) !== emp.pwHash) {
    recordFail(loginLockKey(emp, d.deviceId));
    fail('รหัสผ่านเดิมไม่ถูกต้อง');
  }
  if (next.length < MIN_PASSWORD_LEN) fail('รหัสผ่านใหม่ต้องมีอย่างน้อย ' + MIN_PASSWORD_LEN + ' ตัว');
  return withLock(() => {
    const { sh, rows } = loadEmployees();
    const now = findEmp(rows, emp.id);
    if (!now) fail('ไม่พบรหัสพนักงาน');
    const salt = newSecret().slice(0, 16);
    writeCells(sh, now.row, EMP.PWHASH, [hashPassword(next, salt), salt]);
    // เปลี่ยนรหัสผ่านแล้ว ที่อื่นต้องเข้าสู่ระบบใหม่ เหลือเฉพาะที่ที่กดเปลี่ยน
    now.places.forEach((p) => { if (p.d !== String(d.deviceId || '').trim()) p.t = ''; });
    savePlaces(sh, now);
    return { ok: true, message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว' };
  });
}

// จดวันที่ใช้ล่าสุดและรุ่นที่หน้าเว็บอ่านได้ ของที่ที่กำลังใช้ (เขียนชีตไม่เกินวันละครั้งต่อที่ เว้นแต่รุ่นเปลี่ยน)
// พนักงานที่ผูกเครื่องไว้ก่อนมีช่องรุ่นมือถือ: เติมช่องรุ่นให้ครั้งเดียว (ไม่ทับค่าที่มีแล้ว)
function touchPlace(emp, d) {
  const model = cleanModel(d.model), auto = autoModel(d.model), os = osOf(d.browser), today = todayStr();
  const stale = (p) => p && (p.l !== today || (auto && p.m !== auto) || (os && p.o !== os));
  const needModel = Boolean(model && !emp.model && emp.deviceId === String(d.deviceId || '').trim());
  if (!needModel && !stale(placeOf(emp, d.deviceId))) return;
  try {
    withLock(() => {
      const { sh, rows } = loadEmployees();
      const cur = findEmp(rows, emp.id);
      if (!cur) return;
      if (needModel && !cur.model && cur.deviceId === emp.deviceId) writeCells(sh, cur.row, EMP.MODEL, [model, cleanModel(d.browser)]);
      const p = placeOf(cur, d.deviceId);
      if (!stale(p)) return;
      p.l = today;
      if (auto) p.m = auto;
      if (os) p.o = os;
      if (!p.b) p.b = cleanModel(d.browser);
      savePlaces(sh, cur);
    });
  } catch (e) { console.warn('touchPlace: ' + e); }
}

function minStr(a, b) { return a < b ? a : b; }
function handleMe(d) {
  const emp = requireEmployee(d);
  const today = todayStr();
  const cfg = publicConfig();
  const since = minStr(shiftDate(today, -62), cfg.kpiStart);   // ต้องครบรอบ KPI คะแนนจึงตรงกับที่ผู้ดูแลเห็น
  const logs = readLogs().filter((l) => l.empId === emp.id && l.date >= since);
  const outings = readOutings().filter((o) => o.empId === emp.id && o.date >= since);
  const pdpaOk = hasConsent(emp, d.deviceId) || recordConsent(emp, d);
  touchPlace(emp, d);
  return { ok: true, pdpaOk, profile: publicEmp(emp), today, logs, outings, holidays: loadHolidays(), announcements: activeAnnouncements(today), lineLinked: lineLinks().some((l) => l.empId === emp.id), config: cfg, serverTime: nowTimeStr() };
}

// =====================================================================
//  สแกนเข้า/ออกงาน
// =====================================================================
function handleScan(d) {
  const emp = requireEmployee(d);
  ensureConsent(emp, d);
  const cfg = getConfig();
  const qr = normId(d.qrCode);
  if (qr && qr !== emp.id) fail('บัตรที่สแกน (' + qr + ') ไม่ใช่บัตรของ ' + emp.id + ' ไม่อนุญาตให้สแกนแทนกัน');
  const geo = checkGeo(d, cfg);

  const date = todayStr();
  const time = nowTimeStr();
  const mins = parseMins(time);

  const dayOffNow = isDayOff(date, loadHolidays());
  const reasonCode = REASON_CODES[String(d.inReason || '')] ? String(d.inReason) : '';
  // หน้าเว็บบอกมาด้วยว่าตั้งใจลง "เข้า" หรือ "ออก"  ถ้าไม่ตรงกับในชีตจะไม่บันทึก (หน้าเว็บรุ่นเก่าไม่ส่งมา ใช้แบบเดิม)
  const expect = d.expect === 'in' || d.expect === 'out' ? d.expect : '';

  // ตรวจเบื้องต้นก่อนอัปโหลดรูป (ไม่ถือคิว)
  const planned = decideAction(findLog(readLogRows(), date, emp.id), mins, cfg, dayOffNow, reasonCode, expect);

  // ถ่ายรูปเฉพาะตอนเข้างาน  เลิกงานสแกนบัตรอย่างเดียว (ถ้าหน้าเว็บรุ่นเก่าส่งรูปมา จะไม่เก็บ)
  const photo = planned === 'in' ? checkPhoto(d, cfg) : '';
  const photoUrl = photo ? savePhotoToDrive(photo, date, time, emp.id) : '';
  try {
    return withLock(() => {
      const logSh = sheetWithHeaders(SHEET_LOG, LOG_HEADERS);
      const found = findLog(readLogRows(logSh), date, emp.id);
      const dayOff = isDayOff(date, loadHolidays());
      const action = decideAction(found, mins, cfg, dayOff, reasonCode, expect);
      if (action !== planned) fail('ข้อมูลของวันนี้เพิ่งถูกแก้ไข กรุณาสแกนใหม่อีกครั้ง', { retry: true });
      const distTxt = geo.distance === null ? '-' : geo.distance;
      const coordsTxt = geo.coords || '-';

      if (action === 'in') {
        // เข้าตรงเวลา/วันหยุด ไม่ต้องมีเหตุผล  มาสาย ไม่ต้องรอตรวจ  กรณีอื่นรอผู้ดูแลตรวจ
        const isLate = !dayOff && mins > parseMins(cfg.workStart);
        const reason = isLate ? REASON_CODES[reasonCode] : '';
        const review = (reason && reason !== REASON.LATE) ? REVIEW.PENDING : '';
        const status = inStatusText(mins, cfg, dayOff, reason, review);
        if (found) {
          writeCells(logSh, found.row, LOG.IN, [time, status]);
          writeCells(logSh, found.row, LOG.DIST, [distTxt, coordsTxt, photoUrl]);
          writeCells(logSh, found.row, LOG.REASON, [reason, review]);
        } else {
          appendRowText(logSh, [date, emp.id, emp.name, emp.dept, time, status, '', '', distTxt, coordsTxt, photoUrl, '', '', reason, review]);
        }
        return { ok: true, action: 'in', date, time, status, dayOff, inReason: reason, review };
      }

      const status = outStatusText(mins, cfg, dayOff);
      if (action === 'forgot_out') {
        // ลืมสแกนเข้าตอนเช้า: เก็บเวลานี้เป็น "เวลาออก" แล้วให้ผู้ดูแลเติมเวลาเข้า
        const inSt = 'ไม่มีเวลาเข้า (ลืมสแกน รอผู้ดูแลตรวจ)';
        const note = 'ลืมสแกนเข้า ลงเวลาออก ' + time + ' น. รอผู้ดูแลเติมเวลาเข้า';
        if (found) {
          writeCells(logSh, found.row, LOG.IN_ST, [inSt, time, status, distTxt, coordsTxt]);
          writeCells(logSh, found.row, LOG.PHOTO_OUT, ['', (found.note ? found.note + ' | ' : '') + note, REASON.FORGOT, REVIEW.PENDING]);
        } else {
          appendRowText(logSh, [date, emp.id, emp.name, emp.dept, '', inSt, time, status, distTxt, coordsTxt, '', '', note, REASON.FORGOT, REVIEW.PENDING]);
        }
        closeOpenOutings(emp.id, date, time, 'กลับพร้อมเลิกงาน');
        return { ok: true, action: 'out', forgotIn: true, date, time, status, dayOff, inReason: REASON.FORGOT, review: REVIEW.PENDING };
      }
      writeCells(logSh, found.row, LOG.OUT, [time, status]);
      closeOpenOutings(emp.id, date, time, 'กลับพร้อมเลิกงาน');
      return { ok: true, action: 'out', date, time, status, dayOff };
    });
  } catch (err) {
    trashPhoto(photoUrl);
    throw err;
  }
}

// ตัดสินว่าเป็น เข้า / ออก / ลืมสแกนเข้า-ลงออกเลย (เซิร์ฟเวอร์ตัดสินเอง ไม่เชื่อค่าจากมือถือ)
function decideAction(found, mins, cfg, dayOff, reasonCode, expect) {
  const inT = found ? found.checkIn : '';
  const outT = found ? found.checkOut : '';
  if (inT && outT) fail('ท่านลงเวลาเข้า–ออกงานวันนี้ครบแล้ว (เข้า ' + inT + ' / ออก ' + outT + ')', { done: true });
  if (expect === 'in' && inT) {
    // เช่น บันทึกเข้าไปแล้วแต่เน็ตหลุดก่อนได้คำตอบ แล้วกดส่งซ้ำ: ห้ามกลายเป็นเวลาออก
    fail('ลงเวลาเข้างานไว้แล้วเมื่อ ' + inT + ' น. ครั้งนี้ไม่ได้บันทึกเพิ่ม หากต้องการลงเวลาเลิกงาน กรุณาสแกนอีกครั้ง',
      { alreadyIn: true, date: found.date, checkIn: inT, statusIn: found.statusIn, inReason: found.reason, review: found.review });
  }
  if (expect === 'out' && !inT && !outT && reasonCode !== 'forgot_out') {
    fail('ไม่พบเวลาเข้างานของวันนี้ในระบบ จึงยังไม่ได้บันทึกเวลาออก กรุณาสแกนใหม่อีกครั้ง', { refresh: true });
  }
  if (mins < parseMins(cfg.scanOpen)) fail('ระบบเปิดให้สแกนตั้งแต่ ' + cfg.scanOpen + ' น.');
  if (!inT) {
    if (outT) fail('วันนี้ลงเวลาออกแล้วเมื่อ ' + outT + ' น. (ไม่มีเวลาเข้า) รอผู้ดูแลตรวจ หากผิดพลาดกรุณาแจ้งผู้ดูแล', { done: true });
    // สแกนครั้งแรกหลังเวลาเข้างาน ต้องเลือกเหตุผลก่อน (กันนับสายผิด เช่น ลืมสแกนเช้าแล้วมาสแกนตอนเย็น)
    if (!dayOff && mins > parseMins(cfg.workStart) && !reasonCode) {
      fail('กรุณาเลือกเหตุผลที่สแกนเข้าหลัง ' + cfg.workStart + ' น. (หากไม่เห็นหน้าต่างให้เลือก กรุณาปิดแล้วเปิดหน้าเว็บใหม่)', { needReason: true });
    }
    if (reasonCode === 'forgot_out') {
      if (mins > parseMins(cfg.checkoutClose)) fail('หมดเวลาสแกนออกงานของวันนี้ กรุณาแจ้งผู้ดูแลบันทึกให้');
      return 'forgot_out';
    }
    if (mins > parseMins(cfg.scanClose)) fail('หลัง ' + cfg.scanClose + ' น. สแกนเข้างานไม่ได้ หากมีเหตุจำเป็นกรุณาแจ้งผู้ดูแล');
    return 'in';
  }
  if (mins > parseMins(cfg.checkoutClose)) fail('หมดเวลาสแกนออกงานของวันนี้ กรุณาแจ้งผู้ดูแลบันทึกให้');
  const gap = mins - parseMins(inT);
  if (!isNaN(gap) && gap < MIN_CHECKOUT_GAP_MINS) {
    fail('ลงเวลาเข้างานแล้วเมื่อ ' + inT + ' น. (กันสแกนเบิ้ล: ลงออกได้อีกใน ' + (MIN_CHECKOUT_GAP_MINS - gap) + ' นาที)', { duplicate: true });
  }
  return 'out';
}

// ข้อความสถานะเข้างาน ตามเวลาและเหตุผล
function inStatusText(mins, cfg, dayOff, reason, review) {
  if (dayOff) return 'วันหยุด / OT';
  const start = parseMins(cfg.workStart);
  if (!(mins > start)) return 'ตรงเวลา';
  const pending = review === REVIEW.PENDING ? ' • รอตรวจ' : '';
  if (review !== REVIEW.NO) {
    if (reason === REASON.HALFDAY) {
      const pm = parseMins(cfg.afternoonStart);
      return (mins > pm ? 'ลาครึ่งวันเช้า แต่เข้าสาย (' + fmtMins(mins - pm) + ')' : 'ลาครึ่งวันเช้า') + pending;
    }
    if (reason === REASON.OFFICIAL) return 'ไปราชการ/งานนอกสถานที่ช่วงเช้า' + pending;
    if (reason === REASON.FORGOT) return review === REVIEW.OK ? 'ลืมสแกนเข้า (อนุมัติแล้ว)' : 'ลืมสแกนเข้า (รอผู้ดูแลเติมเวลาจริง)' + pending;
  }
  return 'เข้าสาย (' + fmtMins(mins - start) + ')' + (review === REVIEW.NO ? ' (ไม่อนุมัติ ' + reason + ')' : '');
}
function outStatusText(mins, cfg, dayOff) {
  if (dayOff) return 'วันหยุด / OT';
  return mins < parseMins(cfg.workEnd) ? 'ออกก่อนเวลา (' + fmtMins(parseMins(cfg.workEnd) - mins) + ')' : 'ปกติ';
}

// =====================================================================
//  ออกนอกสำนักงาน / กลับเข้าสำนักงาน (สแกนบัตรอย่างเดียว ไม่ถ่ายรูป)
// =====================================================================
function handleOuting(d) {
  const emp = requireEmployee(d);
  ensureConsent(emp, d);
  const cfg = getConfig();
  const geo = checkGeo(d, cfg);
  const action = d.outingAction === 'return' ? 'return' : 'out';
  const date = todayStr();
  const time = nowTimeStr();
  const mins = parseMins(time);
  const reason = String(d.reason || '').trim().slice(0, 300);
  const category = String(d.category || 'ปฏิบัติงานสหกรณ์').trim().slice(0, 60);

  const check = () => {
    const att = findLog(readLogRows(), date, emp.id);
    const open = findOpenOuting(readOutRows(), date, emp.id);
    if (action === 'out') {
      if (!att || !att.checkIn) fail('กรุณาสแกนเข้างานวันนี้ก่อนแจ้งออกนอกสำนักงาน');
      if (att.checkOut) fail('ท่านลงเวลาเลิกงานวันนี้ไปแล้วเมื่อ ' + att.checkOut + ' น.');
      if (mins < parseMins(cfg.outingStart) || mins > parseMins(cfg.outingEnd)) fail('แจ้งออกนอกสำนักงานได้เฉพาะ ' + cfg.outingStart + ' – ' + cfg.outingEnd + ' น.');
      if (open) fail('ท่านแจ้งออกไปแล้วเมื่อ ' + open.outTime + ' น. กรุณาสแกนกลับก่อน');
      if (reason.length < 3) fail('กรุณาระบุเหตุผลหรือสถานที่อย่างน้อย 3 ตัวอักษร');
    } else {
      if (!open) fail('ไม่พบรายการแจ้งออกของท่านในวันนี้ กรุณาแจ้งออกก่อนสแกนกลับ');
      const gap = mins - parseMins(open.outTime);
      if (!isNaN(gap) && gap < MIN_OUTING_RETURN_MINS) fail('เพิ่งแจ้งออกไปเมื่อ ' + open.outTime + ' น. (รออย่างน้อย ' + MIN_OUTING_RETURN_MINS + ' นาที)');
    }
    return open;
  };
  check();

  return withLock(() => {
    const open = check();
    const outSh = sheetWithHeaders(SHEET_OUT, OUT_HEADERS);
    closeStaleOutings(emp.id, date);
    if (action === 'out') {
      appendRowText(outSh, [date, emp.id, emp.name, emp.dept, category, reason, time, '', 0, 'อยู่นอกสำนักงาน', '', '']);
      return { ok: true, outingAction: 'out', date, time, status: 'อยู่นอกสำนักงาน', geoDistance: geo.distance };
    }
    const mOut = parseMins(open.outTime);
    const dur = (!isNaN(mOut) && mins >= mOut) ? mins - mOut : 0;
    writeCells(outSh, open.row, OUT.RET, [time, dur, 'กลับเข้าสำนักงานแล้ว']);
    return { ok: true, outingAction: 'return', date, time, durationMins: dur, status: 'กลับเข้าสำนักงานแล้ว' };
  });
}

function closeOpenOutings(empId, date, time, status) {
  const sh = ss().getSheetByName(SHEET_OUT);
  if (!sh) return;
  const open = findOpenOuting(readOutRows(sh), date, empId);
  if (!open) return;
  const mOut = parseMins(open.outTime);
  const mNow = parseMins(time);
  const dur = (!isNaN(mOut) && mNow >= mOut) ? mNow - mOut : 0;
  writeCells(sh, open.row, OUT.RET, [time, dur, status]);
}

// ปิดรายการออกนอกพื้นที่ของวันก่อนๆ ที่ลืมสแกนกลับ
function closeStaleOutings(empId, today) {
  const sh = ss().getSheetByName(SHEET_OUT);
  if (!sh) return;
  readOutRows(sh).forEach((o) => {
    if (o.empId === empId && o.date && o.date < today && !o.returnTime) {
      writeCells(sh, o.row, OUT.STATUS, ['ไม่ได้สแกนกลับ']);
      writeCells(sh, o.row, OUT.RET, ['-']);
    }
  });
}

// =====================================================================
//  ผู้ดูแล
// =====================================================================
function handleAdminChangePin(d) {
  requireAdmin(d);
  const next = String(d.newPin || '').trim();
  if (!/^\d{6,12}$/.test(next)) fail('PIN ใหม่ต้องเป็นตัวเลข ' + MIN_PIN_LEN + '–12 หลัก');
  PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', next);
  saveAdminDevices([]);   // เปลี่ยน PIN = ทุกเครื่องต้องใส่ PIN ใหม่ให้ถูกก่อนจึงนับเป็นเครื่องผู้ดูแล
  audit('ผู้ดูแล', 'เปลี่ยน PIN', '');
  return { ok: true, message: 'เปลี่ยนรหัส PIN สำเร็จ' };
}

function handleAdminData(d) {
  requireAdmin(d);
  const today = todayStr();
  const cfg = publicConfig();
  let since = minStr(shiftDate(today, -120), cfg.kpiStart);
  if (validDateStr(String(d.since || ''))) since = minStr(since, String(d.since));
  const { rows } = loadEmployees();
  const employees = rows.map(empFromRow).filter((e) => e.id).map((e) => ({
    id: e.id, name: e.name, dept: e.dept,
    deviceBound: Boolean(e.deviceId), deviceTail: e.deviceId ? e.deviceId.slice(-6) : '', model: e.model, opened: e.opened,
    hasPassword: Boolean(e.pwHash), loggedIn: e.places.some((p) => p.t),
    places: e.places.map((p) => ({ tail: p.d.slice(-6), model: p.m || '', opened: p.b || '', last: p.l || '', similar: p.s || '' })),
    mixedPhones: e.places.some((p) => e.places.some((q) => phoneDiffers(p, q)))
  }));
  return {
    ok: true, today, since, employees,
    logs: readLogs().filter((l) => l.date >= since),
    outings: readOutings().filter((o) => o.date >= since),
    holidays: loadHolidays(),
    announcements: readAnnouncements(),
    config: cfg
  };
}

function handleAdminPhoto(d) {
  requireAdmin(d);
  const id = driveIdFromUrl(String(d.url || ''));
  if (!id) fail('ไม่พบรูป');
  const file = DriveApp.getFileById(id);
  const parents = file.getParents();
  let inFolder = false;
  while (parents.hasNext()) { if (parents.next().getName() === PHOTO_FOLDER) inFolder = true; }
  if (!inFolder) fail('ไม่อนุญาตให้เปิดไฟล์นี้');
  const blob = file.getBlob();
  if (/^text\//.test(blob.getContentType())) {
    const text = blob.getDataAsString();
    if (!isEncryptedText(text)) fail('ไฟล์นี้ไม่ใช่รูป');
    const p = decryptPhoto(text);
    return { ok: true, encrypted: true, dataUrl: 'data:' + p.mime + ';base64,' + Utilities.base64Encode(p.bytes) };
  }
  // รูปเก่าก่อนเปิดการเข้ารหัส
  return { ok: true, encrypted: false, dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

// ผู้ดูแลบันทึก/แก้เวลาแทนพนักงาน (ไม่ผูกเครื่อง ไม่ตรวจ GPS) และเก็บประวัติการแก้ไข
function handleAdminRecord(d) {
  requireAdmin(d);
  const cfg = getConfig();
  const action = d.action === 'out' ? 'out' : 'in';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date) : todayStr();
  const time = /^\d{2}:\d{2}$/.test(String(d.time || '')) ? String(d.time) : nowTimeStr();
  const note = String(d.note || '').trim().slice(0, 200);
  if (note.length < 3) fail('กรุณาระบุเหตุผลที่บันทึกแทน อย่างน้อย 3 ตัวอักษร');
  if (date > todayStr()) fail('บันทึกล่วงหน้าไม่ได้');
  return withLock(() => {
    const emp = findEmp(loadEmployees().rows, d.empId);
    if (!emp) fail('ไม่พบรหัสพนักงาน ' + normId(d.empId));
    const logSh = sheetWithHeaders(SHEET_LOG, LOG_HEADERS);
    const found = findLog(readLogRows(logSh), date, emp.id);
    const mins = parseMins(time);
    const dayOff = isDayOff(date, loadHolidays());
    const tag = ' (ผู้ดูแลบันทึก)';
    let status;
    if (action === 'in') {
      status = (dayOff ? 'วันหยุด / OT' : (mins > parseMins(cfg.workStart) ? 'เข้าสาย (' + fmtMins(mins - parseMins(cfg.workStart)) + ')' : 'ตรงเวลา')) + tag;
    } else {
      status = (dayOff ? 'วันหยุด / OT' : (mins < parseMins(cfg.workEnd) ? 'ออกก่อนเวลา (' + fmtMins(parseMins(cfg.workEnd) - mins) + ')' : 'ปกติ')) + tag;
    }
    const col = action === 'in' ? LOG.IN : LOG.OUT;
    const oldVal = found ? (action === 'in' ? found.checkIn : found.checkOut) : '';
    if (found) {
      writeCells(logSh, found.row, col, [time, status]);
      writeCells(logSh, found.row, LOG.NOTE, [(found.note ? found.note + ' | ' : '') + note]);
      // ผู้ดูแลใส่เวลาเข้าจริงแล้ว: ล้างสถานะ "ลืมสแกนเข้า" ให้คิดสาย/ไม่สายจากเวลาที่ใส่
      if (action === 'in' && found.reason === REASON.FORGOT) writeCells(logSh, found.row, LOG.REASON, ['', '']);
    } else {
      const row = [date, emp.id, emp.name, emp.dept, '', '', '', '', '-', '-', '', '', note, '', ''];
      row[col - 1] = time; row[col] = status;
      appendRowText(logSh, row);
    }
    audit('ผู้ดูแล', 'บันทึกเวลา' + (action === 'in' ? 'เข้า' : 'ออก') + 'แทน', emp.id + ' ' + date + ' ' + (oldVal || '-') + ' → ' + time + ' : ' + note);
    return { ok: true, date, time, status };
  });
}

// ผู้ดูแลตรวจเหตุผลเข้าหลังเวลา: อนุมัติ / ไม่อนุมัติ (นับสาย) / เปลี่ยนเหตุผล / ย้ายเวลาเข้าไปเป็นเวลาออก
function handleAdminReview(d) {
  requireAdmin(d);
  const cfg = getConfig();
  const decision = String(d.decision || '');
  const note = String(d.note || '').trim().slice(0, 200);
  if (['approve', 'reject', 'halfday', 'official', 'late', 'to_out'].indexOf(decision) < 0) fail('คำสั่งไม่ถูกต้อง');
  if (decision !== 'approve' && note.length < 3) fail('กรุณาระบุเหตุผล อย่างน้อย 3 ตัวอักษร');
  return withLock(() => {
    const logSh = sheetWithHeaders(SHEET_LOG, LOG_HEADERS);
    const date = String(d.date || '');
    const found = findLog(readLogRows(logSh), date, normId(d.empId));
    if (!found) fail('ไม่พบรายการ');
    const dayOff = isDayOff(date, loadHolidays());
    const mins = parseMins(found.checkIn);
    let reason = found.reason;
    let review = found.review;
    let label = '';
    if (decision === 'to_out') {
      if (!found.checkIn || found.checkOut) fail('ใช้ได้เฉพาะรายการที่มีเวลาเข้าแต่ยังไม่มีเวลาออก');
      const outSt = outStatusText(mins, cfg, dayOff) + ' (ผู้ดูแลแก้)';
      writeCells(logSh, found.row, LOG.IN, ['', 'ไม่มีเวลาเข้า (ลืมสแกน)', found.checkIn, outSt]);
      writeCells(logSh, found.row, LOG.PHOTO_IN, ['', found.photoIn || found.photoOut]);
      reason = REASON.FORGOT; review = REVIEW.OK;
      label = 'ย้ายเวลา ' + found.checkIn + ' เป็นเวลาออก (ลืมสแกนเข้า)';
    } else {
      if (!found.checkIn && decision !== 'approve' && decision !== 'reject') fail('รายการนี้ไม่มีเวลาเข้า ใช้ปุ่ม "บันทึกเข้า" เพื่อเติมเวลาเข้าจริง');
      if (decision === 'approve') { if (!reason) fail('รายการนี้ไม่มีเหตุผลให้อนุมัติ'); review = REVIEW.OK; }
      if (decision === 'reject') { review = REVIEW.NO; }
      if (decision === 'halfday') { reason = REASON.HALFDAY; review = REVIEW.OK; }
      if (decision === 'official') { reason = REASON.OFFICIAL; review = REVIEW.OK; }
      if (decision === 'late') { reason = REASON.LATE; review = ''; }
      if (found.checkIn) writeCells(logSh, found.row, LOG.IN_ST, [inStatusText(mins, cfg, dayOff, reason, review)]);
      label = { approve: 'อนุมัติ', reject: 'ไม่อนุมัติ (นับสาย)', halfday: 'เปลี่ยนเป็นลาครึ่งวันเช้า', official: 'เปลี่ยนเป็นไปราชการ', late: 'เปลี่ยนเป็นมาสาย' }[decision];
    }
    writeCells(logSh, found.row, LOG.REASON, [reason, review]);
    if (note) writeCells(logSh, found.row, LOG.NOTE, [(found.note ? found.note + ' | ' : '') + 'ผู้ดูแล: ' + note]);
    audit('ผู้ดูแล', 'ตรวจเหตุผลเข้าหลังเวลา', found.empId + ' ' + date + ' ' + label + (note ? ' : ' + note : ''));
    return { ok: true, message: label };
  });
}

function handleAdminResetDevice(d) {
  requireAdmin(d);
  return withLock(() => {
    const { sh, rows } = loadEmployees();
    const emp = findEmp(rows, d.empId);
    if (!emp) fail('ไม่พบรหัสพนักงาน');
    // ล้างเครื่อง, รหัสผ่าน, token  พนักงานจะตั้งรหัสผ่านใหม่ตอน login ครั้งถัดไป
    writeCells(sh, emp.row, EMP.DEVICE, ['', '', '', '', '', '', '']);
    clearFails('login:' + emp.id);
    clearFails('login-own:' + emp.id);
    const firstCode = issueFirstCode(emp.id);
    removeLineLinks((l) => l.empId === emp.id);   // ต้องผูก LINE ใหม่ด้วย กันคนอื่นที่เคยเข้าบัญชีนี้ยังดูข้อมูลได้
    PropertiesService.getScriptProperties().deleteProperty('DEVMOVE_' + emp.id);
    PropertiesService.getScriptProperties().deleteProperty('DEVPREV_' + emp.id);
    audit('ผู้ดูแล', 'รีเซ็ตเครื่อง/รหัสผ่าน', emp.id);
    return { ok: true, firstCode, firstCodeDays: FIRST_CODE_DAYS, message: 'รีเซ็ตแล้ว ให้ ' + emp.name + ' เข้าสู่ระบบบนมือถือของตัวเอง ใส่รหัสเข้าใช้ครั้งแรก ' + firstCode + ' แล้วตั้งรหัสผ่านใหม่' };
  });
}

function handleAdminSaveEmployee(d) {
  requireAdmin(d);
  const id = normId(d.id);
  const name = String(d.name || '').trim().slice(0, 100);
  const dept = String(d.dept || '').trim().slice(0, 60);
  const origId = normId(d.origId);
  if (!/^[A-Z0-9-]{2,20}$/.test(id)) fail('รหัสพนักงานใช้ได้เฉพาะ A-Z 0-9 และ - (2–20 ตัว)');
  if (!name || !dept) fail('กรุณากรอกชื่อและแผนก');
  return withLock(() => {
    const { sh, rows } = loadEmployees();
    const dup = findEmp(rows, id);
    if (origId) {
      const emp = findEmp(rows, origId);
      if (!emp) fail('ไม่พบรหัสพนักงาน ' + origId);
      if (id !== origId) fail('เปลี่ยนรหัสพนักงานไม่ได้ เพราะประวัติเดิมผูกกับรหัสนี้ (แก้ได้เฉพาะชื่อและแผนก)');
      writeCells(sh, emp.row, EMP.NAME, [name, dept]);
      audit('ผู้ดูแล', 'แก้ข้อมูลพนักงาน', id + ' ' + name + ' / ' + dept);
    } else {
      if (dup) fail('รหัสพนักงาน ' + id + ' มีอยู่แล้ว');
      appendRowText(sh, [id, name, dept, '', '', '', '', '', '', '', '']);
      audit('ผู้ดูแล', 'เพิ่มพนักงาน', id + ' ' + name + ' / ' + dept);
      return { ok: true, firstCode: issueFirstCode(id), firstCodeDays: FIRST_CODE_DAYS };
    }
    return { ok: true };
  });
}

function handleAdminDeleteEmployee(d) {
  requireAdmin(d);
  return withLock(() => {
    const { sh, rows } = loadEmployees();
    const emp = findEmp(rows, d.empId);
    if (!emp) fail('ไม่พบรหัสพนักงาน');
    clearFirstCode(emp.id);
    sh.deleteRow(emp.row);  // ประวัติลงเวลาเดิมยังอยู่ในชีตประวัติ
    removeLineLinks((l) => l.empId === emp.id);
    audit('ผู้ดูแล', 'ลบพนักงาน', emp.id + ' ' + emp.name);
    return { ok: true };
  });
}

function handleAdminDeleteLog(d) {
  requireAdmin(d);
  return withLock(() => {
    const logSh = sheetWithHeaders(SHEET_LOG, LOG_HEADERS);
    const found = findLog(readLogRows(logSh), String(d.date || ''), normId(d.empId));
    if (!found) fail('ไม่พบรายการ');
    logSh.deleteRow(found.row);
    audit('ผู้ดูแล', 'ลบรายการลงเวลา', found.empId + ' ' + found.date + ' เข้า ' + (found.checkIn || '-') + ' ออก ' + (found.checkOut || '-'));
    return { ok: true };
  });
}

function handleAdminSetConfig(d) {
  requireAdmin(d);
  const c = d.config || {};
  const props = PropertiesService.getScriptProperties();
  const set = {};
  const num = (v, min, max) => { const n = Number(v); if (!isFinite(n) || n < min || n > max) return null; return String(n); };
  const hhmm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : null;
  if (c.coopLat !== undefined) { const v = num(c.coopLat, -90, 90); if (v === null) fail('ละติจูดไม่ถูกต้อง'); set.COOP_LAT = v; }
  if (c.coopLng !== undefined) { const v = num(c.coopLng, -180, 180); if (v === null) fail('ลองจิจูดไม่ถูกต้อง'); set.COOP_LNG = v; }
  if (c.radiusM !== undefined) { const v = num(c.radiusM, 20, 2000); if (v === null) fail('รัศมีต้องอยู่ระหว่าง 20–2000 ม.'); set.GEO_RADIUS_M = v; }
  if (c.maxAccuracyM !== undefined) { const v = num(c.maxAccuracyM, 10, 500); if (v === null) fail('ค่าความแม่นยำ GPS ต้องอยู่ระหว่าง 10–500 ม.'); set.GEO_MAX_ACCURACY_M = v; }
  if (c.geoEnforced !== undefined) set.GEO_ENFORCED = c.geoEnforced ? 'true' : 'false';
  if (c.photoRequired !== undefined) set.PHOTO_REQUIRED = c.photoRequired ? 'true' : 'false';
  [['workStart', 'WORK_START'], ['workEnd', 'WORK_END'], ['afternoonStart', 'AFTERNOON_START'], ['scanOpen', 'SCAN_OPEN'], ['scanClose', 'SCAN_CLOSE'],
   ['checkoutClose', 'CHECKOUT_CLOSE'], ['outingStart', 'OUTING_START'], ['outingEnd', 'OUTING_END']].forEach(([k, p]) => {
    if (c[k] !== undefined) { const v = hhmm(c[k]); if (v === null) fail('รูปแบบเวลา ' + k + ' ต้องเป็น HH:mm'); set[p] = v; }
  });
  if (c.kpiStart !== undefined || c.kpiEnd !== undefined) {
    const from = String(c.kpiStart || ''), to = String(c.kpiEnd || '');
    if (from || to) {   // ว่างทั้งคู่ = กลับไปใช้ปีปฏิทิน
      if (!validDateStr(from) || !validDateStr(to)) fail('กรุณาเลือกวันเริ่มและวันสิ้นสุดของรอบประเมินให้ครบ');
      if (from > to) fail('วันเริ่มรอบประเมินต้องไม่เกินวันสิ้นสุด');
      if (shiftDate(from, 400) < to) fail('รอบประเมินยาวได้ไม่เกิน 400 วัน');
    }
    set.KPI_START = from; set.KPI_END = to;
  }
  [['kpiLate', 'KPI_LATE'], ['kpiEarly', 'KPI_EARLY']].forEach(([k, p]) => {
    if (c[k] !== undefined) { const v = String(c[k]).trim() === '' ? null : num(c[k], 0, 20); if (v === null) fail('คะแนนที่หักต้องอยู่ระหว่าง 0–20'); set[p] = v; }
  });
  props.setProperties(set);
  audit('ผู้ดูแล', 'แก้ตั้งค่าระบบ', JSON.stringify(set));
  return { ok: true, config: publicConfig() };
}

// =====================================================================
//  ป้ายประกาศ (ชีต "ประกาศ") ผู้ดูแลเขียนจากหน้าเว็บ เมนู "ประกาศ"
// =====================================================================
function readAnnouncements(sh) {
  // ถ้าประกาศมีปัญหา ต้องไม่ทำให้พนักงานลงเวลาไม่ได้ จึงคืนรายการว่างแทน
  try {
    const s = sh || ss().getSheetByName(SHEET_ANN);
    if (!s) return [];
    return readRows(s, ANN.WIDTH).map((r, i) => {
      const label = String(r[ANN.LEVEL - 1] || '').trim();
      return {
        row: i + 2,
        id: String(r[ANN.ID - 1] || '').trim(),
        title: String(r[ANN.TITLE - 1] || '').trim(),
        message: String(r[ANN.MSG - 1] || '').trim(),
        level: Object.keys(ANN_LEVELS).filter((k) => ANN_LEVELS[k] === label)[0] || 'info',
        start: fmtDate(r[ANN.START - 1]),
        end: fmtDate(r[ANN.END - 1]),
        on: String(r[ANN.ON - 1] || '').trim() !== 'ปิด',
        rev: Number(r[ANN.REV - 1]) || 1,
        updatedAt: String(r[ANN.UPDATED - 1] || '').trim()
      };
    }).filter((a) => a.id && a.title);
  } catch (e) {
    if (sh) throw e;
    console.warn('readAnnouncements: ' + e);
    return [];
  }
}

// เฉพาะที่พนักงานควรเห็นวันนี้ ด่วนขึ้นก่อน แล้วเรียงใหม่ไปเก่า
function activeAnnouncements(today) {
  const order = Object.keys(ANN_LEVELS);
  return readAnnouncements()
    .filter((a) => a.on && (!a.start || a.start <= today) && (!a.end || a.end >= today))
    .sort((a, b) => (order.indexOf(a.level) - order.indexOf(b.level)) || (a.id < b.id ? 1 : -1))
    .slice(0, ANN_MAX_SHOW)
    .map((a) => ({ id: a.id, title: a.title, message: a.message, level: a.level, start: a.start, end: a.end, on: true, rev: a.rev }));
}

// ข้อความที่ขึ้นต้นด้วย = หรือ + เติมช่องว่างนำหน้า กัน Google Sheets มองเป็นสูตร (ตอนอ่านตัดช่องว่างออกเอง)
function annText(v, max) {
  const t = String(v || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);
  return /^[=+]/.test(t) ? ' ' + t : t;
}

function handleAdminSaveAnnouncement(d) {
  requireAdmin(d);
  const title = annText(String(d.title || '').replace(/\s+/g, ' '), ANN_MAX_TITLE);
  const message = annText(d.message, ANN_MAX_MSG);
  const level = Object.keys(ANN_LEVELS).indexOf(String(d.level)) >= 0 ? ANN_LEVELS[d.level] : '';
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00:00Z').getTime());
  const start = String(d.start || '').trim() || todayStr();
  const end = String(d.end || '').trim();
  if (!title) fail('กรุณากรอกหัวข้อประกาศ');
  if (!level) fail('กรุณาเลือกประเภทประกาศ');
  if (!isDate(start) || (end && !isDate(end))) fail('วันที่ไม่ถูกต้อง');
  if (end && end < start) fail('วันสุดท้ายที่แสดงต้องไม่อยู่ก่อนวันเริ่มแสดง');
  return withLock(() => {
    const sh = sheetWithHeaders(SHEET_ANN, ANN_HEADERS);
    const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
    const id = String(d.id || '').trim();
    if (id) {
      const old = readAnnouncements(sh).filter((a) => a.id === id)[0];
      if (!old) fail('ไม่พบประกาศนี้ อาจถูกลบไปแล้ว กรุณากดซิงก์ข้อมูล');
      // เปลี่ยนเนื้อหา = ฉบับใหม่ ป้ายจะเด้งให้พนักงานเห็นอีกครั้ง  แก้แค่วันที่จะไม่เด้งซ้ำ
      const changed = old.title !== title.trim() || old.message !== message.trim() || ANN_LEVELS[old.level] !== level;
      writeRow(sh, old.row, [id, title, message, level, start, end, old.on ? 'เปิด' : 'ปิด', old.rev + (changed ? 1 : 0), now]);
      audit('ผู้ดูแล', 'แก้ประกาศ', id + ' ' + title);
    } else {
      const newId = 'A' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4);
      appendRowText(sh, [newId, title, message, level, start, end, 'เปิด', 1, now]);
      audit('ผู้ดูแล', 'เพิ่มประกาศ', newId + ' ' + title);
    }
    return { ok: true, announcements: readAnnouncements(sh) };
  });
}

function handleAdminToggleAnnouncement(d) {
  requireAdmin(d);
  return withLock(() => {
    const sh = sheetWithHeaders(SHEET_ANN, ANN_HEADERS);
    const a = readAnnouncements(sh).filter((x) => x.id === String(d.id || ''))[0];
    if (!a) fail('ไม่พบประกาศนี้ อาจถูกลบไปแล้ว กรุณากดซิงก์ข้อมูล');
    writeCells(sh, a.row, ANN.ON, [d.on ? 'เปิด' : 'ปิด']);
    audit('ผู้ดูแล', d.on ? 'เปิดประกาศ' : 'ปิดประกาศ', a.id + ' ' + a.title);
    return { ok: true, announcements: readAnnouncements(sh) };
  });
}

function handleAdminDeleteAnnouncement(d) {
  requireAdmin(d);
  return withLock(() => {
    const sh = sheetWithHeaders(SHEET_ANN, ANN_HEADERS);
    const a = readAnnouncements(sh).filter((x) => x.id === String(d.id || ''))[0];
    if (!a) fail('ไม่พบประกาศนี้ อาจถูกลบไปแล้ว กรุณากดซิงก์ข้อมูล');
    sh.deleteRow(a.row);
    audit('ผู้ดูแล', 'ลบประกาศ', a.id + ' ' + a.title);
    return { ok: true, announcements: readAnnouncements(sh) };
  });
}

// =====================================================================
//  เช็กเวลางานผ่าน LINE Bot
//  1) พนักงานกด "เชื่อม LINE" ในแอป ได้รหัส 6 หลัก (ใช้ได้ 10 นาที ครั้งเดียว)
//  2) พิมพ์ "ผูก 123456" ในแชทส่วนตัวกับบอต ระบบจำว่าบัญชี LINE นี้คือพนักงานคนไหน
//  3) พิมพ์ "เวลางาน" หรือ "เวลาเดือนนี้" บอตถามระบบนี้ แล้วได้ข้อความตอบเฉพาะของคนนั้น
//  ข้อความตอบทั้งหมดเขียนที่นี่ ฝั่งบอตแค่ส่งต่อ (แก้คำที่นี่ที่เดียว ไม่ต้องแก้บอต)
// =====================================================================

// รันเองครั้งเดียวจากหน้า Apps Script: สร้างรหัสลับ LINE_KEY แล้วแสดงใน Execution log ให้คัดลอกไปใส่ฝั่งบอต
// ถ้ารหัสรั่ว: ลบ LINE_KEY ใน Script properties แล้วรันใหม่ จากนั้นเปลี่ยน SCAN_KEY ฝั่งบอตให้ตรงกัน
function createLineKey() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('LINE_KEY');
  if (!key) {
    key = newSecret();
    props.setProperty('LINE_KEY', key);
  }
  Logger.log('คัดลอกรหัสนี้ไปใส่ SCAN_KEY ใน Script properties ของ LINE Bot: ' + key);
}

function lineLinks() {
  const sh = ss().getSheetByName(SHEET_LINE);
  if (!sh) return [];
  return readRows(sh, LINE_HEADERS.length).map((r, i) => ({ row: i + 2, empId: normId(r[1]), userHash: String(r[3] || '').trim() }))
    .filter((l) => l.empId && l.userHash);
}

// เรียกภายใน withLock เท่านั้น  ลบจากแถวล่างขึ้นบน เลขแถวจึงไม่เลื่อน
function removeLineLinks(match) {
  const hit = lineLinks().filter(match).sort((a, b) => b.row - a.row);
  const sh = ss().getSheetByName(SHEET_LINE);
  hit.forEach((l) => sh.deleteRow(l.row));
  return hit.length;
}

// แอป: ขอรหัสผูก LINE (ต้องเข้าสู่ระบบแล้ว)
function handleLineCode(d) {
  const emp = requireEmployee(d);
  if (!PropertiesService.getScriptProperties().getProperty('LINE_KEY')) fail('ยังไม่ได้เปิดใช้การเชื่อม LINE กรุณาแจ้งผู้ดูแล');
  const c = CacheService.getScriptCache();
  return withLock(() => {
    const old = c.get('linecodeof:' + emp.id);
    if (old) c.remove('linecode:' + old);   // ขอใหม่ = รหัสเดิมใช้ไม่ได้
    let code = '';
    do {
      code = ('00000' + (parseInt(sha256Hex(newSecret()).slice(0, 12), 16) % 1000000)).slice(-6);
    } while (c.get('linecode:' + code));
    c.put('linecode:' + code, emp.id, LINE_CODE_SEC);
    c.put('linecodeof:' + emp.id, code, LINE_CODE_SEC);
    return { ok: true, code, minutes: LINE_CODE_SEC / 60 };
  });
}

// แอป: เลิกผูก LINE
function handleLineUnlink(d) {
  const emp = requireEmployee(d);
  return withLock(() => {
    if (removeLineLinks((l) => l.empId === emp.id)) audit(emp.id, 'เลิกผูก LINE', 'จากแอป');
    return { ok: true, message: 'เลิกเชื่อม LINE แล้ว' };
  });
}

// LINE Bot: ส่งข้อความของพนักงานมา ได้ข้อความตอบกลับไป
//   d = { key, userId, sourceType, text }  →  { ok, reply }
function handleLineBot(d) {
  const saved = String(PropertiesService.getScriptProperties().getProperty('LINE_KEY') || '');
  if (!saved || String(d.key || '') !== saved) fail('ระบบเช็กเวลางานยังตั้งค่าไม่ครบ กรุณาแจ้งผู้ดูแล');
  const userId = String(d.userId || '');
  if (!/^U[0-9a-f]{32}$/.test(userId)) fail('ไม่พบบัญชี LINE กรุณาเพิ่มบอตเป็นเพื่อนก่อน');
  if (d.sourceType !== 'user') return { ok: true, reply: 'ข้อมูลเวลางานเป็นเรื่องส่วนตัว กรุณาทักบอตในแชทส่วนตัวครับ' };

  const userHash = sha256Hex('line:' + userId);
  const text = String(d.text || '').replace(/\s+/g, ' ').trim();
  const link = text.match(/^ผูก ?(\d{6})$/);
  if (link) return { ok: true, reply: linkLine(userHash, link[1]) };

  const mine = lineLinks().filter((l) => l.userHash === userHash)[0];
  const emp = mine ? findEmp(loadEmployees().rows, mine.empId) : null;
  if (!emp) {
    return { ok: true, reply: 'ยังไม่ได้เชื่อม LINE กับแอปลงเวลาครับ ทำครั้งเดียว:\n1. เปิดแอปลงเวลาบนมือถือที่ใช้สแกน\n2. กดปุ่ม “เชื่อม LINE” แล้วกดขอรหัส\n3. กลับมาพิมพ์ที่นี่ว่า ผูก ตามด้วยรหัส 6 หลัก\nเช่น ผูก 123456' };
  }
  if (/^ยกเลิกผูก$/.test(text)) {
    withLock(() => { if (removeLineLinks((l) => l.userHash === userHash)) audit(emp.id, 'เลิกผูก LINE', 'จาก LINE'); });
    return { ok: true, reply: 'เลิกเชื่อม LINE กับแอปลงเวลาแล้วครับ' };
  }
  return { ok: true, reply: /เดือนนี้/.test(text) ? lineOverviewText(emp) : lineTodayText(emp) };
}

function linkLine(userHash, code) {
  const lockKey = 'line:' + userHash.slice(0, 32);
  try { checkLockout(lockKey); } catch (e) { return e.message; }
  const c = CacheService.getScriptCache();
  return withLock(() => {
    const empId = c.get('linecode:' + code);
    const emp = empId ? findEmp(loadEmployees().rows, empId) : null;
    if (!emp) {
      recordFail(lockKey);
      return 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว (ใช้ได้ 10 นาที) กรุณากดขอรหัสใหม่ในแอปลงเวลาครับ';
    }
    c.remove('linecode:' + code);
    c.remove('linecodeof:' + emp.id);
    clearFails(lockKey);
    // 1 คน ต่อ 1 บัญชี LINE  ผูกใหม่ = แทนของเดิม
    removeLineLinks((l) => l.empId === emp.id || l.userHash === userHash);
    appendRowText(sheetWithHeaders(SHEET_LINE, LINE_HEADERS), [Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), emp.id, emp.name, userHash]);
    audit(emp.id, 'ผูก LINE', '');
    return 'เชื่อมเรียบร้อยครับ คุณ' + emp.name + ' (' + emp.id + ')\nพิมพ์ “เวลางาน” ดูวันนี้ หรือ “เวลาเดือนนี้” ดูภาพรวมทุกเดือน\nถ้าไม่ใช่ชื่อของท่าน พิมพ์ “ยกเลิกผูก”';
  });
}

const TH_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function thDate(dateStr, withYear) {
  const p = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  return TH_DAYS[dow] + ' ' + p[2] + ' ' + TH_MONTHS[p[1] - 1] + (withYear ? ' ' + (p[0] + 543) : '');
}

function lineTodayText(emp) {
  const today = todayStr();
  const log = findLog(readLogRows(), today, emp.id);
  const lines = ['🕗 เวลางานวันนี้ ' + thDate(today, true), 'คุณ' + emp.name, ''];
  if (!log) lines.push(isDayOff(today, loadHolidays()) ? 'วันนี้เป็นวันหยุด และยังไม่มีการลงเวลา' : 'ยังไม่ได้ลงเวลาเข้า');
  else {
    lines.push('เข้า: ' + (log.checkIn ? log.checkIn + ' น.' + (log.statusIn ? ' (' + log.statusIn + ')' : '') : 'ไม่มีเวลาเข้า' + (log.statusIn ? ' (' + log.statusIn + ')' : '')));
    lines.push('ออก: ' + (log.checkOut ? log.checkOut + ' น.' + (log.statusOut ? ' (' + log.statusOut + ')' : '') : 'ยังไม่ได้ลงเวลาออก'));
  }
  readOutRows().filter((o) => o.empId === emp.id && o.date === today).forEach((o) => {
    lines.push('ออกนอกสำนักงาน: ' + o.outTime + ' ถึง ' + (o.returnTime ? o.returnTime + ' น.' : 'ยังไม่ได้แจ้งกลับ'));
  });
  lines.push('', 'ข้อมูล ณ ' + nowTimeStr() + ' น.  พิมพ์ “เวลาเดือนนี้” ดูภาพรวมทุกเดือน');
  return lines.join('\n');
}

// ภาพรวมของพนักงานคนเดียว ทุกเดือนที่มีข้อมูล เดือนล่าสุดขึ้นก่อน (ไม่มีรูป พิกัด หรือเหตุผลที่ออกนอกสำนักงาน)
// LINE รับข้อความละไม่เกิน 5,000 ตัวอักษร: แสดงรายวันเท่าที่พอ เดือนที่เก่ากว่านั้นเหลือยอดรวมเดือนละ 1 บรรทัด
const LINE_TEXT_MAX = 4500;
const LINE_MONTHS_MAX = 24;
function lineOverviewText(emp) {
  const today = todayStr();
  const mine = (r) => r.empId === emp.id && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= today;
  const months = {};
  const month = (m) => months[m] || (months[m] = { logs: [], outs: [] });
  month(today.slice(0, 7));
  readLogRows().filter(mine).forEach((l) => month(l.date.slice(0, 7)).logs.push(l));
  readOutRows().filter(mine).forEach((o) => month(o.date.slice(0, 7)).outs.push(o));

  const all = Object.keys(months).sort().reverse();
  const shown = all.slice(0, LINE_MONTHS_MAX).map((m) => lineMonthParts(m, months[m], today));
  const lines = ['📅 ภาพรวมเวลางาน', 'คุณ' + emp.name];
  const end = ['', 'ถ้าเวลาไม่ถูกต้อง กรุณาแจ้งผู้ดูแล'];
  if (all.length > LINE_MONTHS_MAX) end.unshift('', 'ข้อมูลที่เก่ากว่านี้ กรุณาสอบถามผู้ดูแล');
  const size = (arr) => arr.join('\n').length + 1;
  const briefHead = ['', 'เดือนก่อนหน้า (ยอดรวม)'];

  let i = 0;
  for (; i < shown.length; i++) {
    const rest = shown.slice(i + 1).map((x) => x.brief);
    const room = LINE_TEXT_MAX - size(lines) - size(end) - size(briefHead) - size(rest);
    const block = [shown[i].full, shown[i].noOuts].filter((x) => size(x) <= room)[0];
    if (!block) break;
    block.forEach((x) => lines.push(x));
  }
  if (i < shown.length) lines.push(...briefHead, ...shown.slice(i).map((x) => x.brief));
  return lines.concat(end).join('\n');
}

// เดือนเดียว 3 แบบ: full รายวันพร้อมการออกนอกสำนักงาน, noOuts รายวันอย่างเดียว, brief บรรทัดเดียว
function lineMonthParts(m, data, today) {
  const p = m.split('-').map(Number);
  const name = TH_MONTHS[p[1] - 1] + ' ' + (p[0] + 543);
  const logs = data.logs;
  const isLate = (l) => /เข้าสาย/.test(l.statusIn);
  const isEarly = (l) => /ออกก่อน/.test(l.statusOut);
  const count = (f) => logs.filter(f).length;
  const late = count(isLate), early = count(isEarly), outs = data.outs.length;
  const noOut = count((l) => !l.checkOut && l.date < today);
  const pending = count((l) => l.review === REVIEW.PENDING);

  const head = ['', '━ ' + name + ' ━'];
  if (!logs.length && !outs) return { full: head.concat('ยังไม่มีการลงเวลา'), noOuts: head.concat('ยังไม่มีการลงเวลา'), brief: name + ': ไม่มีการลงเวลา' };
  head.push('ลงเวลาแล้ว ' + logs.length + ' วัน', 'เข้าสาย ' + late + ' ครั้ง  ออกก่อนเวลา ' + early + ' ครั้ง');
  if (outs) head.push('ออกนอกสำนักงาน ' + outs + ' ครั้ง');
  if (noOut) head.push('ไม่มีเวลาออก ' + noOut + ' วัน');
  if (pending) head.push('รอผู้ดูแลตรวจ ' + pending + ' วัน');

  const days = (withOuts) => {
    const rows = logs.map((l) => {
      const tag = [isLate(l) ? 'สาย' : '', isEarly(l) ? 'ออกก่อน' : '', l.review === REVIEW.PENDING ? 'รอตรวจ' : ''].filter(Boolean).join(', ');
      return { key: l.date, text: thDate(l.date) + '  ' + (l.checkIn || '--:--') + ' ถึง ' + (l.checkOut || '--:--') + (tag ? '  ' + tag : '') };
    });
    if (withOuts) data.outs.forEach((o) => {
      const hasLog = logs.some((l) => l.date === o.date);
      const back = o.returnTime || (o.date < today ? 'ไม่ได้แจ้งกลับ' : 'ยังไม่ได้แจ้งกลับ');
      rows.push({ key: o.date + ' ' + o.outTime, text: (hasLog ? '   ↳ ' : thDate(o.date) + '  ') + 'ออกนอก ' + o.outTime + ' ถึง ' + back });
    });
    return rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map((r) => r.text);
  };
  const brief = [name + ': ' + logs.length + ' วัน', late ? 'สาย ' + late : '', early ? 'ออกก่อน ' + early : '', noOut ? 'ไม่มีเวลาออก ' + noOut : '',
    outs ? 'ออกนอก ' + outs : '', pending ? 'รอตรวจ ' + pending : ''].filter(Boolean).join('  ');
  return { full: head.concat('', days(true)), noOuts: head.concat('', days(false)), brief };
}

// =====================================================================
//  PDPA: หลักฐานการยินยอม (ชีต "บันทึกการยินยอม PDPA")
//  1 แถว ต่อ พนักงาน 1 คน + มือถือ 1 เครื่อง + ข้อความ 1 ฉบับ
// =====================================================================
function hasConsent(emp, deviceId) {
  const sh = ss().getSheetByName(SHEET_PDPA);
  if (!sh) return false;
  const tail = String(deviceId || '').trim().slice(-6);
  return readRows(sh, PDPA_HEADERS.length).some((r) =>
    normId(r[1]) === emp.id && String(r[4]).trim() === tail && String(r[5]).trim() === PDPA_VERSION);
}

// บันทึกเมื่อหน้าเว็บส่งมาว่ากดยอมรับแล้ว (ฉบับตรงกัน)  คืนค่า true ถ้ามีหลักฐานแล้ว
function recordConsent(emp, d) {
  const p = (d && d.pdpa) || {};
  if (p.accepted !== true || String(p.version || '') !== PDPA_VERSION) return false;
  const deviceId = String(d.deviceId || '').trim();
  withLock(() => {
    if (hasConsent(emp, deviceId)) return;
    const sh = sheetWithHeaders(SHEET_PDPA, PDPA_HEADERS);
    appendRowText(sh, [
      Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), emp.id, emp.name, emp.dept,
      deviceId.slice(-6), PDPA_VERSION, 'ยินยอม', String(d.browser || p.browser || '').slice(0, 60),
      String(p.acceptedAt || '').slice(0, 40)
    ]);
  });
  return true;
}

// สแกน/แจ้งออก ต้องมีหลักฐานการยินยอมก่อน
function ensureConsent(emp, d) {
  if (hasConsent(emp, d.deviceId) || recordConsent(emp, d)) return;
  fail('กรุณาอ่านและกดยอมรับเรื่องข้อมูลส่วนบุคคล (PDPA) ก่อนใช้งาน ถ้าไม่เห็นกล่องข้อความ กรุณาปิดแล้วเปิดหน้าเว็บใหม่', { needConsent: true });
}

// =====================================================================
//  ตรวจ GPS และรูป
// =====================================================================
function checkGeo(d, cfg) {
  const lat = Number(d.lat), lng = Number(d.lng), acc = Number(d.accuracy);
  const hasCoords = d.lat !== '' && d.lng !== '' && d.lat !== null && d.lng !== null && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const coords = hasCoords ? lat.toFixed(6) + ', ' + lng.toFixed(6) : '';
  if (!cfg.geoEnforced) {
    return { distance: hasCoords ? Math.round(haversineMeters(lat, lng, cfg.coopLat, cfg.coopLng)) : null, coords };
  }
  if (!hasCoords) fail('ไม่พบพิกัด GPS จากเครื่อง กรุณากด “อัปเดต GPS” แล้วลองใหม่');
  if (d.accuracy === '' || d.accuracy === null || d.accuracy === undefined || !isFinite(acc) || acc <= 0) {
    fail('ไม่พบค่าความแม่นยำ GPS กรุณากด “อัปเดต GPS” แล้วลองใหม่');
  }
  if (acc > cfg.maxAccuracyM) fail('สัญญาณ GPS ไม่แม่นพอ (±' + Math.round(acc) + ' ม. / ต้องไม่เกิน ±' + cfg.maxAccuracyM + ' ม.)');
  const distance = Math.round(haversineMeters(lat, lng, cfg.coopLat, cfg.coopLng));
  if (distance > cfg.radiusM) fail('อยู่นอกรัศมีสหกรณ์ (ห่าง ' + distance + ' ม. / อนุญาตไม่เกิน ' + cfg.radiusM + ' ม.)');
  return { distance, coords };
}

function checkPhoto(d, cfg) {
  const p = String(d.photoBase64 || '');
  if (!p) {
    if (cfg.photoRequired) fail('ต้องถ่ายรูปยืนยันตัวตนตอนเข้างาน', { needPhoto: true });
    return '';
  }
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(p)) fail('รูปแบบรูปไม่ถูกต้อง');
  if (p.length > MAX_PHOTO_CHARS) fail('รูปมีขนาดใหญ่เกินไป');
  if (p.length < 2000) fail('รูปไม่ชัดหรือเป็นภาพว่าง กรุณาถ่ายใหม่');
  return p;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (x) => x * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// =====================================================================
//  ล้างข้อมูลทดสอบ (ผู้ดูแล)
//  ล้างแค่ 2 ชีต (ประวัติลงเวลา, บันทึกออกนอกพื้นที่) กับรูปในโฟลเดอร์รูป  ไม่แตะชีตอื่น
//  ลำดับ: คัดลอกทั้งชีตเป็นแท็บ "สำรอง ..." > ตรวจว่าสำเนาครบ > ล้างเนื้อหาแถว > ย้ายรูปลงถังขยะ (Drive เก็บไว้ 30 วัน)
//  ใช้ล้างเนื้อหา ไม่ลบแถว  สูตรในชีตอื่นที่อ้างถึงจึงไม่พัง
//  CLEAR_STATE ใน Script properties = การล้างครั้งล่าสุด ใช้กู้คืน
// =====================================================================
function clearState() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CLEAR_STATE') || 'null'); } catch (e) { return null; }
}
function saveClearState(st) { PropertiesService.getScriptProperties().setProperty('CLEAR_STATE', JSON.stringify(st)); }
function publicClearState() {
  const st = clearState();
  return st ? { mode: st.mode, at: st.at, upto: st.upto, logs: st.logs, outings: st.outings, photos: st.photos, failed: st.failed, done: st.done, tabs: [st.logTab, st.outTab].filter(Boolean) } : null;
}
function clearUpto(d) {
  const upto = String(d.upto || '');
  if (!validDateStr(upto)) fail('กรุณาเลือกวันที่');
  if (upto > todayStr()) fail('เลือกวันที่ในอนาคตไม่ได้');
  if (upto > CLEAR_MAX_DATE) fail('ปุ่มนี้ล้างได้เฉพาะข้อมูลทดสอบ ถึงวันที่ ' + thDate(CLEAR_MAX_DATE, true) + ' เท่านั้น ข้อมูลหลังจากนั้นเป็นข้อมูลจริง');
  return upto;
}
function clearPlan(upto) {
  const allLogs = readLogRows(), allOuts = readOutRows();
  const hit = (r) => validDateStr(r.date) && r.date <= upto;
  const logs = allLogs.filter(hit), outs = allOuts.filter(hit);
  const all = logs.concat(outs), dates = all.map((r) => r.date).sort();
  const today = todayStr(), people = {};
  all.forEach((r) => { people[r.empId] = 1; });
  return {
    logs, outs,
    info: {
      upto, logs: logs.length, outings: outs.length, people: Object.keys(people).length,
      first: dates[0] || '', last: dates[dates.length - 1] || '',
      openToday: logs.filter((l) => l.date === today && l.checkIn && !l.checkOut).length,
      kept: allLogs.length + allOuts.length - all.length,
      stamp: sha256Hex(JSON.stringify([upto, logs, outs])).slice(0, 16)
    }
  };
}

// ดูก่อนว่าจะล้างอะไรบ้าง ยังไม่ลบอะไร
function handleAdminClearPreview(d) {
  requireAdmin(d);
  const today = todayStr();
  const upto = clearUpto({ upto: d.upto || minStr(today, CLEAR_MAX_DATE) });
  return { ok: true, plan: clearPlan(upto).info, maxDate: minStr(today, CLEAR_MAX_DATE), state: publicClearState() };
}

function backupSheet(sh, name) {
  const copy = sh.copyTo(ss());
  copy.setName(name);
  SpreadsheetApp.flush();
  const n = sh.getLastRow();
  const w = Math.max(1, sh.getLastColumn());
  const same = copy.getLastRow() === n && (n < 1 ||
    JSON.stringify(copy.getRange(1, 1, n, w).getValues()) === JSON.stringify(sh.getRange(1, 1, n, w).getValues()));
  if (!same) fail('สำรองข้อมูลไม่ครบ จึงยังไม่ได้ลบอะไร กรุณาลองใหม่');
  return name;
}
// ล้างเนื้อหาเฉพาะแถวที่เลือก (รวมแถวที่ติดกันเป็นช่วงเดียว)
function clearRowContents(sh, rowNums, width) {
  const w = Math.min(width, sh.getMaxColumns());
  const nums = rowNums.slice().sort((a, b) => a - b);
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    sh.getRange(nums[i], 1, j - i + 1, w).clearContent();
    i = j + 1;
  }
}

function handleAdminClearRun(d) {
  requireAdmin(d);
  const upto = clearUpto(d);
  return withLock(() => {
    const prev = clearState();
    if (prev && !prev.done) fail('การ' + (prev.mode === 'undo' ? 'กู้คืน' : 'ล้าง') + 'ครั้งก่อนยังจัดการรูปไม่ครบ กรุณากด “ทำต่อ” ให้เสร็จก่อน', { pending: true });
    const plan = clearPlan(upto);
    if (!plan.info.logs && !plan.info.outings) fail('ไม่มีรายการให้ล้างในช่วงที่เลือก');
    if (String(d.stamp || '') !== plan.info.stamp) fail('ข้อมูลเปลี่ยนไปหลังจากที่เปิดดู (อาจมีคนเพิ่งสแกน) ยังไม่ได้ลบอะไร กรุณาตรวจจำนวนใหม่อีกครั้ง', { changed: true });
    const logSh = ss().getSheetByName(SHEET_LOG), outSh = ss().getSheetByName(SHEET_OUT);
    const now = new Date();
    const tag = 'สำรอง ' + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH.mm.ss') + ' ';
    const st = {
      id: newSecret().slice(0, 12), mode: 'clear', at: Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm'), upto,
      logs: plan.info.logs, outings: plan.info.outings, photos: 0, failed: 0, pos: 0, done: false,
      logTab: plan.logs.length ? backupSheet(logSh, tag + SHEET_LOG) : '',
      outTab: plan.outs.length ? backupSheet(outSh, tag + SHEET_OUT) : ''
    };
    saveClearState(st);   // จดไว้ก่อนลบ ถ้าสะดุดกลางทางยังกู้คืนได้
    audit('ผู้ดูแล', 'ล้างข้อมูลทดสอบ', 'ถึงวันที่ ' + upto + ' ลงเวลา ' + st.logs + ' รายการ ออกนอกพื้นที่ ' + st.outings + ' รายการ สำรองไว้ในแท็บ ' + tag.trim());
    if (plan.logs.length) clearRowContents(logSh, plan.logs.map((r) => r.row), LOG.WIDTH);
    if (plan.outs.length) clearRowContents(outSh, plan.outs.map((r) => r.row), OUT.WIDTH);
    return { ok: true, state: publicClearState() };
  });
}

function photoIdsOf(logs, outs) {
  const ids = {};
  const add = (u) => { const id = driveIdFromUrl(u); if (id) ids[id] = 1; };
  logs.forEach((l) => { add(l.photoIn); add(l.photoOut); });
  outs.forEach((o) => { add(o.photoUrl); add(o.photoRetUrl); });
  return ids;
}
function clearedRows(st) {
  const read = (tab, fn) => {
    const sh = tab ? ss().getSheetByName(tab) : null;
    return sh ? fn(sh).filter((r) => validDateStr(r.date) && r.date <= st.upto) : [];
  };
  return { logs: read(st.logTab, readLogRows), outs: read(st.outTab, readOutRows) };
}

// จัดการรูปทีละรอบ (หน้าเว็บเรียกซ้ำจน done)  ไม่ถือคิว พนักงานจึงสแกนได้ตามปกติ
function handleAdminClearPhotos(d) {
  requireAdmin(d);
  const st = clearState();
  if (!st || st.done) return { ok: true, state: publicClearState() };
  const started = Date.now();
  const timeUp = () => Date.now() - started > CLEAR_BATCH_MS;
  const stillMine = () => { const c = clearState(); return Boolean(c) && c.id === st.id && c.mode === st.mode; };
  const rows = clearedRows(st);
  const linked = photoIdsOf(rows.logs, rows.outs);
  let photos = 0, failed = 0, done = true;
  if (st.mode === 'clear') {
    const inUse = photoIdsOf(readLogRows(), readOutRows());   // รูปของรายการที่ยังอยู่ ห้ามแตะ
    const files = photoFolder().getFiles();                   // เฉพาะไฟล์ในโฟลเดอร์รูปเท่านั้น
    while (files.hasNext()) {
      if (timeUp()) { done = false; break; }
      const f = files.next();
      const id = f.getId();
      if (inUse[id] || f.isTrashed()) continue;
      if (!linked[id]) {
        // รูปที่ไม่มีรายการอ้างถึงแล้ว: ดูวันที่จากชื่อไฟล์ที่ระบบตั้ง  เว้นไฟล์ใหม่กว่า 10 นาที (อาจมีคนกำลังสแกน)
        const m = f.getName().match(/^(\d{4}-\d{2}-\d{2})_\d{2}-\d{2}_/);
        if (!m || m[1] > st.upto || Date.now() - f.getDateCreated().getTime() < 10 * 60 * 1000) continue;
      }
      if (!stillMine()) return { ok: true, state: publicClearState() };
      try { f.setTrashed(true); photos++; } catch (e) { failed++; console.warn('trash failed ' + id); }
    }
  } else {
    const ids = Object.keys(linked).sort();
    while (st.pos < ids.length) {
      if (timeUp()) { done = false; break; }
      try { DriveApp.getFileById(ids[st.pos]).setTrashed(false); photos++; } catch (e) { failed++; console.warn('restore failed ' + ids[st.pos]); }
      st.pos++;
    }
  }
  if (stillMine()) {
    st.photos += photos;
    st.failed = st.mode === 'clear' ? failed : st.failed + failed;
    st.done = done;
    saveClearState(st);
  }
  return { ok: true, state: publicClearState() };
}

// กู้คืนการล้างครั้งล่าสุด: เติมรายการจากแท็บสำรองกลับ  ถ้าวันนั้นมีรายการใหม่ของคนเดิมแล้วจะไม่ทับ
function handleAdminClearUndo(d) {
  requireAdmin(d);
  return withLock(() => {
    const st = clearState();
    if (!st || st.mode !== 'clear') fail('ไม่มีการล้างข้อมูลให้กู้คืน');
    [st.logTab, st.outTab].filter(Boolean).forEach((t) => { if (!ss().getSheetByName(t)) fail('ไม่พบแท็บ “' + t + '” ในชีต จึงกู้คืนไม่ได้ (แท็บอาจถูกลบหรือเปลี่ยนชื่อ)'); });
    const rows = clearedRows(st);
    const put = (tab, name, headers, width, list, current, key, timeCols) => {
      if (!list.length) return 0;
      const have = {};
      current.forEach((r) => { have[key(r)] = 1; });
      const src = readRows(ss().getSheetByName(tab), width);
      const back = list.filter((r) => !have[key(r)]).map((r) => src[r.row - 2].map((v, i) =>
        i === 0 ? fmtDate(v) : timeCols.indexOf(i + 1) >= 0 ? fmtTime(v) : (v === null || v === undefined) ? '' : String(v)));
      if (!back.length) return 0;
      const sh = sheetWithHeaders(name, headers);
      const at = sh.getLastRow() + 1;
      const lack = at + back.length - 1 - sh.getMaxRows();
      if (lack > 0) sh.insertRowsAfter(sh.getMaxRows(), lack);
      const r = sh.getRange(at, 1, back.length, width);
      r.setNumberFormat('@');
      r.setValues(back);
      return back.length;
    };
    const logs = put(st.logTab, SHEET_LOG, LOG_HEADERS, LOG.WIDTH, rows.logs, readLogRows(), (r) => r.date + '|' + r.empId, [LOG.IN, LOG.OUT]);
    const outings = put(st.outTab, SHEET_OUT, OUT_HEADERS, OUT.WIDTH, rows.outs, readOutRows(), (r) => r.date + '|' + r.empId + '|' + r.outTime, [OUT.OUT, OUT.RET]);
    const skipped = rows.logs.length + rows.outs.length - logs - outings;
    saveClearState(Object.assign(st, { mode: 'undo', logs, outings, photos: 0, failed: 0, pos: 0, done: false }));
    audit('ผู้ดูแล', 'กู้คืนข้อมูลที่ล้าง', 'ลงเวลา ' + logs + ' รายการ ออกนอกพื้นที่ ' + outings + ' รายการ' + (skipped ? ' ข้าม ' + skipped + ' รายการที่มีอยู่แล้ว' : ''));
    return { ok: true, skipped, state: publicClearState() };
  });
}

// =====================================================================
//  รูปถ่าย (ไม่แชร์สาธารณะ ผู้ดูแลเปิดผ่านแอปด้วย PIN)
// =====================================================================
function photoFolder() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
}
function savePhotoToDrive(dataUrl, date, time, suffix) {
  const m = dataUrl.match(/^data:(image\/[a-z]+);base64,(.*)$/);
  const bytes = Utilities.base64Decode(m[2]);
  // เก็บเป็นไฟล์ข้อความที่เข้ารหัสแล้ว เปิดดูใน Drive จะเห็นแต่ตัวอักษร ไม่เห็นหน้า
  const name = date + '_' + time.replace(':', '-') + '_' + suffix + '.enc.txt';
  const file = photoFolder().createFile(Utilities.newBlob(encryptPhoto(bytes, m[1]), 'text/plain', name));
  return file.getUrl();
}

// ---------------------------------------------------------------------
//  เข้ารหัสรูป
//  กุญแจอยู่ใน Script properties ชื่อ PHOTO_KEY (ระบบสร้างให้เองครั้งแรก)
//  ห้ามลบหรือแก้ PHOTO_KEY  ถ้ากุญแจหาย รูปที่เข้ารหัสไว้จะเปิดไม่ได้อีกเลย
//  วิธี: HMAC-SHA512 แบบนับเลข (CTR) สร้างชุดตัวเลขสุ่มมา XOR กับรูป + HMAC-SHA256 ตรวจว่าไฟล์ไม่ถูกแก้
//  รูปแบบไฟล์: SKPENC1:<ชนิดรูป>\n<base64 ของ nonce(16) + mac(32) + ข้อมูลที่เข้ารหัส>
// ---------------------------------------------------------------------
function photoMasterKey() {
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty('PHOTO_KEY');
  if (k) return k;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    k = props.getProperty('PHOTO_KEY');
    if (!k) {
      k = newSecret();
      props.setProperty('PHOTO_KEY', k);
      audit('ระบบ', 'สร้างกุญแจเข้ารหัสรูป PHOTO_KEY', 'ห้ามลบ ควรจดสำรองไว้ในที่ปลอดภัย');
    }
  } finally {
    lock.releaseLock();
  }
  return k;
}
function hmacBytes(alg, value, key) {
  return Utilities.computeHmacSignature(alg, value, key);
}
function textBytes(t) { return Utilities.newBlob(String(t)).getBytes(); }
function photoKeys() {
  const master = textBytes(photoMasterKey());
  return {
    enc: hmacBytes(Utilities.MacAlgorithm.HMAC_SHA_256, textBytes('photo-enc'), master),
    mac: hmacBytes(Utilities.MacAlgorithm.HMAC_SHA_256, textBytes('photo-mac'), master)
  };
}
// XOR ข้อมูลกับชุดตัวเลขที่สร้างจาก กุญแจ + nonce  (ใช้ทั้งตอนเข้ารหัสและถอดรหัส)
function xorStream(bytes, encKey, nonce) {
  const out = new Array(bytes.length);
  const block = nonce.concat([0, 0, 0, 0]);
  const n = nonce.length;
  let stream = null;
  for (let i = 0; i < bytes.length; i++) {
    const j = i % 64;
    if (j === 0) {
      const c = i / 64;
      block[n] = (c >>> 24) & 255; block[n + 1] = (c >>> 16) & 255; block[n + 2] = (c >>> 8) & 255; block[n + 3] = c & 255;
      stream = hmacBytes(Utilities.MacAlgorithm.HMAC_SHA_512, block.map((b) => (b > 127 ? b - 256 : b)), encKey);
    }
    out[i] = ((bytes[i] ^ stream[j]) << 24) >> 24;   // ให้อยู่ในช่วง byte ของ Apps Script (-128..127)
  }
  return out;
}
function encryptPhoto(bytes, mime) {
  const keys = photoKeys();
  const nonce = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now()).slice(0, 16);
  const ct = xorStream(bytes, keys.enc, nonce);
  const mac = hmacBytes(Utilities.MacAlgorithm.HMAC_SHA_256, nonce.concat(ct), keys.mac);
  return PHOTO_ENC_MAGIC + ':' + String(mime || 'image/jpeg') + '\n' + Utilities.base64Encode(nonce.concat(mac, ct));
}
function isEncryptedText(text) { return String(text || '').indexOf(PHOTO_ENC_MAGIC + ':') === 0; }
function decryptPhoto(text) {
  const nl = text.indexOf('\n');
  const mime = text.slice(PHOTO_ENC_MAGIC.length + 1, nl);
  if (!/^image\/[a-z]+$/.test(mime)) fail('ไฟล์รูปเสียหาย');
  const all = Utilities.base64Decode(text.slice(nl + 1).trim());
  const nonce = all.slice(0, 16), mac = all.slice(16, 48), ct = all.slice(48);
  const keys = photoKeys();
  const check = hmacBytes(Utilities.MacAlgorithm.HMAC_SHA_256, nonce.concat(ct), keys.mac);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= (check[i] ^ mac[i]) & 255;
  if (diff !== 0) fail('เปิดรูปไม่ได้: กุญแจ PHOTO_KEY ไม่ตรงกับตอนบันทึก หรือไฟล์ถูกแก้ไข');
  return { mime, bytes: xorStream(ct, keys.enc, nonce) };
}

// เรียกเองใน Apps Script ครั้งเดียว (กดรันซ้ำได้ถ้าหมดเวลา): เข้ารหัสรูปเก่าที่ยังเป็นรูปปกติ
// สร้างไฟล์เข้ารหัสใหม่ แก้ลิงก์ในชีตให้ชี้ไฟล์ใหม่ แล้วย้ายไฟล์รูปเดิมลงถังขยะ
function encryptOldPhotos() {
  const started = Date.now();
  const sheets = [SHEET_LOG, SHEET_OUT].map((n) => ss().getSheetByName(n)).filter(Boolean);
  const files = photoFolder().getFiles();
  let done = 0, skipped = 0, left = false;
  while (files.hasNext()) {
    if (Date.now() - started > 4.5 * 60 * 1000) { left = true; break; }
    const f = files.next();
    const type = f.getMimeType();
    if (!/^image\//.test(type) || f.isTrashed()) { skipped++; continue; }
    try {
      const enc = encryptPhoto(f.getBlob().getBytes(), type);
      const name = f.getName().replace(/\.(jpe?g|png|webp)$/i, '') + '.enc.txt';
      const nf = photoFolder().createFile(Utilities.newBlob(enc, 'text/plain', name));
      const oldId = f.getId(), newId = nf.getId();
      sheets.forEach((sh) => sh.createTextFinder(oldId).replaceAllWith(newId));
      f.setTrashed(true);
      done++;
    } catch (e) {
      console.warn('เข้ารหัสไม่สำเร็จ ' + f.getName() + ' ' + e);
    }
  }
  SpreadsheetApp.flush();
  audit('ระบบ', 'เข้ารหัสรูปเก่า', 'สำเร็จ ' + done + ' ไฟล์' + (left ? ' (ยังเหลือ กรุณากดรันอีกครั้ง)' : ' (ครบแล้ว)'));
  Logger.log('เข้ารหัสแล้ว ' + done + ' ไฟล์' + (left ? '  ยังไม่ครบ กรุณากด Run อีกครั้ง' : '  ครบทุกไฟล์แล้ว'));
}
function trashPhoto(url) {
  const id = driveIdFromUrl(url);
  if (!id) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { console.warn('trash failed ' + id); }
}
function driveIdFromUrl(url) {
  const m = String(url || '').match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

// เรียกครั้งเดียวหลังติดตั้ง: ปิดการแชร์สาธารณะของรูปเก่าทั้งหมด
function makeOldPhotosPrivate() {
  const files = photoFolder().getFiles();
  let n = 0;
  while (files.hasNext()) {
    const f = files.next();
    try { f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); n++; } catch (e) { console.warn(f.getName()); }
  }
  Logger.log('ปิดแชร์แล้ว ' + n + ' ไฟล์');
}

function authorizeDrive() {
  Logger.log('พร้อมใช้งาน: ' + photoFolder().getUrl());
}

// =====================================================================
//  อ่านประวัติ
// =====================================================================
function readLogRows(sh) {
  const s = sh || ss().getSheetByName(SHEET_LOG);
  if (!s) return [];
  return readRows(s, LOG.WIDTH).map((r, i) => ({
    row: i + 2,
    date: fmtDate(r[LOG.DATE - 1]),
    empId: normId(r[LOG.EMP - 1]),
    checkIn: fmtTime(r[LOG.IN - 1]),
    statusIn: String(r[LOG.IN_ST - 1] || '').trim(),
    checkOut: fmtTime(r[LOG.OUT - 1]),
    statusOut: String(r[LOG.OUT_ST - 1] || '').trim(),
    distance: String(r[LOG.DIST - 1] || '').trim(),
    photoIn: String(r[LOG.PHOTO_IN - 1] || '').trim(),
    photoOut: String(r[LOG.PHOTO_OUT - 1] || '').trim(),
    note: String(r[LOG.NOTE - 1] || '').trim(),
    reason: String(r[LOG.REASON - 1] || '').trim(),
    review: String(r[LOG.REVIEW - 1] || '').trim()
  })).filter((l) => l.empId);
}
function findLog(rows, date, empId) {
  for (let i = 0; i < rows.length; i++) if (rows[i].date === date && rows[i].empId === empId) return rows[i];
  return null;
}
function readLogs() {
  const hol = loadHolidays();
  return readLogRows().map((l) => ({
    logId: l.date + '_' + l.empId, date: l.date, empId: l.empId,
    checkIn: l.checkIn, statusIn: l.statusIn, checkOut: l.checkOut, statusOut: l.statusOut,
    distance: l.distance, note: l.note, dayOff: isDayOff(l.date, hol),
    inReason: l.reason, review: l.review,
    photoUrl: l.photoIn, photoOutUrl: l.photoOut
  }));
}
function readOutRows(sh) {
  const s = sh || ss().getSheetByName(SHEET_OUT);
  if (!s) return [];
  return readRows(s, OUT.WIDTH).map((r, i) => ({
    row: i + 2,
    date: fmtDate(r[OUT.DATE - 1]),
    empId: normId(r[OUT.EMP - 1]),
    category: String(r[OUT.CAT - 1] || '').trim(),
    reason: String(r[OUT.REASON - 1] || '').trim(),
    outTime: fmtTime(r[OUT.OUT - 1]),
    returnTime: fmtTime(r[OUT.RET - 1]),
    durationMins: Number(r[OUT.DUR - 1]) || 0,
    status: String(r[OUT.STATUS - 1] || '').trim(),
    photoUrl: String(r[OUT.PHOTO_OUT - 1] || '').trim(),
    photoRetUrl: String(r[OUT.PHOTO_RET - 1] || '').trim()
  })).filter((o) => o.empId);
}
function findOpenOuting(rows, date, empId) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const o = rows[i];
    if (o.date === date && o.empId === empId && !o.returnTime) return o;
  }
  return null;
}
function readOutings() {
  return readOutRows().map((o) => Object.assign({ outingId: o.date + '_' + o.empId + '_' + o.row }, o));
}

// =====================================================================
//  เครื่องมือ
// =====================================================================
function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}
function normId(v) { return String(v || '').trim().toUpperCase(); }
function todayStr() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function nowTimeStr() { return Utilities.formatDate(new Date(), TZ, 'HH:mm'); }
function shiftDate(dateStr, days) {
  const p = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
  return dt.toISOString().slice(0, 10);
}
function fmtDate(v) {
  return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v || '').trim();
}
function fmtTime(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'HH:mm');
  const s = String(v || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : s;
}
// 25 → "25 นาที", 503 → "8 ชม. 23 นาที", 120 → "2 ชม."
function fmtMins(total) {
  const n = Math.max(0, Math.round(Number(total) || 0));
  if (n < 60) return n + ' นาที';
  const h = Math.floor(n / 60), m = n % 60;
  return m ? h + ' ชม. ' + m + ' นาที' : h + ' ชม.';
}
function parseMins(hhmm) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : NaN;
}
function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
