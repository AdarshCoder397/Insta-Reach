import { app, BrowserWindow, dialog, Menu, session, shell } from 'electron';
import { randomBytes } from 'node:crypto'; import { join } from 'node:path';
// Data lives in ~/Library/Application Support/Insta-Reach/data, never inside the app or the source folder.
process.env.DESK_DATA ??= join(app.getPath('userData'), 'data');
process.env.DESK_DIST ??= join(app.getAppPath(), 'web', 'dist');
let desk: BrowserWindow | null = null; let insta: BrowserWindow | null = null; let home = '';
const host = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.hostname : ''; } catch { return ''; } };
const isInsta = (u: string) => /(^|\.)(instagram\.com|ig\.me)$/.test(host(u));
const outside = (u: string) => { if (host(u)) void shell.openExternal(u); };
const secure = { contextIsolation: true, sandbox: true, nodeIntegration: false };

/** One ordinary Instagram window beside the desk. You sign in and press Send yourself; the app never reads or controls it. */
function openInstagram(url: string) {
  if (!insta) {
    const b = desk?.getBounds();
    insta = new BrowserWindow({ width: 480, height: b?.height ?? 820, ...(b ? { x: b.x + b.width - 40, y: b.y } : {}), title: 'Instagram', webPreferences: { ...secure, partition: 'persist:instagram' } });
    insta.on('closed', () => { insta = null; });
    insta.webContents.setWindowOpenHandler(({ url: u }) => { if (isInsta(u)) void insta?.loadURL(u); else outside(u); return { action: 'deny' }; });
    insta.webContents.on('will-navigate', (e, u) => { if (!isInsta(u) && !/(^|\.)facebook\.com$/.test(host(u))) { e.preventDefault(); outside(u); } });
  }
  insta.loadURL(url).catch(() => {}); insta.show(); insta.focus();
}
function openDesk() {
  if (desk) { desk.show(); return; }
  desk = new BrowserWindow({ width: 1280, height: 840, minWidth: 420, minHeight: 560, title: 'Insta-Reach', titleBarStyle: 'hiddenInset', show: false, webPreferences: secure });
  desk.once('ready-to-show', () => desk?.show()); desk.on('closed', () => { desk = null; });
  desk.on('page-title-updated', (_, t) => app.setBadgeCount(Number(/^\((\d+)\)/.exec(t)?.[1] ?? 0)));
  desk.webContents.setWindowOpenHandler(({ url }) => { if (isInsta(url)) openInstagram(url); else outside(url); return { action: 'deny' }; });
  desk.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(home)) { e.preventDefault(); outside(u); } });
  void desk.loadURL(home);
}
async function next() { openDesk(); desk!.focus(); await desk!.webContents.executeJavaScript("window.dispatchEvent(new Event('desk-next'))", true); }

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (home) openDesk(); }); app.on('activate', () => { if (home) openDesk(); });
  app.on('window-all-closed', () => {}); // stays in the Dock and keeps checking for replies until you quit
  app.whenReady().then(async () => {
    const key = randomBytes(24).toString('hex'); const { start } = await import('../server/index.ts');
    home = `http://localhost:${await start(47820, key)}/`; const main = session.defaultSession;
    main.webRequest.onBeforeSendHeaders({ urls: [home + '*'] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, 'x-desk-key': key } }));
    main.setPermissionRequestHandler((_, p, cb) => cb(p === 'clipboard-sanitized-write' || p === 'notifications'));
    session.fromPartition('persist:instagram').setPermissionRequestHandler((_, __, cb) => cb(false));
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' },
      { label: 'Outreach', submenu: [{ label: 'Copy and Open, or Mark Sent and Go On', accelerator: 'Cmd+J', click: () => void next() }, { type: 'separator' }, { label: 'Show Desk', accelerator: 'Cmd+1', click: openDesk }, { label: 'Show Instagram', accelerator: 'Cmd+2', click: () => insta ? insta.show() : openInstagram('https://www.instagram.com/') }] },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }, { role: 'windowMenu' }]));
    openDesk();
  }).catch(e => { dialog.showErrorBox('Insta-Reach could not start', String(e?.message ?? e)); app.exit(1); });
}
