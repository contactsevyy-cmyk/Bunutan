(function () {
  "use strict";
  var config = window.BUNUTAN_CONFIG || {};
  var client = window.supabase && config.SUPABASE_URL && config.SUPABASE_ANON_KEY
    ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY)
    : null;
  var status = null;
  var participants = [];
  var draws = [];
  var serverOffset = 0;
  var loginCard = document.getElementById("login-card");
  var dashboard = document.getElementById("dashboard");
  var loginForm = document.getElementById("login-form");
  var recoveryRequestForm = document.getElementById("recovery-request-form");
  var passwordUpdateForm = document.getElementById("password-update-form");
  var forgotPasswordButton = document.getElementById("forgot-password-button");
  var message = document.getElementById("admin-message");
  var loginMessage = document.getElementById("login-message");
  var recoveryPending = window.location.hash.indexOf("type=recovery") !== -1;
  document.getElementById("snow").replaceChildren();
  for (var i = 0; i < 24; i += 1) {
    var flake = document.createElement("span");
    flake.className = "flake";
    flake.style.left = Math.random() * 100 + "%";
    flake.style.animationDuration = 10 + Math.random() * 14 + "s";
    flake.style.animationDelay = -Math.random() * 15 + "s";
    document.getElementById("snow").appendChild(flake);
  }

  function friendlyError() { return "We couldn’t complete that. Check your connection and try again."; }
  function registrationError(error) {
    var detail = error && error.message ? error.message : "";
    if (/invite code/i.test(detail)) return "Save a 4-letter group invite code before opening registration.";
    if (/organizer access required|permission denied/i.test(detail)) return "This account is not authorized. Sign in with the organizer account.";
    if (error && error.code === "PGRST202") return "The party database needs an update. Ask the organizer to apply the latest schema.";
    if (/fetch|network|failed to/i.test(detail)) return "We couldn’t reach the party database. Check your connection and try again.";
    return "We couldn’t open registration. Please try again or ask the organizer for help.";
  }
  function showMessage(text, success, destination) {
    var target = destination || message;
    target.textContent = text || "";
    target.classList.toggle("success", Boolean(success));
  }
  function showAuthForm(form) {
    loginCard.classList.remove("hidden");
    dashboard.classList.add("hidden");
    [loginForm, recoveryRequestForm, passwordUpdateForm].forEach(function (item) {
      item.classList.toggle("hidden", item !== form);
    });
    forgotPasswordButton.classList.toggle("hidden", form !== loginForm);
    loginMessage.textContent = "";
    loginMessage.classList.remove("success");
  }
  function showPinOnce(name, pin) {
    message.replaceChildren();
    message.classList.add("success");
    var reminder = document.createElement("span");
    reminder.textContent = name + "’s new PIN: " + pin + " — write it down now. ";
    message.appendChild(reminder);
    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "button button-small button-green";
    copy.textContent = "Copy PIN";
    copy.addEventListener("click", function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        copy.textContent = "Please write down the PIN";
        return;
      }
      navigator.clipboard.writeText(pin).then(function () {
        copy.textContent = "PIN copied!";
      }).catch(function () {
        copy.textContent = "Copy unavailable — write it down";
      });
    });
    message.appendChild(copy);
  }
  function rpc(name, args) {
    if (!client) return Promise.reject(new Error("config"));
    return client.rpc(name, args || {}).then(function (response) {
      if (response.error) throw response.error;
      return response.data;
    });
  }
  function callTable(table, query) {
    return query.then(function (response) {
      if (response.error) throw response.error;
      return response.data;
    });
  }
  function authSession() {
    return client.auth.getSession().then(function (response) {
      if (response.error) throw response.error;
      return response.data.session;
    });
  }
  function escapeCSV(value) {
    var text = value == null ? "" : String(value);
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function niceDate(value) {
    return value ? new Date(value).toLocaleString() : "—";
  }
  function setBusy(button, busy, label) {
    button.disabled = busy;
    button.replaceChildren();
    if (busy) {
      var snowflake = document.createElement("span");
      snowflake.className = "spin";
      snowflake.setAttribute("aria-hidden", "true");
      snowflake.textContent = "❄";
      button.appendChild(snowflake);
      button.appendChild(document.createTextNode("Please wait…"));
    } else {
      button.textContent = label;
    }
  }
  function renderPeople() {
    var holder = document.getElementById("participant-list");
    holder.replaceChildren();
    if (!participants.length) {
      var empty = document.createElement("p");
      empty.textContent = "No participants yet.";
      holder.appendChild(empty);
      return;
    }
    participants.forEach(function (person) {
      var card = document.createElement("article");
      card.className = "person-card";
      var title = document.createElement("h4");
      title.textContent = person.name;
      card.appendChild(title);
      var created = document.createElement("div");
      created.textContent = "Joined: " + niceDate(person.created_at);
      card.appendChild(created);
      if (person.wish_list) {
        var wish = document.createElement("div");
        wish.textContent = "Wish list: " + person.wish_list;
        card.appendChild(wish);
      }
      var actions = document.createElement("div");
      actions.className = "person-actions";
      var reset = document.createElement("button");
      reset.type = "button";
      reset.className = "button button-small button-green";
      reset.textContent = "Reset PIN";
      reset.addEventListener("click", function () { resetPin(person, reset); });
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button button-small button-danger";
      remove.textContent = "Remove";
      remove.addEventListener("click", function () {
        if (!window.confirm("Remove " + person.name + "? This cannot be undone.")) return;
        setBusy(remove, true, "Remove");
        rpc("admin_remove_participant", { p_participant_id: person.id }).then(function (result) {
          if (!result || !result.ok) throw new Error("failed");
          showMessage(person.name + " was removed.", true);
          return refreshData();
        }).catch(function () { showMessage(friendlyError()); }).finally(function () { setBusy(remove, false, "Remove"); });
      });
      actions.appendChild(reset);
      actions.appendChild(remove);
      card.appendChild(actions);
      holder.appendChild(card);
    });
  }
  function renderHistory() {
    var holder = document.getElementById("history-list");
    holder.replaceChildren();
    participants.forEach(function (person) {
      var card = document.createElement("article");
      card.className = "person-card";
      var title = document.createElement("h4");
      title.textContent = person.name;
      card.appendChild(title);
      var wish = document.createElement("div");
      wish.textContent = "Wish list: " + (person.wish_list || "—");
      card.appendChild(wish);
      var timestamps = document.createElement("div");
      timestamps.textContent = "Registered: " + niceDate(person.created_at) + " · Updated: " + niceDate(person.updated_at);
      card.appendChild(timestamps);
      var draw = draws.find(function (item) { return item.giver_id === person.id; });
      var assignment = document.createElement("div");
      var receiver = draw && participants.find(function (candidate) { return candidate.id === draw.receiver_id; });
      assignment.textContent = "Gives to: " + (receiver ? receiver.name : "Not drawn") + " · Drawn: " + niceDate(draw && draw.drawn_at);
      card.appendChild(assignment);
      holder.appendChild(card);
    });
    if (!participants.length) {
      var empty = document.createElement("p");
      empty.textContent = "No history yet.";
      holder.appendChild(empty);
    }
  }
  function renderStatus() {
    if (!status) return;
    document.getElementById("stat-count").textContent = String(status.participant_count);
    document.getElementById("stat-time").textContent = status.phase === "open" ? remainingLabel() : "—";
    document.getElementById("stat-draw").textContent = status.phase === "done" ? "Complete" : status.phase === "closed_waiting" ? "Waiting for 3 people" : status.phase === "open" ? "Scheduled" : "Not started";
    var summary = "Status: " + status.phase.replace("_", " ") + ". ";
    summary += status.deadline ? "Deadline: " + niceDate(status.deadline) : "No deadline is set.";
    if (status.phase === "closed_waiting") summary += " Fewer than 3 people joined. Extend registration to allow more people to join.";
    document.getElementById("registration-summary").textContent = summary;
  }
  function remainingLabel() {
    if (!status || !status.deadline) return "—";
    var ms = Math.max(0, new Date(status.deadline).getTime() - (Date.now() + serverOffset));
    var hours = Math.floor(ms / 3600000);
    var minutes = Math.floor(ms % 3600000 / 60000);
    return hours + "h " + minutes + "m";
  }
  function refreshData() {
    return rpc("get_status").then(function (data) {
      status = data;
      serverOffset = new Date(data.server_time).getTime() - Date.now();
      return Promise.all([
        callTable("participants", client.from("participants").select("id,name,wish_list,created_at,updated_at").order("created_at", { ascending: true })),
        callTable("draws", client.from("draws").select("giver_id,receiver_id,drawn_at").order("drawn_at", { ascending: true }))
      ]);
    }).then(function (results) {
      participants = results[0] || [];
      draws = results[1] || [];
      renderPeople();
      renderHistory();
      renderStatus();
    }).catch(function (error) {
      console.error("Organizer data failed to load:", error);
      showMessage("Organizer data could not load. Check that this account is the organizer email configured in Supabase, and that the latest database schema has been applied.");
    });
  }
  function showDashboard() {
    loginCard.classList.add("hidden");
    dashboard.classList.remove("hidden");
    refreshData();
  }
  function checkSession() {
    authSession().then(function (session) {
      if (recoveryPending && session) showAuthForm(passwordUpdateForm);
      else if (session) showDashboard();
      else {
        if (recoveryPending) {
          recoveryPending = false;
          showAuthForm(loginForm);
          showMessage("This recovery link is invalid or expired. Request a new one.", false, loginMessage);
        } else showAuthForm(loginForm);
      }
    }).catch(function () {
      showAuthForm(loginForm);
      showMessage(friendlyError(), false, loginMessage);
    });
  }
  function resetPin(person, button) {
    if (!window.confirm("Create a new PIN for " + person.name + "? The new PIN will be shown once.")) return;
    setBusy(button, true, "Reset PIN");
    rpc("admin_reset_pin", { p_participant_id: person.id }).then(function (result) {
      if (!result || !result.ok) throw new Error("failed");
      showPinOnce(person.name, result.pin);
    }).catch(function () { showMessage(friendlyError()); }).finally(function () { setBusy(button, false, "Reset PIN"); });
  }
  forgotPasswordButton.addEventListener("click", function () {
    var email = loginForm.elements.email.value.trim();
    showAuthForm(recoveryRequestForm);
    recoveryRequestForm.elements.email.value = email;
    recoveryRequestForm.elements.email.focus();
  });
  document.getElementById("back-to-login-button").addEventListener("click", function () {
    showAuthForm(loginForm);
  });
  recoveryRequestForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var button = recoveryRequestForm.querySelector("button[type=submit]");
    var email = recoveryRequestForm.elements.email.value.trim();
    setBusy(button, true, "Send reset link");
    if (!client) {
      showMessage("The organizer sign-in is not configured. Please contact the site owner.", false, loginMessage);
      setBusy(button, false, "Send reset link");
      return;
    }
    client.auth.resetPasswordForEmail(email, {
      redirectTo: new URL(window.location.pathname, window.location.origin).toString()
    }).then(function (response) {
      if (response.error) throw response.error;
      showMessage("If an organizer account exists for that email, a password reset link has been sent.", true, loginMessage);
    }).catch(function (error) {
      showMessage(error && error.message ? error.message : friendlyError(), false, loginMessage);
    }).finally(function () { setBusy(button, false, "Send reset link"); });
  });
  passwordUpdateForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var button = passwordUpdateForm.querySelector("button[type=submit]");
    var password = passwordUpdateForm.elements.password.value;
    if (password.length < 8) {
      showMessage("Use a password with at least 8 characters.", false, loginMessage);
      return;
    }
    if (password !== passwordUpdateForm.elements.confirm_password.value) {
      showMessage("The passwords don’t match.", false, loginMessage);
      return;
    }
    setBusy(button, true, "Update password");
    client.auth.updateUser({ password: password }).then(function (response) {
      if (response.error) throw response.error;
      recoveryPending = false;
      passwordUpdateForm.reset();
      window.history.replaceState(null, "", window.location.pathname);
      showDashboard();
      showMessage("Password updated. You’re now signed in.", true);
    }).catch(function (error) {
      showMessage(error && error.message ? error.message : friendlyError(), false, loginMessage);
    }).finally(function () { setBusy(button, false, "Update password"); });
  });
  loginForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector("button[type=submit]");
    setBusy(button, true, "Sign in");
    if (!client) {
      showMessage("Add your Supabase URL and anon key to config.js first.", false, loginMessage);
      setBusy(button, false, "Sign in");
      return;
    }
    client.auth.signInWithPassword({ email: form.elements.email.value.trim(), password: form.elements.password.value }).then(function (response) {
      if (response.error) throw response.error;
      showDashboard();
    }).catch(function () {
      showMessage("Sign-in failed. Check your email and password, and make sure this is the organizer account.", false, loginMessage);
      setBusy(button, false, "Sign in");
    });
  });
  document.getElementById("logout-button").addEventListener("click", function () {
    client.auth.signOut().then(function () { checkSession(); }).catch(function () { showMessage(friendlyError()); });
  });
  document.getElementById("add-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector("button[type=submit]");
    var name = form.elements.name.value.trim();
    if (!name) { showMessage("Please enter a participant name."); return; }
    setBusy(button, true, "Add person");
    rpc("admin_add_participant", { p_name: name, p_wish: form.elements.wish.value.trim() }).then(function (result) {
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : "failed");
      showPinOnce(name, result.pin);
      form.reset();
      return refreshData();
    }).catch(function (error) {
      showMessage(error.message && !["failed", "config"].includes(error.message) ? error.message : friendlyError());
    }).finally(function () { setBusy(button, false, "Add person"); });
  });
  document.getElementById("invite-code-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector("button[type=submit]");
    var code = form.elements.invite_code.value.trim();
    if (!/^[A-Za-z]{4}$/.test(code)) {
      showMessage("Choose exactly 4 letters for the group invite code.");
      return;
    }
    setBusy(button, true, "Save group invite code");
    rpc("admin_set_invite_code", { p_invite_code: code }).then(function (result) {
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : "failed");
      showMessage("Group invite code saved. Share it privately with your guests.", true);
    }).catch(function (error) {
      showMessage(registrationError(error));
    }).finally(function () { setBusy(button, false, "Save group invite code"); });
  });
  document.getElementById("open-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var button = form.querySelector("button[type=submit]");
    var hours = Number(form.elements.hours.value);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 720) { showMessage("Choose a time between a few minutes and 30 days."); return; }
    if (status && status.phase === "done") {
      showMessage("The draw is complete. Reset everything before starting a new registration.");
      return;
    }
    setBusy(button, true, "Open / extend registration");
    rpc("admin_open_registration", { p_hours: hours }).then(function (result) {
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : "failed");
      showMessage("Registration is open until " + niceDate(result.deadline) + ".", true);
      return refreshData();
    }).catch(function (error) { showMessage(registrationError(error)); }).finally(function () { setBusy(button, false, "Open / extend registration"); });
  });
  document.getElementById("reset-button").addEventListener("click", function () {
    if (!window.confirm("Reset everything? All participants, wish lists, and assignments will be permanently deleted.")) return;
    if (!window.confirm("Please confirm one last time: reset the whole Bunutan?")) return;
    var button = document.getElementById("reset-button");
    setBusy(button, true, "Reset everything…");
    rpc("admin_reset_all").then(function (result) {
      if (!result || !result.ok) throw new Error("failed");
      showMessage("Everything has been reset.", true);
      return refreshData();
    }).catch(function () { showMessage(friendlyError()); }).finally(function () { setBusy(button, false, "Reset everything…"); });
  });
  document.getElementById("csv-button").addEventListener("click", function () {
    var rows = [["Name", "Wish list", "Gives to", "Registered at", "Updated at", "Drawn at"]];
    participants.forEach(function (person) {
      var draw = draws.find(function (item) { return item.giver_id === person.id; });
      var receiver = draw && participants.find(function (candidate) { return candidate.id === draw.receiver_id; });
      rows.push([person.name, person.wish_list, receiver && receiver.name, person.created_at, person.updated_at, draw && draw.drawn_at]);
    });
    var csv = rows.map(function (row) { return row.map(escapeCSV).join(","); }).join("\r\n");
    var blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "bunutan-history.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  });
  document.querySelectorAll(".tab").forEach(function (button) {
    button.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (tab) {
        var active = tab === button;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll(".tab-panel").forEach(function (panel) {
        panel.classList.toggle("hidden", panel.id !== "tab-" + button.dataset.tab);
      });
      if (button.dataset.tab === "history") refreshData();
    });
  });
  if (client) {
    client.auth.onAuthStateChange(function (_event, session) {
      if (_event === "PASSWORD_RECOVERY") {
        recoveryPending = true;
        showAuthForm(passwordUpdateForm);
      } else if (recoveryPending && session) showAuthForm(passwordUpdateForm);
      else if (session) showDashboard();
      else {
        showAuthForm(loginForm);
      }
    });
    checkSession();
  } else {
    forgotPasswordButton.disabled = true;
    showMessage("Add your Supabase URL and anon key to config.js first.", false, loginMessage);
  }
  window.setInterval(function () { if (!dashboard.classList.contains("hidden")) refreshData(); }, 30000);
}());
