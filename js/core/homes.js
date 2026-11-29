/* Homes: the places the database can be synced to. Each home exposes
     pullIfChanged() -> a database document if the home changed since we last looked,
                        null if unchanged, false if the home is empty
     push(doc)       -> write the whole database
   The store decides when to call them. Add another home (Dropbox, iCloud) by adding one object here. */
(function (NW) {
  'use strict';
  const U = NW.util;
  const FILE_NAME = 'inet-data.json';
  const FOLDER_NAME = 'I-Net';
  const OLD_FILE_NAME = 'networking-tool-data.json';   // used before the rename; still found and kept in use
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  // Drive always; Gmail's read-only permission too once Gmail is switched on for this device.
  function scopes() { return SCOPE + (NW.device.get().gmail ? ' ' + GMAIL_SCOPE : ''); }
  const DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

  function err(code, message) { return { code: code, message: message }; }

  // ================= Google Drive =====================================================
  // Sign-in uses Google's redirect flow for browser apps: leave for Google, come back with a
  // one-hour access token in the address. No library, no pop-up, works in a home-screen app.
  const drive = {
    id: 'drive', label: 'Google Drive',
    authPrompt: 'Google Drive needs you to sign in again.',
    configured: function () { return !!NW.device.get().drive.clientId; },
    hasToken: function () { const d = NW.device.get().drive; return !!d.token && d.exp > Date.now() + 30000; },

    signIn: function (silent) {
      const d = NW.device.get().drive;
      if (!d.clientId) throw err('needs_auth', 'Add your Google client ID in Settings first.');
      const state = U.uid('s');
      const gmail = !!NW.device.get().gmail;
      try { sessionStorage.setItem('nw.oauth', JSON.stringify({ state: state, back: location.hash || '#week', silent: !!silent, gmail: gmail })); } catch (e) {}
      const p = new URLSearchParams({ client_id: d.clientId, redirect_uri: NW.device.appUrl(), response_type: 'token', scope: scopes(), include_granted_scopes: 'true', state: state });
      if (silent) p.set('prompt', 'none');
      if (d.email) p.set('login_hint', d.email);
      location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
    },
    // Called once at boot. Returns true if the address held a Google reply (handled either way).
    handleReturn: function () {
      const h = location.hash.replace(/^#/, '');
      if (!/(^|&)(access_token|error)=/.test(h) || !/(^|&)state=/.test(h)) return false;
      const p = new URLSearchParams(h);
      let saved = {};
      try { saved = JSON.parse(sessionStorage.getItem('nw.oauth') || '{}'); sessionStorage.removeItem('nw.oauth'); } catch (e) {}
      const back = saved.back && !/access_token|error=/.test(saved.back) ? saved.back : '#week';
      history.replaceState(null, '', location.pathname + location.search + back);
      if (!saved.state || saved.state !== p.get('state')) return true;      // not our request: ignore it
      if (p.get('access_token')) {
        NW.device.set({ drive: { token: p.get('access_token'), exp: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000, scopes: p.get('scope') || '' } });
        if (saved.gmail) NW.device.set({ gmailNeedsConsent: false });
        drive.whoAmI();
      } else if (saved.silent && saved.gmail) {
        // Gmail permission not given on this account yet: keep Drive working, and ask for Gmail from Settings.
        NW.device.set({ gmail: false, gmailNeedsConsent: true });
        drive.signIn(true);
      } else if (!saved.silent) {
        NW.emit('toast', { msg: 'Google sign-in did not complete (' + p.get('error') + ').', kind: 'crit' });
      }
      return true;
    },
    // Quiet renewal at start-up: one fast bounce through Google when the hour-long token has lapsed.
    renewAtStart: function () {
      if (NW.device.get().home !== 'drive' || !drive.configured() || drive.hasToken() || !navigator.onLine) return false;
      try { if (sessionStorage.getItem('nw.renewed')) return false; sessionStorage.setItem('nw.renewed', '1'); } catch (e) { return false; }
      drive.signIn(true);
      return true;
    },
    signOut: function () { NW.device.set({ drive: { token: '', exp: 0, scopes: '' } }); },

    api: async function (url, opts) {
      if (!drive.hasToken()) throw err('needs_auth', 'Sign in to Google Drive.');
      opts = opts || {};
      const headers = Object.assign({ authorization: 'Bearer ' + NW.device.get().drive.token }, opts.headers || {});
      let res;
      try { res = await fetch(url, { method: opts.method || 'GET', headers: headers, body: opts.body }); }
      catch (e) { throw err('offline', 'Could not reach Google Drive.'); }
      if (res.status === 401) { drive.signOut(); throw err('needs_auth', 'Google sign-in expired.'); }
      if (res.status === 404) throw err('not_found', 'The data file is no longer in Drive.');
      if (!res.ok) {
        let detail = '';
        try { const j = await res.json(); detail = (j.error && j.error.message) || ''; } catch (e) {}
        throw err('error', 'Google Drive said: ' + (detail || res.status));
      }
      return opts.raw ? res.text() : res.json();
    },
    whoAmI: function () {
      drive.api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(function (j) {
        if (j.user && j.user.emailAddress) NW.device.set({ drive: { email: j.user.emailAddress } });
      }).catch(function () {});
    },
    find: async function () {
      const names = [FILE_NAME, OLD_FILE_NAME];
      for (let i = 0; i < names.length; i++) {
        const q = encodeURIComponent("name='" + names[i] + "' and trashed=false");
        const j = await drive.api(DRIVE + '?q=' + q + '&spaces=drive&orderBy=modifiedTime desc&fields=files(id,version,modifiedTime)');
        if (j.files && j.files[0]) return j.files[0];
      }
      return null;
    },
    pullIfChanged: async function () {
      const d = NW.device.get().drive;
      let meta = null;
      if (d.fileId) {
        try { meta = await drive.api(DRIVE + '/' + d.fileId + '?fields=id,version,trashed'); }
        catch (e) { if (e.code !== 'not_found') throw e; }
        if (meta && meta.trashed) meta = null;
      }
      if (!meta) {
        meta = await drive.find();
        NW.device.set({ drive: { fileId: meta ? meta.id : '', version: '' } });
        if (!meta) return false;
      }
      if (String(meta.version) === String(NW.device.get().drive.version)) return null;
      const text = await drive.api(DRIVE + '/' + meta.id + '?alt=media', { raw: true });
      NW.device.set({ drive: { version: String(meta.version) } });
      try { return JSON.parse(text); } catch (e) { throw err('error', 'The data file in Drive is not readable. Restore it from Drive version history.'); }
    },
    push: async function (doc) {
      const d = NW.device.get().drive;
      const body = JSON.stringify(doc);
      let meta;
      if (d.fileId) {
        meta = await drive.api(UPLOAD + '/' + d.fileId + '?uploadType=media&fields=id,version', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: body });
      } else {
        // First save: make a folder you can move anywhere in Drive, then the file inside it.
        const fq = encodeURIComponent("name='" + FOLDER_NAME + "' and mimeType='application/vnd.google-apps.folder' and trashed=false");
        const found = await drive.api(DRIVE + '?q=' + fq + '&spaces=drive&fields=files(id)');
        let folderId = found.files && found.files[0] && found.files[0].id;
        if (!folderId) {
          const made = await drive.api(DRIVE + '?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }) });
          folderId = made.id;
        }
        const boundary = 'nwtool' + Date.now();
        const multi = '--' + boundary + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' +
          JSON.stringify({ name: FILE_NAME, parents: [folderId], mimeType: 'application/json' }) +
          '\r\n--' + boundary + '\r\ncontent-type: application/json\r\n\r\n' + body + '\r\n--' + boundary + '--';
        meta = await drive.api(UPLOAD + '?uploadType=multipart&fields=id,version', { method: 'POST', headers: { 'content-type': 'multipart/related; boundary=' + boundary }, body: multi });
      }
      NW.device.set({ drive: { fileId: meta.id, version: String(meta.version) } });
    }
  };

  // ================= A file on this computer (Chrome and Edge on desktop) ================
  let handle = null;
  const file = {
    id: 'file', label: 'A file on this computer',
    authPrompt: 'Allow access to your data file to keep saving.',
    supported: function () { return typeof window.showSaveFilePicker === 'function'; },
    init: async function () { try { handle = (await NW.idb.get('fileHandle')) || null; } catch (e) { handle = null; } },
    name: function () { return handle ? handle.name : ''; },
    choose: async function (existing) {
      const types = [{ description: 'I-Net data', accept: { 'application/json': ['.json'] } }];
      const h = existing ? (await window.showOpenFilePicker({ types: types }))[0] : await window.showSaveFilePicker({ suggestedName: FILE_NAME, types: types });
      handle = h;
      await NW.idb.set('fileHandle', h);
      NW.device.set({ file: { lastSeen: 0, name: h.name } });
      return h.name;
    },
    // Browsers ask again for file access after a restart; this must run from a click.
    allow: async function () {
      if (!handle) throw err('needs_auth', 'Choose a file first.');
      const ok = (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      if (!ok) throw err('needs_auth', 'File access was not allowed.');
      return true;
    },
    ready: async function () {
      if (!handle) throw err('needs_auth', 'Choose a data file in Settings.');
      if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') throw err('needs_auth', 'Allow access to your data file.');
    },
    pullIfChanged: async function () {
      await file.ready();
      let f;
      try { f = await handle.getFile(); } catch (e) { throw err('error', 'The data file has moved or been deleted. Choose it again in Settings.'); }
      if (!f.size) return false;
      if (f.lastModified === NW.device.get().file.lastSeen) return null;
      const text = await f.text();
      NW.device.set({ file: { lastSeen: f.lastModified } });
      try { return JSON.parse(text); } catch (e) { throw err('error', 'The data file is not readable.'); }
    },
    push: async function (doc) {
      await file.ready();
      const w = await handle.createWritable();
      await w.write(JSON.stringify(doc, null, 1));
      await w.close();
      NW.device.set({ file: { lastSeen: (await handle.getFile()).lastModified } });
    }
  };

  NW.homes = {
    drive: drive, file: file,
    current: function () {
      const h = NW.device.get().home;
      if (h === 'drive') return drive.configured() ? drive : null;
      if (h === 'file') return file.supported() ? file : null;
      return null;
    },
    FILE_NAME: FILE_NAME, FOLDER_NAME: FOLDER_NAME
  };
})(window.NW);
