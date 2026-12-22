// =====================================================================
//  ScanLink.gs  (วางในโปรเจกต์ Apps Script ของ LINE Bot เป็นไฟล์ใหม่)
//  ส่งคำถามเรื่องเวลางานไปถามแอปลงเวลา แล้วคืนข้อความตอบกลับ
//  ชีตและบัญชี Google ของบอตกับแอปลงเวลาไม่ต้องแชร์ให้กัน
// ---------------------------------------------------------------------
//  ตั้งค่าที่ Project Settings > Script properties ของบอต
//    SCAN_URL   ลิงก์ Web app ของแอปลงเวลา (ลงท้าย /exec)
//    SCAN_KEY   รหัสลับ ได้จากการรัน createLineKey ฝั่งแอปลงเวลา
//  ขั้นตอนติดตั้งทั้งหมดอยู่ในไฟล์ INSTALL.md
//  พนักงานกดปุ่มในเมนูของบอต (ติดตั้งด้วย setupScanMenu) หรือพิมพ์ถามเองก็ได้
//  เช่น "วันนี้เข้างานกี่โมง" "เดือนนี้มาสายกี่ครั้ง" "ผูก 123456" "ยกเลิกผูก"
// =====================================================================
const SCAN_WORDS = /^(เวลางาน|เวลาเดือนนี้|เช็[กค]เวลา|ยกเลิกผูก|ผูก\s*\d{6})$/;

// ประโยคถามเวลางาน: ต้องมีคำหลักอย่างน้อย 1 คำ และที่เหลือต้องเป็นคำประกอบทั้งหมด
// ถ้าเหลือคำอื่น (ชื่อคน เวร หนี้ สหกรณ์ ยังไง) ถือว่าไม่ใช่ แล้วปล่อยให้บอตตอบตามเดิม
const SCAN_MAIN = /เวลาเข้า-?ออกงาน|เวลาเข้า-?ออก|เวลาเข้างาน|เวลาออกงาน|เวลาเข้า|เวลาออก|เวลางาน|เช็[กค]เวลา|ลงเวลา|เข้างาน|ออกงาน|เข้ากี่โมง|ออกกี่โมง|เข้าตอนไหน|ออกตอนไหน|มาทำงาน|เข้าสาย|มาสาย|สาย|ออกก่อนเวลา|ออกก่อน|สแกน/g;
const SCAN_FILL = /เดือนที่ผ่านมา|เดือนที่แล้ว|เดือนก่อน|ย้อนหลัง|ทั้งเดือน|เดือนนี้|สัปดาห์นี้|อาทิตย์นี้|เมื่อวานนี้|เมื่อวาน|เมื่อเช้า|เช้านี้|เย็นนี้|วันนี้|กี่โมง|กี่วัน|กี่ครั้ง|กี่นาที|เท่าไหร่|เท่าไร|หรือยัง|รึยัง|แล้วยัง|หรือเปล่า|ตอนไหน|อยากรู้|อยากดู|ข้อมูล|ประวัติ|ตัวเอง|ดิฉัน|แล้ว|ไหม|มั้ย|หรือ|และ|กับ|ไป|ไว้|บ้าง|ของ|ฉัน|ผม|หนู|ขอ|ดู|เช็[กค]|ช่วย|หน่อย|ครับ|คับ|ค่ะ|คะ|นะ|จ้า|เวลา|ตอน|มา|ยัง(?!ไง)|[\s?!.,ๆ]/g;
const SCAN_PAST = /เดือนที่ผ่านมา|เดือนที่แล้ว|เดือนก่อน|ย้อนหลัง/;
const SCAN_MONTH = /เดือนนี้|ทั้งเดือน|สัปดาห์|อาทิตย์|เมื่อวาน|กี่วัน|กี่ครั้ง|ประวัติ/;

// แปลงข้อความเป็นคำสั่งที่แอปลงเวลารู้จัก  คืน null ถ้าไม่ใช่เรื่องเวลางาน
function scanCommand(text) {
  if (SCAN_WORDS.test(text)) return text;
  if (text.length > 80) return null;
  const rest = text.replace(SCAN_MAIN, '|');
  if (rest.indexOf('|') < 0 || rest.replace(SCAN_FILL, '|').replace(/\|/g, '')) return null;
  if (SCAN_PAST.test(text)) return 'ย้อนหลัง';
  return SCAN_MONTH.test(text) ? 'เวลาเดือนนี้' : 'เวลางาน';
}

