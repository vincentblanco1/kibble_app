/*
 * KibbleGuard small UI enhancements (UI only, no backend calls).
 * Works on whatever the existing page scripts render; never edits their data.
 *
 * 1. Scan page: once a result is on screen, mark the page (html.kg-has-result).
 *    On phones the camera box then shrinks to a slim row and the score card
 *    shows a label thumbnail that opens full-screen. Nothing moves by itself.
 * 2. My pets (desktop): fold each pet's secondary facts (sex, birth date,
 *    vaccines, deworming) behind a "More details" toggle.
 */
(function () {
  'use strict';

  // ---- 1. scan result state + label photo (phone) -------------------------
  // Nothing is reordered and the page never scrolls by itself. After a scan
  // (html.kg-has-result) the phone's camera box shrinks to a slim row, and the
  // score card gets a thumbnail that opens the label full-screen, so people can
  // compare the label with the ingredient list without scrolling back up.
  function watchScanResult() {
    var list = document.getElementById('diagnosticCardsList');
    if (!list) return;
    var preview = document.getElementById('capturedImagePreview');
    var photoCard = document.querySelector('.kg-sec-photo');
    var scoreCard = document.querySelector('.kg-sec-score');
    var compact = null, thumb = null, lightbox = null, lastFocus = null;

    function photoSrc() {
      return (preview && preview.getAttribute('src') && !preview.classList.contains('hidden')) ? preview.src : '';
    }

    function openLightbox() {
      var src = photoSrc();
      if (!src) return;
      if (!lightbox) {
        lightbox = document.createElement('div');
        lightbox.className = 'kg-lightbox';
        lightbox.setAttribute('role', 'dialog');
        lightbox.setAttribute('aria-modal', 'true');
        lightbox.setAttribute('aria-label', 'Label photo');
        lightbox.hidden = true;
        lightbox.innerHTML = '<button type="button" class="kg-lightbox-close" aria-label="Close photo"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
          '<img alt="Photo of the scanned label"><p>Pinch to zoom. Tap outside the photo to close.</p>';
        document.body.appendChild(lightbox);
        lightbox.addEventListener('click', function (e) { if (e.target.tagName !== 'IMG') closeLightbox(); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !lightbox.hidden) closeLightbox(); });
      }
      lightbox.querySelector('img').src = src;
      lastFocus = document.activeElement;
      lightbox.hidden = false;
      lightbox.querySelector('.kg-lightbox-close').focus();
    }
    function closeLightbox() {
      lightbox.hidden = true;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    function buildPhoneParts() {
      if (!photoCard || compact) return;
      compact = document.createElement('button');
      compact.type = 'button';
      compact.className = 'kg-photo-compact';
      photoCard.appendChild(compact);
      compact.addEventListener('click', function () { if (photoSrc()) openLightbox(); });
      if (scoreCard) {
        thumb = document.createElement('button');
        thumb.type = 'button';
        thumb.className = 'kg-score-thumb';
        thumb.hidden = true;
        thumb.setAttribute('aria-label', 'View the label photo');
        thumb.innerHTML = '<img alt=""><span>Label</span>';
        scoreCard.appendChild(thumb);
        thumb.addEventListener('click', openLightbox);
      }
      // Taking or uploading a new photo brings the full camera box back.
      var cam = document.getElementById('headerCameraLink');
      var upload = document.getElementById('labelUploadInput');
      if (cam) cam.addEventListener('click', function () { photoCard.classList.add('kg-photo-expanded'); });
      if (upload) upload.addEventListener('change', function () { photoCard.classList.add('kg-photo-expanded'); });
    }

    function refreshPhoto() {
      if (!compact) return;
      var src = photoSrc();
      compact.innerHTML = src
        ? '<img alt="" src="' + src.replace(/"/g, '&quot;') + '"><span><span class="kg-pc-title">Label photo</span><span class="kg-pc-sub">Tap to view full size</span></span>'
        : '<span class="kg-pc-none"><i class="fa-regular fa-image" aria-hidden="true"></i></span><span><span class="kg-pc-title">No photo saved for this scan</span><span class="kg-pc-sub">Use Camera or Upload to scan again</span></span>';
      compact.disabled = !src;
      if (thumb) {
        thumb.hidden = !src;
        if (src) thumb.querySelector('img').src = src;
      }
    }

    var had = false;
    function check() {
      var has = !!list.querySelector('.diagnostic-item');
      document.documentElement.classList.toggle('kg-has-result', has);
      // A new result arrived: shrink the camera box again.
      if (has && !had && photoCard) photoCard.classList.remove('kg-photo-expanded');
      had = has;
      refreshPhoto();
    }

    buildPhoneParts();
    new MutationObserver(check).observe(list, { childList: true, subtree: true });
    if (preview) new MutationObserver(refreshPhoto).observe(preview, { attributes: true, attributeFilter: ['src', 'class'] });
    check();
  }

  // ---- 2. pet card "More details" -----------------------------------------
  function foldPetDetails() {
    var grid = document.getElementById('petProfilesGrid');
    if (!grid) return;
    var n = 0;
    function apply() {
      Array.prototype.forEach.call(grid.querySelectorAll('[data-pet-id]'), function (card) {
        if (card.querySelector('.kg-more-btn')) return;
        var boxes = card.querySelectorAll(':scope > .grid');
        if (boxes.length < 2) return;
        var details = boxes[1];
        details.id = details.id || 'kg-pet-more-' + (++n);
        details.classList.add('kg-pet-more');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'kg-more-btn';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', details.id);
        btn.innerHTML = '<span>More details</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';
        btn.addEventListener('click', function () {
          var open = btn.getAttribute('aria-expanded') !== 'true';
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
          btn.firstChild.textContent = open ? 'Fewer details' : 'More details';
          card.classList.toggle('kg-pet-open', open);
        });
        details.parentNode.insertBefore(btn, details);
      });
    }
    new MutationObserver(apply).observe(grid, { childList: true });
    apply();
  }

  function init() { watchScanResult(); foldPetDetails(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
