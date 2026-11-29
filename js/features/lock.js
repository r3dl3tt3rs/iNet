/* Screen lock: a passcode asked when the app opens on this device.
   It keeps casual eyes out. It does not encrypt the data stored in the browser. */
(function (NW) {
  'use strict';
  const h = NW.h;
  function available() { return !!(window.crypto && crypto.subtle); }
  async function digest(salt, pin) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  NW.lock = {
    available: available,
    enabled: function () { return available() && !!NW.device.get().lock; },
    set: async function (pin) {
      const salt = NW.util.uid('k');
      NW.device.set({ lock: { salt: salt, hash: await digest(salt, pin) } });
    },
    clear: function () { NW.device.set({ lock: null }); },
    check: async function (pin) {
      const l = NW.device.get().lock;
      return !!l && (await digest(l.salt, pin)) === l.hash;
    },
    // Shows the lock screen and resolves once the right passcode is entered.
    gate: function () {
      return new Promise(function (resolve) {
        const input = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', id: 'lock-pin', 'aria-label': 'Passcode', placeholder: 'Passcode' });
        const msg = h('div.draft-status', { role: 'status' });
        async function tryIt(e) {
          if (e) e.preventDefault();
          if (await NW.lock.check(input.value)) { screen.remove(); resolve(); }
          else { msg.textContent = 'That passcode is not right.'; input.value = ''; input.focus(); }
        }
        const screen = h('div.lock', h('form.lock-box', { onsubmit: tryIt },
          h('h1', 'I-Net'), h('p.muted', 'Enter your passcode to open.'), input, msg,
          h('button.btn.btn-primary', { type: 'submit' }, 'Unlock')));
        document.body.appendChild(screen);
        setTimeout(function () { input.focus(); }, 50);
      });
    }
  };
})(window.NW);
