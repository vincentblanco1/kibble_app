/*
 * KibbleGuard pagination (UI only, no backend calls).
 *
 * Any list marked with data-paginate="N" is shown N items at a time, with a
 * pager underneath. The existing page scripts still render and filter the list
 * exactly as before; this file only watches the list and hides off-page items
 * with its own class, so it never changes their data, ids or inline styles.
 *
 *   data-paginate="10"            items per page
 *   data-paginate-label="scans"   word used in "Showing 1-10 of 34 scans"
 *
 * Items already hidden by a filter (style="display:none" or class "hidden") are
 * skipped, so filters and search keep working and the pager counts only matches.
 * Printing shows every item (see .kg-page-hidden in style.css).
 */
(function () {
  'use strict';

  var HIDDEN_CLASS = 'kg-page-hidden';
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function isElement(node) { return node && node.nodeType === 1; }

  function isEligible(el) {
    return el.style.display !== 'none' && !el.classList.contains('hidden');
  }

  // A stable-ish key per item, so re-rendering the same list (e.g. after
  // "mark as read") keeps you on the same page instead of jumping to page 1.
  function itemKey(el) {
    return el.getAttribute('data-id') || el.getAttribute('data-pet-id') ||
      (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  // Page numbers to show: first, last, current +/- 1, with gaps as null.
  function pageList(current, total) {
    var pages = [];
    for (var p = 1; p <= total; p++) {
      if (p === 1 || p === total || Math.abs(p - current) <= 1) pages.push(p);
      else if (pages[pages.length - 1] !== null) pages.push(null);
    }
    return pages;
  }

  function setup(list) {
    var size = parseInt(list.getAttribute('data-paginate'), 10) || 10;
    var noun = list.getAttribute('data-paginate-label') || 'items';
    var page = 1;
    var lastKeys = '';
    var scheduled = false;

    var nav = document.createElement('nav');
    nav.className = 'kg-pager';
    nav.setAttribute('aria-label', 'Pages');
    nav.hidden = true;
    list.insertAdjacentElement('afterend', nav);

    function render(focusKey) {
      var children = Array.prototype.filter.call(list.children, isElement);
      var items = children.filter(isEligible);
      var keys = items.map(itemKey).join('|');
      if (keys !== lastKeys) {
        // The set of matching items changed (new data, filter or search).
        if (lastKeys && items.length && keys.split('|')[0] !== lastKeys.split('|')[0]) page = 1;
        lastKeys = keys;
      }
      var totalPages = Math.max(1, Math.ceil(items.length / size));
      if (page > totalPages) page = totalPages;

      children.forEach(function (c) { c.classList.remove(HIDDEN_CLASS); });
      items.forEach(function (c, i) {
        if (Math.floor(i / size) + 1 !== page) c.classList.add(HIDDEN_CLASS);
      });

      if (totalPages <= 1) {
        nav.hidden = true;
        nav.replaceChildren();
        return;
      }
      var first = (page - 1) * size + 1;
      var last = Math.min(page * size, items.length);
      var html = '<p class="kg-pager-status" aria-live="polite">Showing ' + first + '–' + last +
        ' of ' + items.length + ' ' + noun + '</p><div class="kg-pager-controls">';
      html += '<button type="button" class="kg-pager-btn" data-go="prev"' + (page === 1 ? ' disabled' : '') +
        ' aria-label="Previous page"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i><span class="kg-pager-word">Previous</span></button>';
      pageList(page, totalPages).forEach(function (p) {
        if (p === null) { html += '<span class="kg-pager-gap" aria-hidden="true">…</span>'; return; }
        html += '<button type="button" class="kg-pager-btn kg-pager-num" data-go="' + p + '"' +
          (p === page ? ' aria-current="page"' : '') + ' aria-label="Page ' + p + '">' + p + '</button>';
      });
      html += '<span class="kg-pager-compact">Page ' + page + ' of ' + totalPages + '</span>';
      html += '<button type="button" class="kg-pager-btn" data-go="next"' + (page === totalPages ? ' disabled' : '') +
        ' aria-label="Next page"><span class="kg-pager-word">Next</span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>';
      html += '</div>';
      nav.hidden = false;
      nav.innerHTML = html;

      if (focusKey) {
        var target = nav.querySelector('[data-go="' + focusKey + '"]:not([disabled])') ||
          nav.querySelector('[aria-current="page"]');
        if (target) target.focus();
      }
    }

    function schedule() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () { scheduled = false; render(); });
    }

    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-go]');
      if (!btn || btn.disabled) return;
      var go = btn.getAttribute('data-go');
      if (go === 'prev') page -= 1;
      else if (go === 'next') page += 1;
      else page = parseInt(go, 10);
      render(go === 'prev' || go === 'next' ? go : String(page));
      // Bring the top of the list back into view if it scrolled off screen.
      var top = list.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight) {
        list.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    });

    // Re-page whenever the existing scripts redraw the list or filter it.
    new MutationObserver(schedule).observe(list, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style']
    });
    render();
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-paginate]'), setup);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
