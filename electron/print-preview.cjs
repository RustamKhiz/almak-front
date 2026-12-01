const { app, BrowserWindow, session } = require('electron');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const policy = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`;

async function renderPrintPreview(html) {
  if (typeof html !== 'string' || !html.trim() || Buffer.byteLength(html) > 2 * 1024 * 1024) {
    throw new Error('Invalid print preview document');
  }

  const assets = app.isPackaged ? 'dist/almak/browser' : 'public';
  const logo = await readFile(path.join(__dirname, '..', assets, 'logo-bw.jpg'));
  const document =
    policy + html.replace('src="almak-print-logo.jpg"', `src="data:image/jpeg;base64,${logo.toString('base64')}"`);
  const url = `data:text/html;charset=utf-8;base64,${Buffer.from(document).toString('base64')}`;
  const isolatedSession = session.fromPartition('print-preview');
  isolatedSession.webRequest.onBeforeRequest((request, callback) => {
    callback({ cancel: !request.url.startsWith('data:') });
  });
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolatedSession,
      sandbox: true,
      javascript: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await window.loadURL(url);
    const pdf = await window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
    return pdf.toString('base64');
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

module.exports = { renderPrintPreview };
