/* KibbleGuard: daily portion calculator (add-on, loaded after meal-check.js)
 *
 * The "Daily portion" tab on the Check food page (results.html, mobile-results.html).
 * Estimates daily calories with the standard veterinary formula, then converts them
 * into an amount of the owner's food:
 *
 *   RER (resting energy) = 70 x weight_kg ^ 0.75
 *   MER (daily energy)   = RER x factor
 *   amount               = MER / calories per gram (or per cup / per can)
 *
 * Factors are the ranges in the 2021 AAHA Nutrition and Weight Management Guidelines
 * (Box 1), recorded in FACTORS below so a vet can check or change them in one place.
 *
 * Safety rules:
 *   - Puppies/kittens (life stage, or birthdate under 12 months) and pets marked
 *     pregnant, nursing or with a health condition get "ask your vet", never a number.
 *   - Overweight pets are fed for the target weight from the vet (weight-loss factor);
 *     without a target weight there is no number.
 *   - Thin pets get the normal amount for their current weight as a baseline, with a
 *     warning not to increase portions without a vet.
 *
 * Backend contract: read-only. It calls GET /api/pets?user_id= (weight, species,
 * life_stage, birthdate) and saves nothing; editing the weight here does not change the
 * profile.
 */
(function () {
  'use strict';

  var root = document.getElementById('portionCalc');
  if (!root) return;

  var IS_MOBILE = /(^|\/)mobile-[^\/]*$/.test(window.location.pathname);
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
  var isFeline = function (v) { return /fel|cat/i.test(String(v || '')); };

  // AAHA 2021, Box 1. [low, high] multipliers of RER.
  var FACTORS = {
    Feline: {
      neutered: [1.2, 1.4], intact: [1.4, 1.6],
      lowActivity: [1.0, 1.0],          // "inactive / obese prone"
      highActivity: null,               // no separate cat factor: use the normal range, note it
      weightLoss: 0.8                   // x RER of the target weight
    },
    Canine: {
      neutered: [1.4, 1.6], intact: [1.6, 1.8],
      lowActivity: [1.0, 1.2],
      highActivity: [1.6, 2.0],         // "light work"
      weightLoss: 1.0
    }
  };
  var LIMITS = { Feline: [0.5, 15], Canine: [0.5, 100] };
  var UNITS = {
    kg:  { label: 'kcal/kg',         perGram: function (v) { return v / 1000; }, sane: [500, 6000] },
    g:   { label: 'kcal/g',          perGram: function (v) { return v; },        sane: [0.5, 6] },
    cup: { label: 'kcal per cup',    per: 'cup', plural: 'cups',                 sane: [50, 700] },
    can: { label: 'kcal per can/pouch', per: 'can or pouch', plural: 'cans or pouches', sane: [20, 1000] }
  };

  var kgUser = (function () { try { return JSON.parse(localStorage.getItem('kibbleguard_user')) || {}; } catch (e) { return {}; } })();
  var kgUserId = kgUser.id || 1;

  var pets = [];
  var pet = null;
  var loaded = null;

  // ---------------------------------------------------------------- load
  function ensureLoaded() {
    if (loaded) return loaded;
    loaded = fetch('/api/pets?user_id=' + encodeURIComponent(kgUserId))
      .then(function (res) { if (!res.ok) throw new Error('Server returned ' + res.status); return res.json(); })
      .then(function (rows) { pets = (rows || []).map(normalisePet); })
      .catch(function (err) { console.warn('[portion] pets not loaded:', err); pets = []; })
      .then(function () {
        if (!pets.length) {
          pets = [normalisePet({ id: 'any-dog', name: 'Your dog', species: 'Canine' }), normalisePet({ id: 'any-cat', name: 'Your cat', species: 'Feline' })];
        }
        var wanted = new URLSearchParams(window.location.search).get('pet');
        selectPet((wanted && pets.filter(function (p) { return String(p.id) === wanted || p.name.toLowerCase() === wanted.toLowerCase(); })[0]) || pets[0]);
      });
    return loaded;
  }

  function normalisePet(p) {
    var w = parseFloat(p.weight);
    return {
      id: p.id, name: p.name || 'Your pet',
      species: isFeline(p.species) ? 'Feline' : 'Canine',
      breed: p.breed || '',
      lifeStage: String(p.life_stage || ''),
      birthdate: p.birthdate || '',
      weight: isFinite(w) && w > 0 ? w : null,
      condition: p.medical_conditions && !/^none$/i.test(String(p.medical_conditions).trim()) ? String(p.medical_conditions) : ''
    };
  }

  function isGrowing(p) {
    if (/puppy|kitten/i.test(p.lifeStage)) return true;
    if (p.birthdate) {
      var b = new Date(p.birthdate);
      if (!isNaN(b)) {
        var months = (Date.now() - b.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
        if (months >= 0 && months < 12) return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- pets
  var petList = $('portionPetList');
  var petNote = $('portionPetNote');

  function selectPet(p) {
    pet = p;
    var w = $('portionWeight');
    if (w) w.value = p.weight != null ? String(p.weight) : '';
    var t = $('portionTarget');
    if (t) t.value = '';
    // A condition on the profile pre-ticks the health box (the owner can untick it).
    var h = $('portionHealth');
    if (h) h.checked = !!p.condition;
    drawPets();
    calc();
  }

  function drawPets() {
    if (!petList) return;
    petList.innerHTML = pets.map(function (p) {
      var on = pet && String(pet.id) === String(p.id);
      var icon = p.species === 'Feline' ? 'fa-cat' : 'fa-dog';
      var bits = [p.breed || (p.species === 'Feline' ? 'Cat' : 'Dog'), p.lifeStage || '', p.weight != null ? p.weight + ' kg on profile' : 'no weight on profile'].filter(Boolean).join(' · ');
      if (IS_MOBILE) {
        return '<button type="button" class="kg-meal-pet' + (on ? ' is-on' : '') + '" data-portion-pet="' + esc(p.id) + '" aria-pressed="' + on + '">' +
          '<span class="kg-meal-pet-ico"><i class="fa-solid ' + icon + '" aria-hidden="true"></i></span>' + esc(p.name) + '</button>';
      }
      return '<button type="button" class="kg-meal-pet' + (on ? ' is-on' : '') + '" data-portion-pet="' + esc(p.id) + '" aria-pressed="' + on + '">' +
        '<span class="kg-meal-pet-ico"><i class="fa-solid ' + icon + '" aria-hidden="true"></i></span>' +
        '<span class="min-w-0 text-left"><span class="block font-extrabold text-sm text-[#182811]">' + esc(p.name) + '</span>' +
        (on ? '<span class="block text-[11px] text-[#5c6857]">' + esc(bits) + '</span>' : '') + '</span>' +
        (on ? '<i class="fa-solid fa-circle-check text-[#45671d] ml-auto" aria-hidden="true"></i>' : '') + '</button>';
    }).join('');
    if (petNote && pet) {
      petNote.textContent = [pet.lifeStage, pet.weight != null ? pet.weight + ' kg on profile' : 'No weight on profile yet'].filter(Boolean).join(' · ');
    }
    root.querySelectorAll('[data-portion-name]').forEach(function (el) { el.textContent = pet ? pet.name : 'your pet'; });
    var kind = $('portionHealthKind');
    if (kind) kind.textContent = pet && pet.species === 'Feline' ? 'cat' : 'dog';
  }

  petList && petList.addEventListener('click', function (e) {
    var b = e.target.closest('[data-portion-pet]');
    if (!b) return;
    var id = b.getAttribute('data-portion-pet');
    var p = pets.filter(function (x) { return String(x.id) === id; })[0];
    if (p) selectPet(p);
  });

  // ---------------------------------------------------------------- inputs
  function radio(name) {
    var r = root.querySelector('input[name="' + name + '"]:checked');
    return r ? r.value : '';
  }
  function num(id) {
    var el = $(id);
    if (!el) return null;
    var v = parseFloat(String(el.value).replace(/,/g, ''));
    return isFinite(v) && v > 0 ? v : null;
  }

  root.addEventListener('input', calc);
  root.addEventListener('change', function () { calc(); announce(); });

  // One short summary for screen readers after a field is finished (not on every keystroke).
  function announce() {
    var status = $('portionStatus'), result = $('portionResult');
    if (!status || !result) return;
    var vals = result.querySelectorAll('.kg-portion-stat-value');
    var head = result.querySelector('.kg-portion-alert .font-extrabold, .kg-portion-vet .font-display');
    var text = '';
    if (head) text = head.textContent + '. ';
    if (vals.length) text += (pet ? pet.name + ': ' : '') + vals[0].textContent.replace('\u2013', ' to ') + ' kcal a day' +
      (vals[1] ? ', ' + vals[1].textContent.replace('\u2013', ' to ') + ' of this food' : '') + '.';
    if (!text) { var e = result.querySelector('.kg-meal-empty .text-xs'); if (e) text = e.textContent; }
    status.textContent = text;
  }

  function markInvalid(id, bad) {
    var el = $(id);
    if (!el) return;
    if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
  }

  // ---------------------------------------------------------------- calculation
  var fmt = function (n, dp) {
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 });
  };
  var range = function (a, b, dp) {
    var x = fmt(a, dp), y = fmt(b, dp);
    return x === y ? x : x + '–' + y;
  };

  function calc() {
    var result = $('portionResult');
    if (!result || !pet) return;
    var name = esc(pet.name);
    var raw = pet.name;
    var species = pet.species;
    var animal = species === 'Feline' ? 'cat' : 'dog';
    var F = FACTORS[species];

    var shape = radio('portion_shape');
    var fixed = radio('portion_fixed');
    var activity = radio('portion_activity') || 'normal';
    var meals = parseInt(radio('portion_meals') || '2', 10);
    var health = $('portionHealth') && $('portionHealth').checked;
    var weight = num('portionWeight');
    var target = num('portionTarget');
    var kcalVal = num('portionKcal');
    var unitKey = ($('portionUnit') && $('portionUnit').value) || 'kg';
    var unit = UNITS[unitKey] || UNITS.kg;
    var lim = LIMITS[species];
    var badWeight = weight != null && (weight < lim[0] || weight > lim[1]);
    var badTarget = shape === 'over' && target != null && (target < lim[0] || target > lim[1] || (weight && target >= weight));
    var badKcal = kcalVal != null && (kcalVal < unit.sane[0] || kcalVal > unit.sane[1]);
    markInvalid('portionWeight', badWeight); markInvalid('portionTarget', badTarget); markInvalid('portionKcal', badKcal);

    var targetRow = $('portionTargetRow');
    if (targetRow) targetRow.hidden = shape !== 'over';

    // 1. pets the calculator must not give numbers for
    if (isGrowing(pet)) return show(result, vetCard(raw + ' is still growing',
      'Puppies and kittens need much more energy per kilo than adults, and it changes month to month. Ask your vet for a growth feeding plan.'));
    if (health) return show(result, vetCard('Ask your vet for ' + raw + '’s portions',
      (pet.condition ? raw + '\u2019s profile lists a health condition (' + pet.condition + '). ' : '') + 'Pregnant or nursing pets, and pets with a health condition, need a plan from the vet. A general formula could give the wrong amount.'));

    // 2. missing or doubtful input
    var need = [];
    if (!weight) need.push(raw + '’s weight');
    if (!shape) need.push('body shape');
    if (!fixed) need.push('whether ' + raw + ' is spayed or neutered');
    if (shape === 'over' && !target) need.push('the target weight from your vet');
    if (need.length) return show(result, emptyCard('To work out ' + raw + '’s portion, add ' + listJoin(need) + '.'));
    if (weight < lim[0] || weight > lim[1] || (target && (target < lim[0] || target > lim[1]))) {
      return show(result, warnCard('Please double-check the weight',
        'A ' + animal + ' weighing ' + fmt(shape === 'over' && target && (target < lim[0] || target > lim[1]) ? target : weight, 1) + ' kg is outside the usual range (' + lim[0] + '–' + lim[1] + ' kg). Check the number, or ask your vet.'));
    }
    if (shape === 'over' && target >= weight) {
      return show(result, warnCard('Target weight should be lower', 'For an overweight pet, enter the lower target weight your vet suggested. Right now it is the same as or higher than the current weight.'));
    }

    // 3. the formula
    var basisWeight = shape === 'over' ? target : weight;
    var rer = 70 * Math.pow(basisWeight, 0.75);
    var f, factorWhy;
    if (shape === 'over') {
      f = [F.weightLoss, F.weightLoss];
      factorWhy = 'weight-loss level for an overweight ' + animal + ', using the target weight';
    } else if (activity === 'low') {
      f = F.lowActivity;
      factorWhy = 'inactive ' + animal;
    } else if (activity === 'high' && F.highActivity) {
      f = F.highActivity;
      factorWhy = 'very active ' + animal;
    } else {
      f = fixed === 'yes' ? F.neutered : F.intact;
      factorWhy = (fixed === 'yes' ? 'spayed/neutered' : 'not spayed/neutered') + ' adult ' + animal + (activity === 'high' ? ', active (cats use the normal range)' : ', normal activity');
    }
    var lo = Math.round(rer * f[0]), hi = Math.round(rer * f[1]);
    var treats = Math.round(lo * 0.1);

    // 4. convert to food
    var amountHtml, perMealHtml = '', amountStep = '', foodWarn = '';
    if (kcalVal) {
      if (kcalVal < unit.sane[0] || kcalVal > unit.sane[1]) {
        foodWarn = '<p class="kg-portion-note is-warn"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ' + fmt(kcalVal, unitKey === 'g' ? 1 : 0) + ' ' + esc(unit.label) + ' is unusual for pet food. Check the label and the unit you picked.</p>';
      }
      if (unit.perGram) {
        var perG = unit.perGram(kcalVal);
        var gLo = lo / perG, gHi = hi / perG;
        amountHtml = range(gLo, gHi) + ' g';
        perMealHtml = meals > 1 ? 'about ' + range(gLo / meals, gHi / meals) + ' g per meal, ' + meals + ' meals' : 'in 1 meal';
        amountStep = '÷ ' + fmt(perG, 2) + ' kcal per gram' + (unitKey === 'kg' ? ' (' + fmt(kcalVal) + ' kcal/kg)' : '') + ' = <strong>' + range(gLo, gHi) + ' g a day</strong>';
      } else {
        var uLo = lo / kcalVal, uHi = hi / kcalVal;
        amountHtml = range(uLo, uHi, 1) + ' <span class="kg-portion-unit">' + esc(unit.plural) + '</span>';
        perMealHtml = meals > 1 ? 'about ' + range(uLo / meals, uHi / meals, 2) + ' ' + esc(unit.plural) + ' per meal, ' + meals + ' meals' : 'in 1 meal';
        amountStep = '÷ ' + fmt(kcalVal) + ' kcal per ' + esc(unit.per) + ' = <strong>' + range(uLo, uHi, 1) + ' ' + esc(unit.plural) + ' a day</strong>';
      }
    }

    var html = '';
    if (shape === 'thin') {
      html += '<div class="kg-portion-alert" role="alert"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div>' +
        '<p class="font-extrabold">' + name + ' may be underweight</p>' +
        '<p>Weight loss can be a sign of illness. Please see your vet before feeding more. The amounts below are only the normal baseline for ' + name + '’s current weight, not a weight-gain plan.</p></div></div>';
    }
    html += '<div class="kg-portion-card">' +
      '<p class="kg-portion-kicker">' + (shape === 'thin' ? 'Baseline' : 'Daily portion') + ' for ' + name + '</p>' +
      '<div class="kg-portion-stats">' +
        '<div class="kg-portion-stat"><p class="kg-portion-stat-label">Calories a day</p><p class="kg-portion-stat-value">' + range(lo, hi) + '</p><p class="kg-portion-stat-sub">kcal</p></div>' +
        '<div class="kg-portion-stat"><p class="kg-portion-stat-label">This food a day</p>' +
          (amountHtml
            ? '<p class="kg-portion-stat-value">' + amountHtml + '</p><p class="kg-portion-stat-sub">' + perMealHtml + '</p>'
            : '<p class="kg-portion-stat-empty">Add the calories from the food label to see the amount.</p>') +
        '</div></div>' +
      foodWarn +
      '<p class="kg-portion-treats"><i class="fa-solid fa-cookie-bite" aria-hidden="true"></i> Treats: keep them under <strong>' + treats + ' kcal a day</strong> (10%), and feed a little less of the main food on treat days.</p>' +
      (shape === 'over' ? '<p class="kg-portion-note"><i class="fa-solid fa-weight-scale" aria-hidden="true"></i> Weight loss should be slow and steady. Weigh ' + name + ' every 2 weeks and follow your vet’s plan.</p>' : '') +
      (/senior/i.test(pet.lifeStage) ? '<p class="kg-portion-note"><i class="fa-solid fa-heart-pulse" aria-hidden="true"></i> Senior pets’ needs vary a lot. Check this with your vet at the next visit.</p>' : '') +
      '</div>';

    html += '<details class="kg-meal-card kg-portion-how"' + (IS_MOBILE ? '' : ' open') + '><summary>How we worked this out <i class="fa-solid fa-chevron-down kg-meal-chev" aria-hidden="true"></i></summary><ol>' +
      '<li>Resting energy: 70 × ' + fmt(basisWeight, 1) + '<sup>0.75</sup> = <strong>' + fmt(rer) + ' kcal</strong>' + (shape === 'over' ? ' (target weight)' : '') + '</li>' +
      '<li>× ' + (f[0] === f[1] ? fmt(f[0], 1) : fmt(f[0], 1) + '–' + fmt(f[1], 1)) + ' for a ' + esc(factorWhy) + ' = <strong>' + range(lo, hi) + ' kcal a day</strong></li>' +
      (amountStep ? '<li>' + amountStep + '</li>' : '') +
      '</ol><p class="kg-portion-source">Formula and multipliers from the 2021 AAHA Nutrition and Weight Management Guidelines.</p></details>';

    html += '<div class="kg-portion-disclaimer"><p><strong>This is an estimate.</strong> Every pet is different. Weigh ' + name + ' every 2–4 weeks, and if the weight changes, adjust with your vet.</p></div>';
    show(result, html);
  }

  function show(el, html) { el.innerHTML = html; }
  function listJoin(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function vetCard(title, text) {
    return '<div class="kg-portion-vet"><span class="kg-portion-vet-ico"><i class="fa-solid fa-stethoscope" aria-hidden="true"></i></span><div>' +
      '<p class="font-display font-extrabold text-lg">' + esc(title) + '</p><p class="text-sm mt-1">' + esc(text) + '</p></div></div>';
  }
  function emptyCard(text) {
    return '<div class="kg-meal-empty"><i class="fa-solid fa-scale-balanced" aria-hidden="true"></i>' +
      '<p class="font-display font-extrabold text-[#182811]">Your result will show here</p><p class="text-xs text-[#5c6857]">' + esc(text) + '</p></div>';
  }
  function warnCard(title, text) {
    return '<div class="kg-portion-alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i><div><p class="font-extrabold">' + esc(title) + '</p><p>' + esc(text) + '</p></div></div>';
  }

  // ---------------------------------------------------------------- start
  function onMode(mode) { if (mode === 'portion') ensureLoaded(); }
  document.addEventListener('kg:checkfood-mode', function (e) { onMode(e.detail); });
  if (document.documentElement.classList.contains('kg-portion-mode')) onMode('portion');
})();