// คืน null ถ้าไม่ใช่เรื่องเวลางาน (ให้บอตทำงานตามเดิม) หรือคืนข้อความที่ต้องตอบกลับ
// ในกลุ่มคืน null เสมอ บอตจึงเงียบในกลุ่มเหมือนเดิม
function scanLinkReply(event) {
  const isText = event && event.type === 'message' && event.message && event.message.type === 'text';
  if (!isText || !event.source || event.source.type !== 'user') return null;
  const cmd = scanCommand(String(event.message.text || '').replace(/\s+/g, ' ').trim());
  if (!cmd) return null;
  if (cmd === 'ย้อนหลัง') return 'ใน LINE ดูได้เฉพาะเดือนนี้ครับ เวลาของเดือนก่อน กรุณาสอบถามผู้ดูแล';

  const reply = askScanApp(event.source.userId, cmd);
  // เชื่อมสำเร็จ: บอกปุ่มที่กดได้ แทนการบอกคำที่ต้องพิมพ์
  if (/^เชื่อมเรียบร้อย/.test(reply)) return reply.replace(/\nพิมพ์ “เวลางาน”[^\n]*/, '\n\n' + SCAN_HOWTO + '\n');
  return reply.replace('พิมพ์ “เวลาเดือนนี้”', 'กดปุ่ม “เวลาเดือนนี้”');
}

const SCAN_HOWTO = 'ต่อไปไม่ต้องพิมพ์ครับ กดปุ่มในเมนูด้านล่างของแชทได้เลย\n• “เวลางานวันนี้” ดูเวลาเข้า-ออกวันนี้\n• “เวลาเดือนนี้” ดูทั้งเดือน วันสาย และวันที่ลืมลงเวลาออก';

function askScanApp(userId, text) {
  const busy = 'ตอนนี้ดึงข้อมูลเวลางานไม่ได้ กรุณาลองใหม่อีกครั้งครับ';
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('SCAN_URL');
  const key = props.getProperty('SCAN_KEY');
  if (!url || !key) return 'ระบบเช็กเวลางานยังตั้งค่าไม่ครบ กรุณาแจ้งผู้ดูแล';
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ type: 'line_bot', key: key, userId: userId, sourceType: 'user', text: text }),
      muteHttpExceptions: true
    });
    const r = JSON.parse(res.getContentText());
    return r.reply || r.message || busy;
  } catch (e) {
    console.error('ScanLink: ' + e);
    return busy;
  }
}

// รันเองจากหน้า Apps Script เพื่อเช็กว่าตั้งค่าถูก ดูผลใน Execution log
function testScanLink() {
  const reply = askScanApp('U00000000000000000000000000000000', 'เวลางาน');
  console.log(/ยังไม่ได้เชื่อม LINE/.test(reply) ? 'สำเร็จ: บอตคุยกับแอปลงเวลาได้แล้ว' : 'ยังไม่สำเร็จ: ' + reply);
}

// ---------------------------------------------------------------------
//  เมนูปุ่มด้านล่างแชท: เพิ่มแถวปุ่มแอปสแกนไว้เหนือปุ่มเดิมของบอต
//    setupScanMenu   ติดตั้ง (รันซ้ำได้)
//    removeScanMenu  กลับไปใช้เมนูเดิม
//  เมนูเดิมไม่ถูกลบ ปุ่มเดิมส่งข้อความเดิมทุกปุ่ม
// ---------------------------------------------------------------------
const SCAN_MENU_IMAGE = 'https://natthaphon123a.github.io/qr-skp-chumphonburi/linebot/menu.jpg';
const SCAN_MENU_ROW = 843;   // ความสูงแถวปุ่มแอปสแกน = ความสูงเมนูเดิม
const SCAN_MENU_OLD_TEXTS = ['สรุป', 'เวร', 'ค้าง', 'หนี้', 'งาน', 'ประกัน'];   // ปุ่มเดิมตามรูป menu.jpg

