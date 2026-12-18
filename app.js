(function () {
  "use strict";
  var config = window.BUNUTAN_CONFIG || {};
  var client = window.supabase && config.SUPABASE_URL && config.SUPABASE_ANON_KEY
    ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY)
    : null;
  var status = null;
  var serverOffset = 0;
  var activeScreen = "home";
  var els = {
    banner: document.getElementById("status-banner"),
    countdownWrap: document.getElementById("countdown-wrap"),
    homeActions: document.getElementById("home-actions"),
    homeMessage: document.getElementById("home-message"),
    form: document.getElementById("form-screen"),
    success: document.getElementById("success-screen")
  };
  document.getElementById("party-year").textContent = String(new Date().getFullYear());

  function makeSnow() {
    var holder = document.getElementById("snow");
    for (var i = 0; i < 30; i += 1) {
      var flake = document.createElement("span");
      flake.className = "flake";
      flake.style.left = (Math.random() * 100) + "%";
      flake.style.animationDuration = (9 + Math.random() * 14) + "s";
      flake.style.animationDelay = (-Math.random() * 20) + "s";
      flake.style.opacity = String(.25 + Math.random() * .6);
      holder.appendChild(flake);
    }
  }
  makeSnow();

  function friendlyError(error) {
    var message = error && error.message ? error.message : "";
    if (/fetch|network|failed to|load/i.test(message)) return "We couldn’t connect. Please check your internet and try again.";
    return "Something went wrong. Please try again or ask the organizer for help.";
  }
  function showMessage(node, text, success) {
    node.textContent = text || "";
    node.classList.toggle("success", Boolean(success));
  }
  function call(name, args) {
    if (!client) return Promise.reject(new Error("config"));
    return client.rpc(name, args || {}).then(function (response) {
      if (response.error) throw response.error;
      return response.data;
    });
  }
  function updateStatus() {
    return call("get_status").then(function (data) {
      status = data;
      var serverNow = new Date(data.server_time).getTime();
      serverOffset = serverNow - Date.now();
      renderStatus();
      return data;
    }).catch(function (error) {
      Array.prototype.forEach.call(els.homeActions.querySelectorAll("button"), function (button) { button.disabled = true; });
      els.countdownWrap.classList.add("hidden");
      els.banner.textContent = error && error.code === "PGRST202"
        ? "The party database isn’t set up yet. Please ask the organizer to finish setup."
        : "We can’t load the party details right now. Please try again.";
      els.banner.classList.add("closed");
    });
  }
  function renderStatus() {
    if (!status) return;
    var phase = status.phase;
    els.banner.className = "status-banner";
    if (phase === "open") {
      els.banner.textContent = "Registration is open";
      els.countdownWrap.classList.remove("hidden");
      els.homeActions.classList.remove("hidden");
      els.homeMessage.textContent = "Ask the organizer for the group invite code, then join in and add a few wish-list ideas!";
      Array.prototype.forEach.call(els.homeActions.querySelectorAll("button"), function (button) { button.disabled = false; });
    } else if (phase === "done") {
      els.banner.textContent = "Names have been picked!";
      els.banner.classList.add("done");
      els.countdownWrap.classList.add("hidden");
      els.homeActions.classList.remove("hidden");
      els.homeMessage.textContent = "The draw is ready. Use the group invite code, your name, and PIN to see your person.";
      Array.prototype.forEach.call(els.homeActions.querySelectorAll("button"), function (button) { button.disabled = button.dataset.screen !== "result"; });
    } else if (phase === "closed_waiting") {
      els.banner.textContent = "Registration is closed; waiting for the organizer";
      els.banner.classList.add("closed");
      els.countdownWrap.classList.add("hidden");
      els.homeActions.classList.remove("hidden");
      els.homeMessage.textContent = "The organizer is checking the participant count. Please check back soon.";
      Array.prototype.forEach.call(els.homeActions.querySelectorAll("button"), function (button) { button.disabled = true; });
    } else {
      els.banner.textContent = "Not open yet";
      els.banner.classList.add("closed");
      els.countdownWrap.classList.add("hidden");
      els.homeActions.classList.remove("hidden");
      els.homeMessage.textContent = "The organizer hasn’t opened registration yet. Please check back later.";
      Array.prototype.forEach.call(els.homeActions.querySelectorAll("button"), function (button) { button.disabled = true; });
    }
  }
  function tick() {
    if (!status || status.phase !== "open" || !status.deadline) return;
    var remaining = Math.max(0, new Date(status.deadline).getTime() - (Date.now() + serverOffset));
    var totalSeconds = Math.floor(remaining / 1000);
    document.getElementById("days").textContent = String(Math.floor(totalSeconds / 86400)).padStart(2, "0");
    document.getElementById("hours").textContent = String(Math.floor((totalSeconds % 86400) / 3600)).padStart(2, "0");
    document.getElementById("minutes").textContent = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
    document.getElementById("seconds").textContent = String(totalSeconds % 60).padStart(2, "0");
    if (remaining === 0) updateStatus();
  }
  function backHome() {
    activeScreen = "home";
    els.form.classList.add("hidden");
    els.form.replaceChildren();
    els.success.classList.add("hidden");
    els.success.replaceChildren();
    els.homeActions.classList.remove("hidden");
    els.homeMessage.classList.remove("hidden");
  }
  function makeInput(labelText, name, options) {
    var wrapper = document.createElement("label");
    wrapper.appendChild(document.createTextNode(labelText));
    var input = options && options.multiline ? document.createElement("textarea") : document.createElement("input");
    input.name = name;
    if (options && options.multiline) {
      input.maxLength = 1000;
      input.rows = 4;
    } else if (name === "invite_code") {
      input.type = "password";
      input.maxLength = 72;
      input.autocomplete = "off";
      input.required = true;
      input.placeholder = "Ask the organizer";
    } else if (name === "pin") {
      input.type = "password";
      input.inputMode = "numeric";
      input.maxLength = 4;
      input.pattern = "[0-9]{4}";
      input.autocomplete = "off";
      input.placeholder = "4 digits";
      input.required = true;
    } else {
      input.type = "text";
      input.maxLength = 80;
      input.autocomplete = "name";
      input.required = true;
    }
    if (options && options.required === false) input.required = false;
    wrapper.appendChild(input);
    if (options && options.hint) {
      var hint = document.createElement("span");
      hint.className = "hint";
      hint.textContent = options.hint;
      wrapper.appendChild(hint);
    }
    return { wrapper: wrapper, input: input };
  }
  function showForm(kind) {
    activeScreen = kind;
    els.homeActions.classList.add("hidden");
    els.homeMessage.classList.add("hidden");
    els.success.classList.add("hidden");
    els.form.classList.remove("hidden");
    els.form.replaceChildren();
    var back = document.createElement("button");
    back.type = "button";
    back.className = "button back-button";
    back.textContent = "← Back";
    back.addEventListener("click", backHome);
    els.form.appendChild(back);
    var heading = document.createElement("h2");
    heading.textContent = kind === "join" ? "Join the Bunutan" : kind === "edit" ? "Edit my wish list" : "See my result";
    els.form.appendChild(heading);
    var form = document.createElement("form");
    form.className = "form-stack";
    var invite = makeInput("Group invite code", "invite_code", {
      hint: "Ask the organizer for the code. Keep it private."
    });
    var name = makeInput("Your name", "name");
    var pin = makeInput("Your 4-digit PIN", "pin", { hint: "Make a 4-digit PIN (you’ll need it later)." });
    form.appendChild(invite.wrapper);
    form.appendChild(name.wrapper);
    form.appendChild(pin.wrapper);
    var inviteEye = document.createElement("button");
    inviteEye.className = "button button-green button-small";
    inviteEye.type = "button";
    inviteEye.textContent = "Show invite code";
    inviteEye.setAttribute("aria-label", "Show invite code");
    inviteEye.addEventListener("click", function () {
      invite.input.type = invite.input.type === "password" ? "text" : "password";
      inviteEye.textContent = invite.input.type === "password" ? "Show invite code" : "Hide invite code";
    });
    form.appendChild(inviteEye);
    var eye = document.createElement("button");
    eye.className = "button button-green button-small";
    eye.type = "button";
    eye.textContent = "Show PIN";
    eye.setAttribute("aria-label", "Show PIN");
    eye.addEventListener("click", function () {
      pin.input.type = pin.input.type === "password" ? "text" : "password";
      eye.textContent = pin.input.type === "password" ? "Show PIN" : "Hide PIN";
    });
    form.appendChild(eye);
    var wish = null;
    if (kind !== "result") {
      wish = makeInput("What would you like to receive?", "wish", {
        multiline: true,
        required: kind === "join",
        hint: "Ideas, sizes, favorite colors, snacks, or anything that helps your gift-giver."
      });
      form.appendChild(wish.wrapper);
    }
    var feedback = document.createElement("p");
    feedback.className = "feedback";
    feedback.setAttribute("aria-live", "polite");
    form.appendChild(feedback);
    var submit = document.createElement("button");
    submit.className = "button";
    submit.type = "submit";
    submit.textContent = kind === "join" ? "Join the party" : kind === "edit" ? "Save my wish list" : "Show my result";
    form.appendChild(submit);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!/^\d{4}$/.test(pin.input.value)) {
        showMessage(feedback, "Please enter exactly 4 numbers for your PIN.");
        pin.input.focus();
        return;
      }
      var payload = { p_name: name.input.value.trim(), p_pin: pin.input.value };
      payload.p_invite_code = invite.input.value.trim();
      if (!payload.p_name) {
        showMessage(feedback, "Please enter your name.");
        invite.input.focus();
        return;
      }
      if (payload.p_invite_code.length < 12) {
        showMessage(feedback, "Please enter the invite code from the organizer.");
        invite.input.focus();
        return;
      }
      submit.disabled = true;
      submit.replaceChildren();
      var snowflake = document.createElement("span");
      snowflake.className = "spin";
      snowflake.setAttribute("aria-hidden", "true");
      snowflake.textContent = "❄";
      submit.appendChild(snowflake);
      submit.appendChild(document.createTextNode("Please wait…"));
      if (kind === "join") {
        payload.p_wish = wish.input.value.trim();
        call("register_participant", payload).then(function (result) {
          if (!result || !result.ok) throw new Error(result && result.error ? result.error : "unknown");
          showSuccess(payload.p_name, pin.input.value);
          updateStatus();
        }).catch(function (error) {
          showMessage(feedback, error.message && !["config", "unknown"].includes(error.message) ? error.message : friendlyError(error));
          submit.disabled = false;
          submit.textContent = "Join the party";
        });
      } else if (kind === "edit") {
        payload.p_wish = wish.input.value.trim();
        call("update_wish", payload).then(function (result) {
          if (!result || !result.ok) throw new Error(result && result.error ? result.error : "unknown");
          showSuccess(payload.p_name, null, "Your wish list is saved. You can update it again before registration closes.");
        }).catch(function (error) {
          showMessage(feedback, error.message && !["config", "unknown"].includes(error.message) ? error.message : friendlyError(error));
          submit.disabled = false;
          submit.textContent = "Save my wish list";
        });
      } else {
        call("get_my_result", payload).then(function (result) {
          if (!result || !result.ok) throw new Error(result && result.error ? result.error : "unknown");
          if (result.phase !== "done") {
            showWaitingResult(result, payload);
            submit.disabled = false;
            submit.textContent = "Show my result";
            return;
          }
          showResult(result);
        }).catch(function (error) {
          showMessage(feedback, error.message && !["config", "unknown"].includes(error.message) ? error.message : friendlyError(error));
          submit.disabled = false;
          submit.textContent = "Show my result";
        });
      }
    });
    els.form.appendChild(form);
    name.input.focus();
  }
  function showSuccess(name, pin, message) {
    activeScreen = "success";
    els.form.classList.add("hidden");
    els.form.replaceChildren();
    els.success.classList.remove("hidden");
    els.success.replaceChildren();
    var box = document.createElement("div");
    box.className = "success-box";
    var title = document.createElement("h2");
    title.textContent = pin ? "You’re in, " + name + "! 🎄" : "Saved, " + name + "! 🎄";
    box.appendChild(title);
    var text = document.createElement("p");
    text.textContent = message || "Come back after the countdown ends to see who you’re giving to.";
    box.appendChild(text);
    if (pin) {
      var reminder = document.createElement("p");
      reminder.className = "pin-reminder";
      reminder.textContent = "Remember your PIN: " + pin;
      box.appendChild(reminder);
      var copy = document.createElement("button");
      copy.className = "button button-green";
      copy.type = "button";
      copy.textContent = "Copy PIN";
      copy.addEventListener("click", function () {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          copy.textContent = "Please write down your PIN: " + pin;
          return;
        }
        navigator.clipboard.writeText(pin).then(function () { copy.textContent = "PIN copied!"; }).catch(function () { copy.textContent = "Please write down your PIN: " + pin; });
      });
      box.appendChild(copy);
    }
    var back = document.createElement("button");
    back.className = "button back-button";
    back.type = "button";
    back.textContent = "← Back to party";
    back.addEventListener("click", backHome);
    box.appendChild(back);
    els.success.appendChild(box);
  }
  function showResult(result) {
    activeScreen = "reveal";
    els.form.replaceChildren();
    els.form.classList.remove("hidden");
    var reveal = document.createElement("div");
    reveal.className = "reveal-box";
    var gift = document.createElement("div");
    gift.className = "gift";
    gift.setAttribute("aria-hidden", "true");
    gift.textContent = "🎁";
    reveal.appendChild(gift);
    var celebration = document.createElement("div");
    celebration.className = "confetti";
    celebration.setAttribute("aria-hidden", "true");
    var colors = ["#B3202A", "#14532D", "#F5C542", "#e79a28", "#3b83a6"];
    for (var i = 0; i < 18; i += 1) {
      var piece = document.createElement("i");
      piece.style.setProperty("--left", (4 + Math.random() * 92) + "%");
      piece.style.setProperty("--drift", ((Math.random() - .5) * 90) + "px");
      piece.style.setProperty("--delay", (Math.random() * .25) + "s");
      piece.style.setProperty("--color", colors[i % colors.length]);
      celebration.appendChild(piece);
    }
    var sparkleOne = document.createElement("span");
    sparkleOne.className = "sparkle sparkle-one";
    sparkleOne.textContent = "✦";
    var sparkleTwo = document.createElement("span");
    sparkleTwo.className = "sparkle sparkle-two";
    sparkleTwo.textContent = "✦";
    celebration.appendChild(sparkleOne);
    celebration.appendChild(sparkleTwo);
    reveal.appendChild(celebration);
    var hint = document.createElement("p");
    hint.textContent = "Your Christmas surprise…";
    reveal.appendChild(hint);
    var details = document.createElement("div");
    details.className = "hidden";
    var title = document.createElement("h2");
    title.textContent = "🎁 You will give a gift to:";
    details.appendChild(title);
    var receiver = document.createElement("p");
    receiver.className = "receiver-name";
    receiver.textContent = result.receiver_name;
    details.appendChild(receiver);
    var wishTitle = document.createElement("h3");
    wishTitle.textContent = "Their wish list 💌";
    details.appendChild(wishTitle);
    var letter = document.createElement("div");
    letter.className = "letter";
    letter.textContent = result.receiver_wish || "No wish-list ideas were added.";
    details.appendChild(letter);
    var hide = document.createElement("button");
    hide.className = "button button-green";
    hide.type = "button";
    hide.textContent = "Hide result";
    hide.addEventListener("click", backHome);
    details.appendChild(hide);
    reveal.appendChild(details);
    els.form.appendChild(reveal);
    window.setTimeout(function () {
      gift.classList.add("open");
      details.classList.remove("hidden");
      hint.textContent = "Merry Christmas!";
    }, 1100);
  }
  function showWaitingResult(result, credentials) {
    activeScreen = "waiting";
    els.form.replaceChildren();
    var back = document.createElement("button");
    back.type = "button";
    back.className = "button back-button";
    back.textContent = "← Back";
    back.addEventListener("click", backHome);
    els.form.appendChild(back);
    var title = document.createElement("h2");
    title.textContent = result.message || "Draw happens in:";
    els.form.appendChild(title);
    var timer = document.createElement("p");
    timer.className = "receiver-name";
    els.form.appendChild(timer);
    if (result.my_wish) {
      var wishHeading = document.createElement("h3");
      wishHeading.textContent = "Your wish list";
      els.form.appendChild(wishHeading);
      var wish = document.createElement("div");
      wish.className = "letter";
      wish.textContent = result.my_wish;
      els.form.appendChild(wish);
    }
    if (!result.deadline) {
      timer.textContent = "Please check back soon.";
      return;
    }
    var deadline = new Date(result.deadline).getTime();
    var offset = new Date(result.server_time).getTime() - Date.now();
    var checkedAfterDeadline = false;
    var waitInterval = null;
    function renderWait() {
      var seconds = Math.max(0, Math.floor((deadline - (Date.now() + offset)) / 1000));
      var hours = Math.floor(seconds / 3600);
      var minutes = Math.floor((seconds % 3600) / 60);
      var remainder = seconds % 60;
      timer.textContent = String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0") + ":" + String(remainder).padStart(2, "0");
      if (seconds === 0 && !checkedAfterDeadline) {
        checkedAfterDeadline = true;
        updateStatus().then(function (latest) {
          if (latest && latest.phase === "done") {
            return call("get_my_result", {
              p_name: credentials.p_name,
              p_pin: credentials.p_pin,
              p_invite_code: credentials.p_invite_code
            }).then(function (ownResult) {
              if (ownResult && ownResult.ok && ownResult.phase === "done") showResult(ownResult);
            }).catch(function () {
              title.textContent = "The draw is ready. Please check your result again.";
            });
          }
          title.textContent = "The organizer is checking the participant count.";
          timer.textContent = "Please check back soon.";
          window.clearInterval(waitInterval);
        });
      }
    }
    renderWait();
    waitInterval = window.setInterval(function () {
      if (activeScreen !== "waiting") {
        window.clearInterval(waitInterval);
        return;
      }
      renderWait();
    }, 1000);
  }
  document.getElementById("home-actions").addEventListener("click", function (event) {
    var button = event.target.closest("button[data-screen]");
    if (!button || button.disabled) return;
    showForm(button.dataset.screen);
  });
  updateStatus();
  window.setInterval(tick, 1000);
  window.setInterval(updateStatus, 30000);
}());
