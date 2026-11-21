/* KibbleGuard: home-cooked meal check (add-on, loaded after the scan page's own scripts)
 *
 * Adds a "Home-cooked meal" mode to results.html and mobile-results.html. The owner picks
 * a pet, lists what is in the meal and answers five cooking questions; each ingredient is
 * rated against the same ingredient data the wiki uses (GET /api/wiki-ingredients, the
 * pet's species row) and against the pet's allergy list (GET /api/pets).
 *
 * Backend contract: read-only. It calls only the two GET endpoints above, which already
 * exist, and saves nothing. It does not touch results.js state; the only interaction with
 * the label-scan side is pressing its own Cancel-camera button if the live camera is
 * running when the owner switches to this mode.
 *
 * Rating rules, safest-first:
 *   - The species row's `risk` decides the tier: toxic / highly toxic -> Toxic,
 *     caution -> Caution, safe -> Safe, anything else -> Caution.
 *   - No row for this species, or no match in the database -> Unknown ("ask your vet"),
 *     never Safe.
 *   - When a typed name only partly matches several entries, the riskiest one is used and
 *     the card says which entry it was compared with.
 *   - A cooking question left unanswered is flagged as "not sure", never treated as "No".
 */
(function () {
  'use strict';

  var root = document.getElementById('mealCheck');
  if (!root) return;

  var IS_MOBILE = /(^|\/)mobile-[^\/]*$/.test(window.location.pathname);
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
  var isFeline = function (v) { return /fel|cat/i.test(String(v || '')); };
  var norm = function (s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9ñ\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  // crude singular so "eggs" finds "egg" and "carrots" finds "carrot"
  var sing = function (w) {
    if (w.length <= 3) return w;
    if (/(sh|ch|x|o)es$/.test(w)) return w.slice(0, -2);   // potatoes -> potato, dishes -> dish
    if (/[^s]s$/.test(w)) return w.slice(0, -1);           // carrots -> carrot, eggs -> egg
    return w;
  };
  var key = function (s) { return norm(s).split(' ').map(sing).join(' '); };
  var hasPhrase = function (hay, needle) {
    if (!needle) return false;
    return (' ' + hay + ' ').indexOf(' ' + needle + ' ') !== -1;
  };

  var kgUser = (function () { try { return JSON.parse(localStorage.getItem('kibbleguard_user')) || {}; } catch (e) { return {}; } })();
  var kgUserId = kgUser.id || 1;

  // ---------------------------------------------------------------- mode switch
  // Three tabs: label (the original scan), meal (this file) and portion (portion-calc.js).
  // html.kg-alt-mode is on for any tab other than label; the CSS uses it to hide the
  // label-scan blocks. Other add-ons hear about changes through the
  // "kg:checkfood-mode" event (detail = mode name).
  var TABS = [
    { mode: 'label', el: $('mealModeLabelTab') },
    { mode: 'meal', el: $('mealModeMealTab') },
    { mode: 'portion', el: $('portionModeTab') }
  ].filter(function (t) { return t.el; });

  function stopLiveCamera() {
    var video = $('liveVideoFeed');
    var cancel = $('cancelCameraBtn');
    if (video && video.srcObject && cancel) cancel.click();
  }

  function setMode(mode, fromUser) {
    if (!TABS.some(function (t) { return t.mode === mode; })) mode = 'label';
    var html = document.documentElement;
    html.classList.toggle('kg-alt-mode', mode !== 'label');
    html.classList.toggle('kg-meal-mode', mode === 'meal');
    html.classList.toggle('kg-portion-mode', mode === 'portion');
    TABS.forEach(function (t) {
      t.el.setAttribute('aria-selected', String(t.mode === mode));
      t.el.tabIndex = t.mode === mode ? 0 : -1;
    });
    if (mode !== 'label') stopLiveCamera();
    if (mode === 'meal') ensureLoaded();
    if (fromUser) {
      try {
        var u = new URL(window.location.href);
        if (mode !== 'label') u.searchParams.set('mode', mode); else u.searchParams.delete('mode');
        history.replaceState(history.state, '', u.toString());
      } catch (e) { /* old browser: the mode just isn't remembered in the address */ }
    }
    try { document.dispatchEvent(new CustomEvent('kg:checkfood-mode', { detail: mode })); } catch (e) { /* very old browser */ }
  }

  TABS.forEach(function (t, i) {
    t.el.addEventListener('click', function () { setMode(t.mode, true); });
    t.el.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var next = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
      next.el.focus(); next.el.click();
    });
  });

  // ---------------------------------------------------------------- data
  var wiki = { Canine: [], Feline: [] };   // [{ name, names:[keys], risk, score, notes, alt }]
  var wikiAll = [];                       // display names for suggestions (both species)
  var pets = [];
  var selectedPet = null;
  var loaded = null;

  function tierOf(risk) {
    var r = String(risk || '').toLowerCase();
    if (r === 'toxic' || r === 'highly toxic') return 'toxic';
    if (r === 'caution') return 'caution';
    if (r === 'safe') return 'safe';
    return 'caution';
  }

  function indexRows(rows) {
    return (rows || []).map(function (r) {
      var names = [r.primary_name].concat(String(r.aliases || '').split(/[,;]/))
        .map(key).filter(Boolean);
      return {
        id: r.ingredient_id,
        name: r.primary_name,
        names: names,
        tier: tierOf(r.risk),
        score: r.severity_score,
        notes: r.notes || '',
        alt: r.alternatives_guidance || ''
      };
    });
  }

  function ensureLoaded() {
    if (loaded) return loaded;
    setHint('Loading the ingredient list…', false);
    var wikiReq = fetch('/api/wiki-ingredients')
      .then(function (res) { if (!res.ok) throw new Error('Server returned ' + res.status); return res.json(); })
      .then(function (data) {
        wiki.Canine = indexRows(data.dog);
        wiki.Feline = indexRows(data.cat);
        var seen = {};
        wiki.Canine.concat(wiki.Feline).forEach(function (w) {
          if (w.name && !seen[w.name.toLowerCase()]) { seen[w.name.toLowerCase()] = 1; wikiAll.push(w.name); }
        });
        wikiAll.sort(function (a, b) { return a.localeCompare(b); });
      });
    var petReq = fetch('/api/pets?user_id=' + encodeURIComponent(kgUserId))
      .then(function (res) { if (!res.ok) throw new Error('Server returned ' + res.status); return res.json(); })
      .then(function (rows) { pets = (rows || []).map(function (p) { return Object.assign({}, p, { species: isFeline(p.species) ? 'Feline' : 'Canine' }); }); })
      .catch(function (err) { console.warn('[meal check] pets not loaded:', err); pets = []; });

    loaded = Promise.all([wikiReq, petReq]).then(function () {
      if (!pets.length) {
        pets = [
          { id: 'any-dog', name: 'Any dog', species: 'Canine', allergies: '' },
          { id: 'any-cat', name: 'Any cat', species: 'Feline', allergies: '' }
        ];
      }
      var wanted = new URLSearchParams(window.location.search).get('pet');
      selectedPet = (wanted && pets.filter(function (p) { return String(p.id) === wanted || (p.name || '').toLowerCase() === wanted.toLowerCase(); })[0]) || pets[0];
      drawPets();
      setHint('', false);
      updateButton();
    }).catch(function (err) {
      console.error('[meal check] ingredient list not loaded:', err);
      loaded = null;   // let the next attempt try again
      setHint('Couldn’t load the ingredient list. Check your connection, then switch tabs to try again.', true);
      if (checkBtn) checkBtn.disabled = true;
    });
    return loaded;
  }

  // ---------------------------------------------------------------- pet picker
  var petList = $('mealPetList');
  var petNote = $('mealPetNote');

  function allergiesOf(p) {
    return String(Array.isArray(p.allergies) ? p.allergies.join(',') : (p.allergies || ''))
      .split(',').map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function drawPets() {
    if (!petList) return;
    petList.innerHTML = pets.map(function (p) {
      var on = selectedPet && String(selectedPet.id) === String(p.id);
      var icon = p.species === 'Feline' ? 'fa-cat' : 'fa-dog';
      if (IS_MOBILE) {
        return '<button type="button" class="kg-meal-pet' + (on ? ' is-on' : '') + '" data-meal-pet="' + esc(p.id) + '" aria-pressed="' + on + '">' +
          '<span class="kg-meal-pet-ico"><i class="fa-solid ' + icon + '" aria-hidden="true"></i></span>' + esc(p.name) + '</button>';
      }
      var al = allergiesOf(p);
      var sub = esc(p.breed || (p.species === 'Feline' ? 'Cat' : 'Dog')) + (al.length ? ' · allergic to ' + esc(al.join(', ')) : '');
      return '<button type="button" class="kg-meal-pet' + (on ? ' is-on' : '') + '" data-meal-pet="' + esc(p.id) + '" aria-pressed="' + on + '">' +
        '<span class="kg-meal-pet-ico"><i class="fa-solid ' + icon + '" aria-hidden="true"></i></span>' +
        '<span class="min-w-0 text-left"><span class="block font-extrabold text-sm text-[#182811]">' + esc(p.name) + '</span>' +
        (on ? '<span class="block text-[11px] text-[#5c6857]">' + sub + '</span>' : '') + '</span>' +
        (on ? '<i class="fa-solid fa-circle-check text-[#45671d] ml-auto" aria-hidden="true"></i>' : '') + '</button>';
    }).join('');
    if (petNote) {
      var al = selectedPet ? allergiesOf(selectedPet) : [];
      petNote.textContent = !selectedPet ? '' : al.length ? selectedPet.name + ' is allergic to ' + al.join(', ') : 'No allergies on ' + selectedPet.name + '’s profile';
    }
    updateButton();
  }

  petList && petList.addEventListener('click', function (e) {
    var b = e.target.closest('[data-meal-pet]');
    if (!b) return;
    var id = b.getAttribute('data-meal-pet');
    selectedPet = pets.filter(function (p) { return String(p.id) === id; })[0] || selectedPet;
    drawPets();
    markStale();
  });

  // ---------------------------------------------------------------- ingredients
  var input = $('mealIngredientInput');
  var suggest = $('mealSuggest');
  var chipBox = $('mealChips');
  var quick = $('mealQuickAdd');
  var items = [];   // display strings as the owner typed or picked them
  var QUICK = ['Chicken', 'Pork', 'Beef', 'Fish', 'Egg', 'Rice', 'Squash', 'Sayote', 'Carrots', 'Sweet potato', 'Malunggay', 'Onion', 'Garlic'];
  var activeSuggest = -1;

  function addItem(text) {
    var t = String(text || '').trim().replace(/\s+/g, ' ');
    if (!t) return;
    if (t.length > 60) t = t.slice(0, 60);
    t = t.charAt(0).toUpperCase() + t.slice(1);
    var k = key(t);
    if (items.some(function (x) { return key(x) === k; })) { flashChip(k); return; }
    items.push(t);
    drawChips();
    markStale();
  }

  function flashChip(k) {
    if (!chipBox) return;
    var el = chipBox.querySelector('[data-k="' + CSS.escape(k) + '"]');
    if (el) { el.classList.remove('kg-flash'); void el.offsetWidth; el.classList.add('kg-flash'); }
  }

  function drawChips() {
    if (chipBox) {
      chipBox.innerHTML = items.map(function (t, i) {
        return '<span class="kg-meal-chip" data-k="' + esc(key(t)) + '">' + esc(t) +
          '<button type="button" data-remove="' + i + '" aria-label="Remove ' + esc(t) + '"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>';
      }).join('');
    }
    if (quick) {
      var left = QUICK.filter(function (q) { return !items.some(function (x) { return key(x) === key(q); }); }).slice(0, IS_MOBILE ? 5 : 7);
      quick.innerHTML = left.length ? '<span class="text-[#5c6857]">Common:</span> ' + left.map(function (q) {
        return '<button type="button" data-add="' + esc(q) + '">+ ' + esc(q) + '</button>';
      }).join('') : '';
    }
    updateButton();
  }

  chipBox && chipBox.addEventListener('click', function (e) {
    var b = e.target.closest('[data-remove]');
    if (!b) return;
    items.splice(+b.getAttribute('data-remove'), 1);
    drawChips();
    markStale();
    if (input) input.focus();
  });
  quick && quick.addEventListener('click', function (e) {
    var b = e.target.closest('[data-add]');
    if (b) addItem(b.getAttribute('data-add'));
  });

  function drawSuggest() {
    if (!suggest || !input) return;
    var q = norm(input.value);
    var list = q.length < 2 ? [] : wikiAll.filter(function (n) { return norm(n).indexOf(q) !== -1; })
      .sort(function (a, b) { return (norm(a).indexOf(q) === 0 ? 0 : 1) - (norm(b).indexOf(q) === 0 ? 0 : 1) || a.length - b.length; })
      .slice(0, 6);
    activeSuggest = -1;
    if (!list.length) { suggest.hidden = true; suggest.replaceChildren(); input.setAttribute('aria-expanded', 'false'); return; }
    suggest.innerHTML = list.map(function (n, i) {
      return '<li role="option" id="mealOpt' + i + '" data-pick="' + esc(n) + '">' + esc(n) + '</li>';
    }).join('');
    suggest.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function moveSuggest(d) {
    var opts = suggest ? suggest.querySelectorAll('[role="option"]') : [];
    if (!opts.length) return;
    activeSuggest = (activeSuggest + d + opts.length) % opts.length;
    opts.forEach(function (o, i) { o.classList.toggle('is-active', i === activeSuggest); o.setAttribute('aria-selected', String(i === activeSuggest)); });
    input.setAttribute('aria-activedescendant', opts[activeSuggest].id);
  }

  function closeSuggest() {
    if (!suggest) return;
    suggest.hidden = true;
    activeSuggest = -1;
    if (input) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
  }

  if (input) {
    input.addEventListener('input', drawSuggest);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggest(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggest(-1); }
      else if (e.key === 'Escape') { closeSuggest(); }
      else if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        var opts = suggest ? suggest.querySelectorAll('[role="option"]') : [];
        var pick = activeSuggest >= 0 && opts[activeSuggest] ? opts[activeSuggest].getAttribute('data-pick') : input.value;
        addItem(pick);
        input.value = '';
        closeSuggest();
      } else if (e.key === 'Backspace' && !input.value && items.length) {
        items.pop(); drawChips(); markStale();
      }
    });
    input.addEventListener('blur', function () { setTimeout(closeSuggest, 150); });
  }
  var addBtn = $('mealAddBtn');
  addBtn && addBtn.addEventListener('click', function () {
    if (!input) return;
    addItem(input.value); input.value = ''; closeSuggest(); input.focus();
  });
  suggest && suggest.addEventListener('mousedown', function (e) {
    var li = e.target.closest('[data-pick]');
    if (!li) return;
    e.preventDefault();
    addItem(li.getAttribute('data-pick'));
    input.value = '';
    closeSuggest();
    input.focus();
  });

  // ---------------------------------------------------------------- cooking questions
  var QUESTIONS = [
    { name: 'meal_bones', bad: 'yes', tier: 'toxic', badge: 'Danger', title: 'Cooked bones',
      text: 'Cooked bones splinter and can cut the throat or gut.', tip: 'Take out every bone before serving.', unsure: 'whether there are bones' },
    { name: 'meal_allium', bad: 'yes', tier: 'toxic', badge: 'Toxic', title: 'Onion, garlic, leeks or chives in the cooking',
      text: 'These damage red blood cells, even cooked and even in a sauce or broth.', tip: 'Cook the pet’s portion without onion, garlic, leeks or chives.', unsure: 'whether onion or garlic went into the cooking', allium: true },
    { name: 'meal_seasoned', bad: 'yes', tier: 'caution', badge: 'Caution', title: 'Seasoning',
      text: 'Salt, soy sauce, fish sauce and seasoning mixes are hard on pets, especially small ones.', tip: 'Set the pet’s portion aside before adding seasoning.', unsure: 'whether it was seasoned' },
    { name: 'meal_fat', bad: 'yes', tier: 'caution', badge: 'Caution', title: 'Oil, butter, lard or fatty trimmings',
      text: 'Rich, fatty food can upset the stomach and trigger pancreatitis.', tip: 'Use little or no oil and trim off fat and skin.', unsure: 'how much oil or fat was used' },
    { name: 'meal_cooked', bad: 'no', tier: 'caution', badge: 'Caution', title: 'Raw or undercooked meat or eggs',
      text: 'Raw meat and eggs can carry Salmonella and other bacteria.', tip: 'Cook meat, fish and eggs all the way through.', unsure: 'whether the meat and eggs were fully cooked' }
  ];
  QUESTIONS.forEach(function (q) {
    root.querySelectorAll('input[name="' + q.name + '"]').forEach(function (r) { r.addEventListener('change', markStale); });
  });
  function answerOf(q) {
    var r = root.querySelector('input[name="' + q.name + '"]:checked');
    return r ? r.value : '';
  }

  // ---------------------------------------------------------------- matching
  function matchIngredient(text, species) {
    var k = key(text);
    var rows = wiki[species] || [];
    var other = wiki[species === 'Feline' ? 'Canine' : 'Feline'] || [];
    var exact = rows.filter(function (w) { return w.names.indexOf(k) !== -1; });
    if (exact.length) return { row: pickRiskiest(exact), how: 'exact' };
    // the typed text contains a database name ("chicken breast" -> "chicken"), longest wins
    var inside = rows.filter(function (w) { return w.names.some(function (n) { return n.length >= 3 && hasPhrase(k, n); }); });
    if (inside.length) {
      var best = 0;
      inside.forEach(function (w) { w.names.forEach(function (n) { if (hasPhrase(k, n) && n.length > best) best = n.length; }); });
      return { row: pickRiskiest(inside.filter(function (w) { return w.names.some(function (n) { return hasPhrase(k, n) && n.length === best; }); })), how: 'partial' };
    }
    // a database name contains the typed word(s) ("garlic" -> "garlic powder"): riskiest wins
    if (k.length >= 3) {
      var around = rows.filter(function (w) { return w.names.some(function (n) { return hasPhrase(n, k); }); });
      if (around.length) return { row: pickRiskiest(around), how: 'partial' };
    }
    var otherHit = other.some(function (w) { return w.names.indexOf(k) !== -1 || w.names.some(function (n) { return hasPhrase(n, k) || (n.length >= 3 && hasPhrase(k, n)); }); });
    return { row: null, how: otherHit ? 'unrated' : 'none' };
  }
  var RANK = { toxic: 3, caution: 2, safe: 1 };
  function pickRiskiest(list) {
    return list.toSorted(function (a, b) { return (RANK[b.tier] - RANK[a.tier]) || ((+b.score || 0) - (+a.score || 0)); })[0];
  }

  function allergyHit(text, row, pet) {
    var hay = [key(text)].concat(row ? row.names : []);
    var al = allergiesOf(pet);
    for (var i = 0; i < al.length; i++) {
      var a = key(al[i]);
      if (a && hay.some(function (h) { return hasPhrase(h, a); })) return al[i];
    }
    return null;
  }

  // ---------------------------------------------------------------- assess
  function assess() {
    var pet = selectedPet;
    var species = pet.species === 'Feline' ? 'Feline' : 'Canine';
    var animal = species === 'Feline' ? 'cats' : 'dogs';
    var cards = [];
    var anyAlliumListed = false;

    items.forEach(function (t) {
      var m = matchIngredient(t, species);
      var al = allergyHit(t, m.row, pet);
      if (m.row && /onion|garlic|leek|chive|allium|shallot/i.test(m.row.names.join(' ') + ' ' + t)) anyAlliumListed = true;
      var compared = m.row && m.how === 'partial' && key(m.row.name) !== key(t) ? 'Compared with “' + m.row.name + '” in our database. ' : '';
      if (!m.row) {
        cards.push({ tier: al ? 'allergy' : 'unknown', badge: al ? 'Allergy' : 'Unknown', title: t,
          text: al ? 'Matches “' + al + '” on ' + pet.name + '’s allergy list.' : (m.how === 'unrated'
            ? 'Not yet rated for ' + animal + ' in our database. Ask your vet before serving.'
            : 'Not in our ingredient database yet. Ask your vet before serving.'),
          tip: al ? 'Leave out the ' + t.toLowerCase() + ' (on ' + pet.name + '’s allergy list).' : 'Ask your vet about ' + t.toLowerCase() + ' before serving it.' });
        return;
      }
      var tier = m.row.tier;
      var card = { tier: tier, badge: tier === 'toxic' ? 'Toxic' : tier === 'caution' ? 'Caution' : 'Safe', title: t,
        text: compared + (m.row.notes || ''), score: tier === 'safe' ? null : m.row.score, alt: m.row.alt };
      if (al && tier !== 'toxic') {
        card.tier = 'allergy'; card.badge = 'Allergy';
        card.text = 'Matches “' + al + '” on ' + pet.name + '’s allergy list. ' + (m.row.notes || '');
        card.tip = 'Leave out the ' + t.toLowerCase() + ', or swap it for something not on ' + pet.name + '’s allergy list.';
      } else if (al) {
        card.text += ' Also on ' + pet.name + '’s allergy list.';
      }
      if (!card.tip && tier === 'toxic') card.tip = 'Leave out the ' + t.toLowerCase() + '.' + (m.row.alt ? ' ' + m.row.alt : '');
      if (!card.tip && tier === 'caution') card.tip = m.row.alt ? t + ': ' + m.row.alt : 'Keep the ' + t.toLowerCase() + ' to a small amount, or ask your vet.';
      cards.push(card);
    });

    var unsure = [];
    QUESTIONS.forEach(function (q) {
      var a = answerOf(q);
      if (!a) { unsure.push(q.unsure); return; }
      if (a !== q.bad) return;
      if (q.allium && anyAlliumListed) return;   // already shown as an ingredient
      cards.push({ tier: q.tier, badge: q.badge, title: q.title, text: q.text, tip: q.tip, fromAnswers: true });
    });
    if (unsure.length) {
      cards.push({ tier: 'caution', badge: 'Not sure', title: 'Unanswered cooking questions', fromAnswers: true,
        text: 'You didn’t say ' + listJoin(unsure, 'or') + '. Check before serving.',
        tip: 'Answer the cooking questions for a complete check.' });
    }
    return { pet: pet, animal: animal, cards: cards };
  }

  function listJoin(a, word) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + (word || 'and') + ' ' + a[a.length - 1]; }

  // ---------------------------------------------------------------- render
  var result = $('mealResult');
  var ORDER = { toxic: 0, allergy: 1, caution: 2, unknown: 3, safe: 4 };

  function verdictOf(r) {
    var has = function (t) { return r.cards.some(function (c) { return c.tier === t; }); };
    var names = function (t) { return r.cards.filter(function (c) { return c.tier === t; }).map(function (c) { return c.title; }); };
    if (has('toxic')) return { cls: 'toxic', icon: 'fa-triangle-exclamation', title: 'Don’t serve this', text: 'Unsafe for ' + r.animal + ': ' + listJoin(names('toxic').map(function (s) { return s.toLowerCase(); })) + '.' + (has('allergy') ? ' Also on ' + r.pet.name + '’s allergy list: ' + listJoin(names('allergy')) + '.' : '') };
    if (has('allergy')) return { cls: 'allergy', icon: 'fa-paw', title: 'Allergy alert for ' + r.pet.name, text: 'On ' + r.pet.name + '’s allergy list: ' + listJoin(names('allergy')) + '. Don’t serve this to ' + r.pet.name + '.' };
    if (has('caution')) return { cls: 'caution', icon: 'fa-circle-exclamation', title: 'Serve with caution', text: 'Nothing toxic found, but some things need care. See the fixes below.' };
    if (has('unknown')) return { cls: 'unknown', icon: 'fa-circle-question', title: 'Check with your vet first', text: 'Nothing harmful found, but ' + listJoin(names('unknown')) + (names('unknown').length > 1 ? ' aren’t' : ' isn’t') + ' in our database yet.' };
    return { cls: 'safe', icon: 'fa-circle-check', title: 'Looks safe for ' + r.pet.name, text: 'Every ingredient is rated safe for ' + r.animal + '. Keep portions sensible, and plan regular home-cooked meals with your vet so they stay balanced.' };
  }

  function cardHtml(c) {
    var score = c.score != null && c.score !== '' && c.tier !== 'safe' ? '<span class="kg-meal-score">Risk ' + esc(c.score) + '/100</span>' : '';
    return '<div class="kg-meal-item is-' + c.tier + '">' +
      '<div class="kg-meal-item-head"><span class="kg-meal-badge">' + esc(c.badge) + '</span>' +
      '<p class="kg-meal-item-title">' + esc(c.title) + (c.fromAnswers ? ' <span class="kg-meal-from">(from your answers)</span>' : '') + '</p>' + score + '</div>' +
      (c.text ? '<p class="kg-meal-item-text">' + esc(c.text) + '</p>' : '') + '</div>';
  }

  function render(r) {
    if (!result) return;
    var cards = r.cards.toSorted(function (a, b) { return ORDER[a.tier] - ORDER[b.tier]; });
    var safe = cards.filter(function (c) { return c.tier === 'safe'; });
    var rest = cards.filter(function (c) { return c.tier !== 'safe'; });
    var v = verdictOf(r);
    var tips = [];
    rest.forEach(function (c) { if (c.tip && tips.indexOf(c.tip) === -1) tips.push(c.tip); });

    var html = '<div class="kg-meal-verdict is-' + v.cls + '" role="status">' +
      '<span class="kg-meal-verdict-ico"><i class="fa-solid ' + v.icon + '" aria-hidden="true"></i></span><div>' +
      '<p class="kg-meal-verdict-kicker">Meal result for ' + esc(r.pet.name) + '</p>' +
      '<h2 class="kg-meal-verdict-title">' + esc(v.title) + '</h2>' +
      '<p class="kg-meal-verdict-text">' + esc(v.text) + '</p></div></div>';

    html += '<div class="kg-meal-card kg-meal-list"><div class="flex items-center justify-between"><h3 class="font-display font-extrabold text-[#182811]">Ingredients</h3>' +
      '<span class="text-xs text-[#5c6857]">' + items.length + ' checked</span></div>' +
      rest.map(cardHtml).join('') +
      (safe.length ? '<details class="kg-meal-item is-safe kg-meal-safe-group"' + (rest.length ? '' : ' open') + '><summary class="kg-meal-item-head">' +
        '<span class="kg-meal-badge">Safe</span><p class="kg-meal-item-title">' + (safe.length === 1 ? esc(safe[0].title) : safe.length + ' ingredients') + '</p>' +
        '<i class="fa-solid fa-chevron-down kg-meal-chev" aria-hidden="true"></i></summary>' +
        safe.map(function (c) { return '<p class="kg-meal-item-text"><strong>' + esc(c.title) + '</strong>' + (c.text ? ': ' + esc(c.text) : '') + '</p>'; }).join('') +
        '</details>' : '') + '</div>';

    if (tips.length) {
      html += '<div class="kg-meal-card"><h3 class="font-display font-extrabold text-[#182811] mb-2"><i class="fa-solid fa-wand-magic-sparkles text-[#45671d] mr-1.5" aria-hidden="true"></i>Make it safer for ' + esc(r.pet.name) + '</h3>' +
        '<ul class="kg-meal-tips">' + tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
        '<p class="text-[11px] text-[#5c6857] mt-3">Change the meal on the ' + (IS_MOBILE ? 'Edit row' : 'left') + ' and check again.</p></div>';
    }
    html += '<p class="kg-meal-foot">A guide based on our ingredient database, not a vet diagnosis.</p>';
    result.innerHTML = html;
    result.classList.remove('is-stale');
    result.removeAttribute('aria-busy');
  }

  // ---------------------------------------------------------------- check / stale / summary
  var checkBtn = $('mealCheckBtn');
  var hint = $('mealHint');
  var inputsBox = $('mealInputs');
  var summary = $('mealSummary');
  var checkedOnce = false;

  function setHint(text, isError) {
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.toggle('is-error', !!isError);
  }

  function updateButton() {
    if (!checkBtn) return;
    var name = selectedPet ? selectedPet.name : 'your pet';
    var label = $('mealCheckBtnText');
    if (label) label.textContent = (IS_MOBILE ? 'Check for ' : 'Check this meal for ') + name;
    checkBtn.disabled = !selectedPet || !items.length;
  }

  function markStale() {
    updateButton();
    if (checkedOnce && result) {
      result.classList.add('is-stale');
      var note = result.querySelector('.kg-meal-stale-note');
      if (!note) {
        note = document.createElement('p');
        note.className = 'kg-meal-stale-note';
        note.textContent = 'You changed the meal. Check again to update this result.';
        result.insertBefore(note, result.firstChild);
      }
    }
  }

  function drawSummary() {
    if (!summary) return;
    var answered = QUESTIONS.filter(function (q) { return answerOf(q) === q.bad; }).map(function (q) { return q.title.split(',')[0].toLowerCase(); });
    $('mealSummaryTitle').textContent = selectedPet.name + ' · ' + items.length + (items.length === 1 ? ' ingredient' : ' ingredients');
    $('mealSummaryText').textContent = items.join(', ') + (answered.length ? ' · ' + answered.join(', ') : '');
    var ico = $('mealSummaryIco');
    if (ico) ico.innerHTML = '<i class="fa-solid ' + (selectedPet.species === 'Feline' ? 'fa-cat' : 'fa-dog') + '" aria-hidden="true"></i>';
  }

  function collapseInputs(collapse) {
    if (!IS_MOBILE || !inputsBox || !summary) return;
    inputsBox.hidden = collapse;
    summary.hidden = !collapse;
  }

  checkBtn && checkBtn.addEventListener('click', function () {
    if (input && input.value.trim()) { addItem(input.value); input.value = ''; closeSuggest(); }
    if (!selectedPet || !items.length) { setHint('Add at least one ingredient first.', true); return; }
    ensureLoaded().then(function () {
      if (!wiki.Canine.length && !wiki.Feline.length) return;
      setHint('', false);
      // Phone: the inputs fold into one row, like the camera does after a scan. To keep the
      // page from appearing to jump, the result's first card is put exactly where the Check
      // button was on screen (the same thing browser scroll anchoring does).
      var anchorTop = IS_MOBILE ? checkBtn.getBoundingClientRect().top : null;
      render(assess());
      checkedOnce = true;
      if (IS_MOBILE) {
        drawSummary();
        collapseInputs(true);
        var first = result.firstElementChild;
        if (first && anchorTop != null) window.scrollBy(0, first.getBoundingClientRect().top - anchorTop);
      }
    });
  });

  var editBtn = $('mealEditBtn');
  editBtn && editBtn.addEventListener('click', function () {
    var top = summary.getBoundingClientRect().top;
    collapseInputs(false);
    window.scrollBy(0, inputsBox.getBoundingClientRect().top - top);
    if (input) input.focus({ preventScroll: true });
  });

  // ---------------------------------------------------------------- start
  drawChips();
  updateButton();
  setMode(new URLSearchParams(window.location.search).get('mode') || 'label', false);
})();
