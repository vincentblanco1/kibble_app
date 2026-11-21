/* KibbleGuard: small accessibility fixes (add-on, loaded last on mobile-pets.html,
 * mobile-index.html, auth.html and mobile-auth.html).
 *
 * Fixes things in the original pages without changing their scripts:
 *   1. Phone Pets page: the edit and delete buttons app.js draws are icons only, so
 *      screen readers just said "button". Each gets a name, e.g. "Edit Mochi".
 *   3. Phone header avatar: app.js writes the initials (e.g. "AS"); the label now
 *      includes them ("AS, your profile") so voice control can say what it sees.
 *   2. Sign-in pages: one password box serves both "Log in" and "Create account".
 *      Its autocomplete hint now follows the tab, so password managers fill the
 *      saved password on log-in and offer to save a new one on sign-up.
 * Nothing here changes what is sent to the server.
 */
(function () {
  'use strict';

  // 1. Name the icon-only pet buttons
  function nameButtons(scope) {
    (scope || document).querySelectorAll('.mobile-edit-pet, .mobile-delete-pet').forEach(function (btn) {
      if (btn.hasAttribute('aria-label')) return;
      var card = btn.closest('.tactile-card');
      var title = card && card.querySelector('h3');
      var name = title ? title.textContent.trim() : 'this pet';
      var verb = btn.classList.contains('mobile-edit-pet') ? 'Edit ' : 'Delete ';
      btn.setAttribute('aria-label', verb + name);
      btn.setAttribute('title', verb + name);
      btn.type = 'button';
      btn.querySelectorAll('i').forEach(function (i) { i.setAttribute('aria-hidden', 'true'); });
    });
  }
  if (document.querySelector('.mobile-edit-pet, .mobile-delete-pet, main')) {
    nameButtons();
    var main = document.querySelector('main') || document.body;
    new MutationObserver(function () { nameButtons(main); }).observe(main, { childList: true, subtree: true });
  }

  // 3. Avatar label includes the visible initials
  var avatar = document.getElementById('mobileHeaderAvatar');
  if (avatar) {
    var label = function () {
      var t = avatar.textContent.trim();
      avatar.setAttribute('aria-label', (t ? t + ', ' : '') + 'your profile');
    };
    label();
    new MutationObserver(label).observe(avatar, { childList: true, characterData: true, subtree: true });
  }

  // 2. Password autocomplete follows the Log in / Create account tab
  var pass = document.getElementById('passInput');
  var confirmPass = document.getElementById('confirmPassInput');
  if (pass && confirmPass) {
    var sync = function () {
      var visible = !!(confirmPass.offsetWidth || confirmPass.offsetHeight || confirmPass.getClientRects().length);
      pass.setAttribute('autocomplete', visible ? 'new-password' : 'current-password');
    };
    ['tabLogin', 'tabSignup'].forEach(function (id) {
      var t = document.getElementById(id);
      if (t) t.addEventListener('click', function () { setTimeout(sync, 0); });
    });
    sync();
  }
})();
