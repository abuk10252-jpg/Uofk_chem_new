// الجسر بين التطبيق (الويب) ونظام ويندوز: تحميل الملفات وفتحها
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("uofkDesktop", {
  isDesktop: true,
  // يحمّل ملف من رابط (من غير قيود CORS) ويرجّع بياناتو
  download: (url) => ipcRenderer.invoke("desktop:download", url),
  // يحفظ الملف مؤقتاً ويفتحو بالبرنامج الافتراضي في ويندوز
  openFile: (name, data) => ipcRenderer.invoke("desktop:open", name, data),
});