function lineMenuApi(method, path, body, blob) {
  const props = PropertiesService.getScriptProperties();
  const opt = { method: method, headers: { Authorization: 'Bearer ' + props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') }, muteHttpExceptions: true };
  if (blob) { opt.contentType = 'image/jpeg'; opt.payload = blob.getBytes(); }
  else if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  const res = UrlFetchApp.fetch('https://' + (blob ? 'api-data' : 'api') + '.line.me/v2/bot/' + path, opt);
  if (res.getResponseCode() === 404 && method === 'get') return null;
  if (res.getResponseCode() !== 200) throw new Error('LINE ตอบ ' + res.getResponseCode() + ' ที่ ' + path + ': ' + res.getContentText());
  return JSON.parse(res.getContentText() || '{}');
}

function setupScanMenu() {
  const stop = function (why) { console.log('ยังไม่ได้เปลี่ยนเมนู: ' + why); };
  if (typeof handleEvent !== 'function' || !/scanLinkReply/.test(handleEvent.toString())) {
    return stop('ไม่พบโค้ด scanLinkReply ใน Webhook.gs ให้วางโค้ด 5 บรรทัดตาม INSTALL.md ก่อน แล้ว Deploy แบบ New version');
  }
  if (!/ยังไม่ได้เชื่อม LINE/.test(askScanApp('U00000000000000000000000000000000', 'เวลางาน'))) return stop('บอตคุยกับแอปลงเวลาไม่ได้ ให้รัน testScanLink ดูสาเหตุ');

  const props = PropertiesService.getScriptProperties();
  const mine = props.getProperty('SCAN_MENU_ID');
  const now = (lineMenuApi('get', 'user/all/richmenu') || {}).richMenuId || '';
  const oldId = now && now === mine ? props.getProperty('SCAN_MENU_OLD_ID') || '' : now;
  const old = oldId ? lineMenuApi('get', 'richmenu/' + oldId) : null;
  if (!old) return stop('ไม่พบเมนูเดิมของบอต กรุณาส่งข้อความนี้ให้ผู้ดูแล');
  const texts = old.areas.map(function (a) { return a.action.text || a.action.type; });
  if (old.size.width !== 2500 || old.size.height !== 843 || texts.slice().sort().join() !== SCAN_MENU_OLD_TEXTS.slice().sort().join()) {
    return stop('ปุ่มเดิมไม่ตรงกับรูปที่เตรียมไว้ (' + old.size.width + 'x' + old.size.height + ': ' + texts.join(', ') + ')');
  }

  const image = UrlFetchApp.fetch(SCAN_MENU_IMAGE, { muteHttpExceptions: true });
  if (image.getResponseCode() !== 200) return stop('โหลดรูปเมนูไม่ได้ ให้กด Merge PR แล้วรอ 2 นาที');

  const button = function (x, text) { return { bounds: { x: x, y: 0, width: 1250, height: SCAN_MENU_ROW }, action: { type: 'message', label: text, text: text } }; };
  const menu = {
    size: { width: 2500, height: 843 + SCAN_MENU_ROW },
    selected: true,
    name: 'scan-app-menu',
    chatBarText: old.chatBarText,
    areas: [button(0, 'เวลางาน'), button(1250, 'เวลาเดือนนี้')].concat(old.areas.map(function (a) {
      return { bounds: { x: a.bounds.x, y: a.bounds.y + SCAN_MENU_ROW, width: a.bounds.width, height: a.bounds.height }, action: a.action };
    }))
  };
  const id = lineMenuApi('post', 'richmenu', menu).richMenuId;
  try {
    lineMenuApi('post', 'richmenu/' + id + '/content', null, image.getBlob());
    lineMenuApi('post', 'user/all/richmenu/' + id);
  } catch (e) {
    lineMenuApi('delete', 'richmenu/' + id);   // ไม่สำเร็จ: เมนูเดิมยังใช้อยู่ ลบเฉพาะเมนูที่ค้าง
    throw e;
  }
  props.setProperty('SCAN_MENU_ID', id);
  props.setProperty('SCAN_MENU_OLD_ID', oldId);
  if (mine && mine !== id && mine !== oldId) try { lineMenuApi('delete', 'richmenu/' + mine); } catch (e) { console.log('ลบเมนูรอบก่อนไม่ได้: ' + e); }
  console.log('สำเร็จ: เพิ่มปุ่มแอปสแกนแล้ว ปิดแชทบอตแล้วเปิดใหม่ รอไม่เกิน 1 นาที');
}

function removeScanMenu() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SCAN_MENU_ID'), oldId = props.getProperty('SCAN_MENU_OLD_ID');
  if (!id || !oldId) return console.log('ไม่มีเมนูแอปสแกนให้ถอด');
  lineMenuApi('post', 'user/all/richmenu/' + oldId);
  lineMenuApi('delete', 'richmenu/' + id);
  props.deleteProperty('SCAN_MENU_ID');
  props.deleteProperty('SCAN_MENU_OLD_ID');
  console.log('กลับไปใช้เมนูเดิมแล้ว');
}
