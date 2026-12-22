// =====================================================================
//  ScanLink.gs  (วางในโปรเจกต์ Apps Script ของ LINE Bot เป็นไฟล์ใหม่)
//  ส่งคำถามเรื่องเวลางานไปถามแอปลงเวลา แล้วคืนข้อความตอบกลับ
//  ชีตและบัญชี Google ของบอตกับแอปลงเวลาไม่ต้องแชร์ให้กัน
// ---------------------------------------------------------------------
//  ตั้งค่าที่ Project Settings > Script properties ของบอต
//    SCAN_URL   ลิงก์ Web app ของแอปลงเวลา (ลงท้าย /exec)
//    SCAN_KEY   รหัสลับ ได้จากการรัน createLineKey ฝั่งแอปลงเวลา
//  ขั้นตอนติดตั้งทั้งหมดอยู่ในไฟล์ INSTALL.md
//  คำสั่งที่พนักงานพิมพ์: เวลางาน / เวลาเดือนนี้ / ผูก 123456 / ยกเลิกผูก
// =====================================================================
const SCAN_WORDS = /^(เวลางาน|เวลาเดือนนี้|เช็[กค]เวลา|ยกเลิกผูก|ผูก\s*\d{6})$/;

// คืน null ถ้าไม่ใช่คำสั่งเวลางาน (ให้บอตทำงานตามเดิม) หรือคืนข้อความที่ต้องตอบกลับ
// ในกลุ่มคืน null เสมอ บอตจึงเงียบในกลุ่มเหมือนเดิม
function scanLinkReply(event) {
  const isText = event && event.type === 'message' && event.message && event.message.type === 'text';
  if (!isText || !event.source || event.source.type !== 'user') return null;
  const text = String(event.message.text || '').replace(/\s+/g, ' ').trim();
  if (!SCAN_WORDS.test(text)) return null;

  return askScanApp(event.source.userId, text);
}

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
