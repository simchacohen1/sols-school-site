/*
 * Owner Admin: on/off switch for the Chanukah theme (chanukah-theme.js).
 * Adds one card to the Schools page of owner-admin.html. The setting is b3Games/siteSettings/chanukahTheme
 * ("auto" | "on" | "off"). It lives in siteSettings, which the database rules already let admins write and everyone
 * read, so no rules change is needed. Pages pick up a change within about 10 minutes (or on their next visit).
 */
(function () {
  "use strict";
  var PATH = "b3Games/siteSettings/chanukahTheme";

  function build() {
    var anchor = document.getElementById("exportEverythingCard") || document.getElementById("schoolsCard");
    if (!anchor || document.getElementById("chanukahThemeCard") || !window.firebase) return;
    var card = document.createElement("section");
    card.className = "card";
    card.id = "chanukahThemeCard";
    card.setAttribute("data-view", "schools");
    card.innerHTML =
      '<div class="card-head"><h2>&#x1F54E; Chanukah theme</h2></div>' +
      '<p class="hint">A faint blue and gold backdrop (dreidels, menorahs, sufganiyot, oil jugs, gelt) behind every page, and a small menorah on the home page. ' +
      'It never shows in Class Pointer lessons, the whiteboard, quizzes or recording pages.</p>' +
      '<p id="chanukahThemeNow" style="font-weight:700"></p>' +
      '<div class="formrow" role="radiogroup" aria-label="Chanukah theme" style="gap:18px;flex-wrap:wrap">' +
      '<label><input type="radio" name="chanukahTheme" value="auto"> Automatic (25 Kislev to the end of Chanukah)</label>' +
      '<label><input type="radio" name="chanukahTheme" value="on"> Always on</label>' +
      '<label><input type="radio" name="chanukahTheme" value="off"> Always off</label>' +
      '<span id="chanukahThemeMsg" style="font-weight:700"></span></div>';
    anchor.parentNode.insertBefore(card, anchor.nextSibling);

    var msg = document.getElementById("chanukahThemeMsg");
    var now = document.getElementById("chanukahThemeNow");
    var radios = card.querySelectorAll('input[name="chanukahTheme"]');
    var current = "auto";

    function describe() {
      var api = window.B3ChanukahTheme, i = api ? api.info(new Date()) : null;
      var calendar = i && i.active ? "Today is day " + i.day + " of Chanukah." : "It is not Chanukah today.";
      var shown = current === "on" ? "The theme is forced ON." : current === "off" ? "The theme is forced OFF." :
        (i && i.active ? "The theme is ON by the Hebrew date." : "The theme is OFF by the Hebrew date.");
      now.textContent = calendar + " " + shown;
    }
    function paint(v) {
      current = /^(on|off)$/.test(v) ? v : "auto";
      for (var k = 0; k < radios.length; k++) radios[k].checked = radios[k].value === current;
      describe();
    }
    paint("auto");

    var ref = null;
    try { ref = firebase.database().ref(PATH); } catch (x) { ref = null; }
    if (ref && typeof ref.on === "function") ref.on("value", function (s) { paint(s.val()); }, function () { msg.textContent = "Could not read the setting."; });

    card.addEventListener("change", function (e) {
      var r = e.target;
      if (!r || r.name !== "chanukahTheme") return;
      msg.textContent = "Saving…";
      if (!ref || typeof ref.set !== "function") { msg.textContent = "Could not save."; return; }
      ref.set(r.value).then(function () {
        try { localStorage.setItem("b3ChanukahThemeSetting", JSON.stringify({ v: r.value, t: Date.now() })); } catch (x) {}
        msg.textContent = "Saved ✓";
        setTimeout(function () { if (msg.textContent === "Saved ✓") msg.textContent = ""; }, 4000);
      }).catch(function () { msg.textContent = "Could not save. Only the owner can change this."; paint(current); });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
