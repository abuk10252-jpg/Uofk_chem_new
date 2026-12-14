// UofK Chem - نسخة ويندوز تشتغل أوفلاين.
// ملفات التطبيق (مجلد web) جوه الـ exe، وبتتقدّم من سيرفر محلي على الجهاز نفسو.
const { app, BrowserWindow, Menu, session, shell, ipcMain, net } = require("electron");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

// بورت ثابت عشان مكان تخزين التطبيق (تسجيل الدخول والبيانات) ما يتغير كل مرة
const PORT = 38457;
const WEB_DIR = path.join(__dirname, "web");
const AUTH_HOSTS = ["accounts.google.com", "firebaseapp.com", "web.app", "googleapis.com"];

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp",
  ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2",
  ".map": "application/json", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
};

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let origin = `http://localhost:${PORT}`;

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0]);
  if (p.endsWith("/")) p += "index";
  const base = path.normalize(path.join(WEB_DIR, p));
  if (!base.startsWith(WEB_DIR)) return null; // حماية من الخروج برا المجلد
  const candidates = [base, base + ".html", path.join(base, "index.html")];
  for (const c of candidates) {
    try { if (fs.statSync(c).isFile()) return c; } catch {}
  }
  return null;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let file = resolveFile(req.url || "/");
      // أي مسار ما عندو ملف (صفحات التطبيق) يرجع index.html، زي Firebase Hosting
      if (!file && !path.extname(req.url.split("?")[0])) file = path.join(WEB_DIR, "index.html");
      if (!file || !fs.existsSync(file)) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    server.on("error", (err) => {
      if (err.code === "EADDRINUSE") {
        // البورت مشغول: نستخدم بورت عشوائي (التخزين المحلي بيبدأ من جديد في الحالة دي)
        server.listen(0, "127.0.0.1", () => resolve(server.address().port));
      } else reject(err);
    });
    server.listen(PORT, "127.0.0.1", () => resolve(PORT));
  });
}

const isAppUrl = (u) => { try { return new URL(u).origin === origin; } catch { return false; } };
const isAuthUrl = (u) => {
  try { const h = new URL(u).hostname; return AUTH_HOSTS.some((x) => h === x || h.endsWith("." + x)); }
  catch { return false; }
};

function createWindow() {
  const iconPath = path.join(__dirname, "build", "icon.png");
  win = new BrowserWindow({
    width: 1100, height: 800, minWidth: 420, minHeight: 600,
    backgroundColor: "#002147", title: "UofK Chem", autoHideMenuBar: true,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  Menu.setApplicationMenu(null);
  win.loadURL(origin);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url) || isAuthUrl(url)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isAppUrl(url) && !isAuthUrl(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  win.on("closed", () => { win = null; });
}

// تحميل ملف من الإنترنت (بيتم من جهة التطبيق الرئيسية فما في مشاكل CORS)
ipcMain.handle("desktop:download", async (_e, url) => {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "bad url" };
    const r = await net.fetch(url);
    if (!r.ok) return { ok: false, status: r.status, error: `status ${r.status}` };
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok: true, data: buf, type: r.headers.get("content-type") || "" };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// فتح الملف بالبرنامج الافتراضي (PDF، Word، صور...)
ipcMain.handle("desktop:open", async (_e, name, data) => {
  try {
    const dir = path.join(os.tmpdir(), "uofk-chem-open");
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || "file").replace(/[\\/:*?"<>|]/g, "_");
    const target = path.join(dir, `${Date.now()}-${safe}`);
    fs.writeFileSync(target, Buffer.from(data));
    const err = await shell.openPath(target);
    return err ? { ok: false, error: err } : { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

app.whenReady().then(async () => {
  const port = await startServer();
  origin = `http://localhost:${port}`;

  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    const allowed = ["media", "notifications", "clipboard-sanitized-write", "fullscreen"];
    cb(isAppUrl(wc.getURL()) && allowed.includes(permission));
  });

  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("second-instance", () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
