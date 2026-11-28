/*
 * KibbleGuard scan results: grouped ingredient list (UI only, no backend calls).
 *
 * results.js renders one card per ingredient into #diagnosticCardsList, sorted
 * worst first. This file re-arranges those same cards (it never edits their
 * content, ids or data-* attributes) into:
 *
 *   [ 2 Toxic ] [ 1 Caution ] [ 17 Safe ]      <- jump shortcuts
 *   Needs attention (3)                        <- always open, full cards
 *   Not rated (1)                              <- open, slim rows
 *   Safe ingredients (17)                      <- always open, slim rows
 *
 * Clicking a card still opens the existing detail drawer (results.js listens on
 * the list itself). Printing shows every group expanded.
 */
(function () {
  'use strict';

  // Safe ingredients are always shown in full, never behind a Show button, so a
  // pet owner sees the whole label at a glance. (Infinity = never collapse; the
  // toggle code below is kept so this can be turned back on by setting a number.)
  var COLLAPSE_SAFE_OVER = Infinity;

  function levelOf(card) {
    var c = card.className;
    if (c.indexOf('border-l-[#9333ea]') !== -1) return 'allergy';
    if (c.indexOf('border-l-[#dc2626]') !== -1) return 'toxic';
    if (c.indexOf('border-l-[#ff9800]') !== -1) return 'caution';
    if (c.indexOf('border-l-gray-400') !== -1) return 'unrated';
    return card.getAttribute('data-hazard') === 'safe' ? 'safe' : 'caution';
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function group(list) {
    var cards = Array.prototype.slice.call(list.querySelectorAll('.diagnostic-item'));
    if (!cards.length) return;
    // Already grouped (our own node moves also trigger the observer): stop here.
    var sig = cards.map(function (c) { return c.getAttribute('data-token'); }).join('|');
    if (list.querySelector(':scope > .kg-chips') && list.getAttribute('data-kg-grouped') === sig) return;

    var buckets = { allergy: [], toxic: [], caution: [], unrated: [], safe: [] };
    cards.forEach(function (c) { buckets[levelOf(c)].push(c); });
    var attention = buckets.allergy.concat(buckets.toxic, buckets.caution);
    var safe = buckets.safe;
    var unrated = buckets.unrated;
    var expanded = list.getAttribute('data-kg-safe-open') === 'true';

    // Anything results.js put in the list that is not a card (e.g. an empty message) stays as is.
    Array.prototype.forEach.call(list.querySelectorAll('.kg-findings-part'), function (n) { n.remove(); });

    var frag = document.createDocumentFragment();

    // 1. Shortcut chips
    var chips = el('div', 'kg-findings-part kg-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Jump to');
    var chipDefs = [
      ['toxic', buckets.toxic.length, 'Toxic', 'Toxic'],
      ['allergy', buckets.allergy.length, 'Allergy', 'Allergies'],
      ['caution', buckets.caution.length, 'Caution', 'Caution'],
      ['unrated', unrated.length, 'Not rated', 'Not rated'],
      ['safe', safe.length, 'Safe', 'Safe']
    ];
    chipDefs.forEach(function (d) {
      if (!d[1]) return;
      var b = el('button', 'kg-chip kg-chip-' + d[0], '<span class="kg-chip-num">' + d[1] + '</span> ' + (d[1] === 1 ? d[2] : d[3]));
      b.type = 'button';
      b.setAttribute('data-jump', d[0] === 'safe' ? 'safe' : (d[0] === 'unrated' ? 'unrated' : 'attention'));
      chips.appendChild(b);
    });
    frag.appendChild(chips);

    // 2. Needs attention
    if (attention.length) {
      var h = el('h3', 'kg-findings-part kg-group-title kg-group-attention',
        '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Needs attention <span class="kg-group-count">(' + attention.length + ')</span>');
      h.id = list.id + '-attention';
      frag.appendChild(h);
      attention.forEach(function (c) { frag.appendChild(c); });
    } else {
      frag.appendChild(el('p', 'kg-findings-part kg-all-clear',
        '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> Nothing flagged for this pet.'));
    }

    // 3. Not rated (unknown is not the same as safe, so it stays visible)
    if (unrated.length) {
      var hu = el('h3', 'kg-findings-part kg-group-title',
        'Not rated <span class="kg-group-count">(' + unrated.length + ')</span>');
      hu.id = list.id + '-unrated';
      frag.appendChild(hu);
      var uw = el('div', 'kg-findings-part kg-slim-group');
      unrated.forEach(function (c) { uw.appendChild(c); });
      frag.appendChild(uw);
    }

    // 4. Safe ingredients (always open -- see COLLAPSE_SAFE_OVER)
    if (safe.length) {
      var collapsible = safe.length > COLLAPSE_SAFE_OVER;
      var wrapId = list.id + '-safe';
      var head = el('div', 'kg-findings-part kg-safe-head');
      head.id = list.id + '-safe-head';
      if (collapsible) {
        var t = el('button', 'kg-safe-toggle',
          '<span><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Safe ingredients <span class="kg-group-count">(' + safe.length + ')</span></span>' +
          '<span class="kg-safe-toggle-action">' + (expanded ? 'Hide' : 'Show') + ' <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></span>');
        t.type = 'button';
        t.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        t.setAttribute('aria-controls', wrapId);
        head.appendChild(t);
      } else {
        head.appendChild(el('h3', 'kg-group-title kg-group-safe',
          '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> Safe ingredients <span class="kg-group-count">(' + safe.length + ')</span>'));
      }
      frag.appendChild(head);
      var sw = el('div', 'kg-findings-part kg-slim-group kg-safe-group' + (collapsible && !expanded ? ' is-collapsed' : ''));
      sw.id = wrapId;
      safe.forEach(function (c) { sw.appendChild(c); });
      frag.appendChild(sw);
    }

    list.insertBefore(frag, list.firstChild);
    list.setAttribute('data-kg-grouped', sig);
    document.documentElement.classList.add('kg-findings-grouped');
  }

  function setup(list) {
    var scheduled = false;
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () { scheduled = false; group(list); });
    }

    list.addEventListener('click', function (e) {
      var toggle = e.target.closest('.kg-safe-toggle');
      if (toggle) {
        var wrap = document.getElementById(toggle.getAttribute('aria-controls'));
        var open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.querySelector('.kg-safe-toggle-action').innerHTML = (open ? 'Hide' : 'Show') + ' <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';
        if (wrap) wrap.classList.toggle('is-collapsed', !open);
        list.setAttribute('data-kg-safe-open', open ? 'true' : 'false');
        return;
      }
      var chip = e.target.closest('.kg-chip');
      if (chip) {
        var to = chip.getAttribute('data-jump');
        var target = document.getElementById(list.id + '-' + (to === 'safe' ? 'safe-head' : to));
        if (to === 'safe') {
          var t2 = list.querySelector('.kg-safe-toggle[aria-expanded="false"]');
          if (t2) t2.click();
        }
        if (target) {
          var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
        }
      }
    });

    // results.js replaces the list's contents on every scan; regroup each time.
    new MutationObserver(schedule).observe(list, { childList: true });
    group(list);
  }

  function init() {
    var list = document.getElementById('diagnosticCardsList');
    if (list) setup(list);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
