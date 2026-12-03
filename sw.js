/*
 * Service worker ของแอปลงเวลา (ทำให้ติดตั้งเป็นแอปบนมือถือได้)
 *
 * กติกาที่ตั้งใจไว้ (ไม่ต้องแก้ไฟล์นี้เวลาอัปเดตหน้าเว็บ):
 * 1. หน้าเว็บ (index.html, manual.html) ดึงจากอินเทอร์เน็ตใหม่ทุกครั้ง
 *    พนักงานจึงเห็นเวอร์ชันล่าสุดทันทีที่อัปโหลดขึ้น GitHub ไม่ต้องล้างแคช
 *    ถ้าไม่มีเน็ต จะแสดงหน้า offline.html แทน
 * 2. ไม่แตะการเรียก Google Apps Script, Google Sheets, กล้อง, GPS หรือไฟล์จากเว็บอื่นเลย
 *    (ทุกอย่างที่ไม่ใช่ไฟล์ในเว็บนี้ ปล่อยให้เบราว์เซอร์จัดการเองตามปกติ)
 * 3. เก็บไว้ในเครื่องเฉพาะไอคอน manifest และหน้า offline.html
 *
 * ถ้าวันหนึ่งต้องการล้างแคชของทุกเครื่อง ให้เปลี่ยนเลขใน CACHE ด้านล่าง เช่น v1 เป็น v2
 */
const CACHE = "skp-pwa-v1";
const PRECACHE = [
  "./offline.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("skp-pwa-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // POST ลงเวลา ฯลฯ ไม่ยุ่ง
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Apps Script, CDN, ฟอนต์ ไม่ยุ่ง

  // หน้าเว็บ: เอาจากเน็ตก่อนเสมอ (ถามเซิร์ฟเวอร์ว่ามีของใหม่ไหม) ถ้าเน็ตหลุดค่อยแสดงหน้าออฟไลน์
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-cache" }).catch(() =>
        caches.match("./offline.html").then(
          (r) =>
            r ||
            new Response("ไม่มีอินเทอร์เน็ต", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            }),
        ),
      ),
    );
    return;
  }

  // ไอคอน/manifest ที่เก็บไว้: ใช้ของในเครื่องก่อน แล้วอัปเดตเบื้องหลัง
  const path = url.pathname;
  if (/\/icons\/|manifest\.webmanifest$/.test(path)) {
    event.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(req).then((hit) => {
          const net = fetch(req)
            .then((res) => {
              if (res && res.ok) c.put(req, res.clone());
              return res;
            })
            .catch(() => hit);
          return hit || net;
        }),
      ),
    );
  }
  // ไฟล์อื่น ๆ ปล่อยผ่านตามปกติ
});
