/*
 * Badders app: pages, forms and buttons. Uses plain JavaScript, no framework.
 * Each page is drawn from the saved data; buttons carry a data-action that is
 * handled in one place (see the ACTIONS table near the bottom).
 */
(function () {
  'use strict';

  var Logic = window.BaddersLogic;
  var Store = window.BaddersStore;
  var Import = window.BaddersImport;
  var PT = Logic.PLAY_TYPES;

  var data = Store.load();
  var ui = {
    proposal: null,     // the game suggested by "Choose next game", not yet on a court
    scoreDrafts: {},    // scores typed in but not saved yet, by game id
    editPlayerId: null, // player being edited on the Players page
    importPreview: null, // players read from a CSV/Excel file, waiting for the Import button
    message: null       // { text, kind } shown at the top of the page
  };

  var STATUS = {
    scheduled: 'Scheduled',
    in_progress: 'In progress',
    paused: 'Paused',
    completed: 'Completed',
    abandoned: 'Abandoned'
  };

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  function $(sel) { return document.querySelector(sel); }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function toLocalInput(date) {
    var d = new Date(date);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fmtDateTime(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    });
  }

  function fmtTime(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function fmtStrength(n) { return Number(n).toFixed(2).replace(/\.?0+$/, ''); }

  function fmtDelta(n) {
    if (!n) return '<span class="muted">±0</span>';
    var cls = n > 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + fmtStrength(n) + '</span>';
  }

  function nowMs() { return Date.now(); }
  function nowIso() { return new Date().toISOString(); }

  function commit() {
    Store.save(data);
    render();
  }

  function flash(text, kind) {
    ui.message = { text: text, kind: kind || 'info' };
  }

  // ---------------------------------------------------------------------------
  // Lookups
  // ---------------------------------------------------------------------------

  function currentClub() {
    var c = data.clubs.find(function (x) { return x.id === data.currentClubId; });
    if (!c && data.clubs.length) {
      c = data.clubs[0];
      data.currentClubId = c.id;
    }
    return c || null;
  }

  function clubPlayers(clubId) {
    return data.players
      .filter(function (p) { return p.clubId === clubId; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function playerById(id) { return data.players.find(function (p) { return p.id === id; }); }
  function sessionById(id) { return data.sessions.find(function (s) { return s.id === id; }); }
  function clubById(id) { return data.clubs.find(function (c) { return c.id === id; }); }

  function activeSession() {
    return data.sessions.find(function (s) { return s.status === 'in_progress' || s.status === 'paused'; }) || null;
  }

  function playingGames(session) {
    return session.games.filter(function (g) { return g.status === 'playing'; });
  }

  function finishedGames(session) {
    return session.games.filter(function (g) { return g.status === 'done'; });
  }

  // ---------------------------------------------------------------------------
  // Session time maths (pauses do not count as playing time)
  // ---------------------------------------------------------------------------

  function pausedMsBetween(session, from, to) {
    var total = 0;
    session.pauses.forEach(function (p) {
      var ps = Date.parse(p.start);
      var pe = p.end ? Date.parse(p.end) : nowMs();
      var overlap = Math.min(pe, to) - Math.max(ps, from);
      if (overlap > 0) total += overlap;
    });
    return total;
  }

  function activeMinutes(session, from, to) {
    if (to <= from) return 0;
    return Math.max(0, (to - from) - pausedMsBetween(session, from, to)) / 60000;
  }

  function attendee(session, playerId) {
    return session.attendees.find(function (a) { return a.playerId === playerId; });
  }

  function isPresent(att) {
    var last = att.intervals[att.intervals.length - 1];
    return !!last && !last.to;
  }

  function presentPlayerIds(session) {
    return session.attendees.filter(isPresent).map(function (a) { return a.playerId; });
  }

  function busyPlayerIds(session) {
    var busy = {};
    playingGames(session).forEach(function (g) {
      g.teamA.concat(g.teamB).forEach(function (id) { busy[id] = g; });
    });
    return busy;
  }

  function sessionStats(session, playerId) {
    var games = 0, won = 0, lost = 0, change = 0;
    session.games.forEach(function (g) {
      if (g.status === 'cancelled') return;
      var inA = g.teamA.indexOf(playerId) >= 0;
      var inB = g.teamB.indexOf(playerId) >= 0;
      if (!inA && !inB) return;
      if (g.status === 'playing') return;
      games++;
      if ((inA && g.winner === 'A') || (inB && g.winner === 'B')) won++; else lost++;
      change += (g.changes && g.changes[playerId]) || 0;
    });
    return { games: games, won: won, lost: lost, change: Logic.round2(change) };
  }

  /** Everything the game picker needs to know about one waiting player. */
  function waitingInfo(session, playerId) {
    var p = playerById(playerId);
    var att = attendee(session, playerId);
    var now = nowMs();
    var startedAt = Date.parse(session.startedAt);
    var available = 0;
    att.intervals.forEach(function (iv) {
      var from = Math.max(Date.parse(iv.from), startedAt);
      var to = iv.to ? Date.parse(iv.to) : now;
      available += activeMinutes(session, from, to);
    });

    var played = 0, lastGame = null;
    session.games.forEach(function (g) {
      if (g.status === 'cancelled') return;
      if (g.teamA.indexOf(playerId) < 0 && g.teamB.indexOf(playerId) < 0) return;
      played++;
      if (g.status === 'done' && (!lastGame || g.endedAt > lastGame.endedAt)) lastGame = g;
    });

    var lastInterval = att.intervals[att.intervals.length - 1];
    // Waiting time counts from their last game, or from when they arrived or came back from a break.
    var idleFrom = Math.max(lastGame ? Date.parse(lastGame.endedAt) : 0, Date.parse(lastInterval.from));
    var lastPartnerIds = [];
    if (lastGame && lastGame.teamA.length === 2) {
      var team = lastGame.teamA.indexOf(playerId) >= 0 ? lastGame.teamA : lastGame.teamB;
      lastPartnerIds = team.filter(function (id) { return id !== playerId; });
    }

    return {
      id: p.id,
      name: p.name,
      strength: p.strength,
      gender: p.gender,
      playType: p.playType,
      gamePreference: p.gamePreference || Logic.DEFAULT_GAME_PREFERENCE,
      preferredPartnerId: p.preferredPartnerId || null,
      gamesPlayed: played,
      availableMinutes: available,
      idleMinutes: activeMinutes(session, idleFrom, now),
      lastPartnerIds: lastPartnerIds
    };
  }

  function waitingPlayers(session) {
    var busy = busyPlayerIds(session);
    return presentPlayerIds(session)
      .filter(function (id) { return !busy[id] && playerById(id); })
      .map(function (id) { return waitingInfo(session, id); });
  }

  // ---------------------------------------------------------------------------
  // Automatic status updates
  // ---------------------------------------------------------------------------

  /** A scheduled session whose end time has passed without being started is marked Abandoned. */
  function autoUpdateStatuses() {
    var changed = false;
    var now = nowMs();
    data.sessions.forEach(function (s) {
      if (s.status === 'scheduled' && s.end && Date.parse(s.end) < now) {
        s.status = 'abandoned';
        s.autoNote = 'Not started before its end time';
        changed = true;
      }
    });
    if (changed) Store.save(data);
    return changed;
  }

  // ---------------------------------------------------------------------------
  // Page: Club
  // ---------------------------------------------------------------------------

  function renderClub() {
    var club = currentClub();
    var html = '<h1>Club</h1>';

    if (data.clubs.length > 1) {
      html += '<div class="card"><h2>Your clubs</h2><ul class="plain">' +
        data.clubs.map(function (c) {
          return '<li>' + esc(c.name) + ' <span class="muted">(' + c.courts.length + ' courts)</span> ' +
            (c.id === data.currentClubId ? '<span class="badge">selected</span>' :
              '<button class="link" data-action="select-club" data-id="' + c.id + '">Select</button>') + '</li>';
        }).join('') + '</ul></div>';
    }

    if (club) {
      html += '<form class="card" id="club-form" data-form="save-club">' +
        '<h2>Club details</h2>' +
        '<label>Club name<input name="name" required value="' + esc(club.name) + '"></label>' +
        '<label>Number of courts available to play' +
        '<input name="courts" type="number" min="1" max="30" required value="' + club.courts.length + '"></label>' +
        '<fieldset><legend>Court names</legend>' +
        club.courts.map(function (c, i) {
          return '<label class="inline">' + (i + 1) + '. <input name="court_' + c.id + '" value="' + esc(c.name) + '"></label>';
        }).join('') +
        '<p class="muted small">Change the number above and save to add or remove courts. ' +
        'New courts are added at the end, and courts are removed from the end.</p></fieldset>' +
        '<div class="row"><button type="submit" class="primary">Save</button></div>' +
        '</form>';
    }

    var addClubForm = '<form class="card" data-form="add-club">' +
      '<h2>' + (club ? 'Add another club' : 'Add your club') + '</h2>' +
      '<label>Club name<input name="name" required placeholder="e.g. Riverside Badminton"></label>' +
      '<label>Number of courts available to play<input name="courts" type="number" min="1" max="30" value="4" required></label>' +
      '<div class="row"><button type="submit" class="primary">Save</button></div>' +
      '</form>';

    html += addClubForm;
    html += '<p class="muted small">To add players in bulk from Excel or CSV, or to restore a backup, go to ' +
      '<a href="#backup">Backup &amp; settings</a>.</p>';
    return html;
  }

  // ---------------------------------------------------------------------------
  // Bulk player import (CSV / Excel)
  // ---------------------------------------------------------------------------

  function renderPlayerImport(club) {
    var html = '<div class="card"><h2>Add players in bulk from Excel or CSV</h2>';
    if (!club) return html + '<p class="muted">Add your club first on the <a href="#club">Club</a> page, then you can import its players.</p></div>';

    html += '<p>Use one row per player, with these column headings in the first row: ' +
      Import.COLUMNS.map(function (c) { return '<b>' + c + '</b>'; }).join(', ') + '.</p>' +
      '<ul class="small muted">' +
      '<li><b>Name</b> and <b>Gender</b> (M or F) are required.</li>' +
      '<li><b>Strength</b> is optional and defaults to 50.</li>' +
      '<li><b>Preferred Partner</b> is optional: use the partner\'s name exactly as it appears in the Name column or in your player list.</li>' +
      '<li><b>Game Preference</b> is optional and defaults to Balanced. It can be ' + Logic.GAME_PREFERENCE_LIST.join(', ') + '.</li>' +
      '<li><b>Play Type</b> is optional and defaults to All. It can be ' + Logic.PLAY_TYPE_LIST.join(', ') + '.</li>' +
      '<li>A name that already exists at this club updates that player instead of adding a copy.</li>' +
      '<li>Excel files must be .xlsx (the first sheet is used). Older .xls files need to be saved as .xlsx or CSV first.</li>' +
      '</ul>' +
      '<div class="row"><button data-action="download-template">Download template (CSV)</button>' +
      exportButtons(club) +
      '<input type="file" id="players-file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>';

    var pv = ui.importPreview;
    if (pv) {
      var r = pv.result;
      html += '<div class="proposal"><h3>' + esc(pv.fileName) + '</h3>';
      if (r.missingColumns.length) {
        html += '<p class="flash error">The first row needs a ' + r.missingColumns.join(' and a ') + ' column heading.</p>';
      } else {
        var existing = {};
        clubPlayers(club.id).forEach(function (p) { existing[p.name.toLowerCase()] = p; });
        var adds = r.players.filter(function (p) { return !existing[p.name.toLowerCase()]; }).length;
        var updates = r.players.length - adds;
        html += '<p>' + adds + ' new player' + (adds === 1 ? '' : 's') + ', ' + updates + ' update' + (updates === 1 ? '' : 's') +
          (r.errors.length ? ', <span class="down">' + r.errors.length + ' row' + (r.errors.length === 1 ? '' : 's') + ' skipped</span>' : '') + '.</p>';
        if (r.errors.length) {
          html += '<ul class="small">' + r.errors.map(function (e) {
            return '<li class="down">' + (e.row ? 'Row ' + e.row + ': ' : '') + esc(e.message) + '</li>';
          }).join('') + '</ul>';
        }
        if (r.players.length) {
          html += '<table class="compact"><thead><tr><th>Row</th><th>Name</th><th>Strength</th><th>Gender</th><th>Play type</th><th>Game preference</th><th>Preferred partner</th><th></th></tr></thead><tbody>' +
            r.players.map(function (p) {
              return '<tr><td>' + p.row + '</td><td>' + esc(p.name) + '</td><td>' + fmtStrength(p.strength) + '</td><td>' + p.gender +
                '</td><td>' + esc(p.playType) + '</td><td>' + esc(p.gamePreference) + '</td><td>' + esc(p.partnerName) + '</td><td>' +
                (existing[p.name.toLowerCase()] ? '<span class="badge">updates existing</span>' : '<span class="badge">new</span>') + '</td></tr>';
            }).join('') + '</tbody></table>';
        }
      }
      html += '<div class="row" style="margin-top:10px">' +
        (r.players.length && !r.missingColumns.length ? '<button class="primary" data-action="confirm-player-import">Import ' + r.players.length + ' player' + (r.players.length === 1 ? '' : 's') + '</button>' : '') +
        '<button data-action="cancel-player-import">Cancel</button></div></div>';
    }
    return html + '</div>';
  }

  function exportButtons(club) {
    if (!clubPlayers(club.id).length) return '';
    return '<button data-action="export-players" data-id="xlsx">Export players (Excel)</button>' +
      '<button data-action="export-players" data-id="csv">Export players (CSV)</button>';
  }

  function exportPlayers(format) {
    var club = currentClub();
    var rows = Import.playersToRows(clubPlayers(club.id), function (id) {
      var p = playerById(id);
      return p ? p.name : '';
    });
    var d = new Date();
    var base = 'badders-players-' + club.name.replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() +
      '-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    if (format === 'csv') {
      downloadText(Import.rowsToCsv(rows), base + '.csv', 'text/csv');
    } else {
      downloadText(Import.rowsToXlsx(rows, club.name), base + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    flash('Exported ' + (rows.length - 1) + ' players. You can edit the file and import it again on the Backup & settings page.', 'ok');
  }

  function readPlayersFile(file) {
    Import.readFileRows(file).then(function (rows) {
      ui.importPreview = { fileName: file.name, result: Import.rowsToPlayers(rows) };
      ui.message = null;
      render();
    }).catch(function (e) {
      ui.importPreview = null;
      flash(e.message || 'Could not read that file.', 'error');
      render();
    });
  }

  function confirmPlayerImport() {
    var club = currentClub();
    var pv = ui.importPreview;
    if (!club || !pv) return;
    var byName = {};
    clubPlayers(club.id).forEach(function (p) { byName[p.name.toLowerCase()] = p; });
    var added = 0, updated = 0;
    pv.result.players.forEach(function (row) {
      var values = { name: row.name, strength: row.strength, gender: row.gender, playType: row.playType, gamePreference: row.gamePreference };
      var p = byName[row.name.toLowerCase()];
      if (p) { delete values.name; Object.assign(p, values); updated++; } // keep the existing spelling of the name
      else {
        p = Object.assign({ id: Store.uid('player'), clubId: club.id, preferredPartnerId: null }, values);
        data.players.push(p);
        byName[row.name.toLowerCase()] = p;
        added++;
      }
    });
    // Link preferred partners by name once everyone exists.
    var unknown = [];
    pv.result.players.forEach(function (row) {
      var p = byName[row.name.toLowerCase()];
      if (!row.partnerName) { p.preferredPartnerId = null; return; }
      var partner = byName[row.partnerName.toLowerCase()];
      if (partner && partner.id !== p.id) p.preferredPartnerId = partner.id;
      else { p.preferredPartnerId = null; unknown.push(row.name + ' → ' + row.partnerName); }
    });
    ui.importPreview = null;
    flash('Imported players: ' + added + ' added, ' + updated + ' updated.' +
      (unknown.length ? ' Preferred partner not found, so left empty for: ' + unknown.join('; ') + '.' : ''), unknown.length ? 'info' : 'ok');
  }

  function downloadText(text, fileName, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function makeCourts(count, startAt) {
    var courts = [];
    for (var i = 0; i < count; i++) courts.push({ id: Store.uid('court'), name: 'Court ' + (startAt + i + 1) });
    return courts;
  }

  function submitAddClub(form) {
    var name = form.name.value.trim();
    var count = parseInt(form.courts.value, 10);
    if (!name || !(count > 0)) return flash('Please enter a name and at least one court.', 'error');
    var club = { id: Store.uid('club'), name: name, courts: makeCourts(count, 0) };
    // Stay on the Club page after adding the first club (the default page
    // changes to Current session once a club exists).
    if (!location.hash) history.replaceState(null, '', '#club');
    data.clubs.push(club);
    data.currentClubId = club.id;
    flash('Club "' + name + '" saved. Next, add your players.', 'ok');
  }

  function submitSaveClub(form) {
    var club = currentClub();
    var name = form.name.value.trim();
    var count = parseInt(form.courts.value, 10);
    if (!name || !(count > 0)) return flash('Please enter a name and at least one court.', 'error');

    club.courts.forEach(function (c) {
      var input = form.elements['court_' + c.id];
      if (input && input.value.trim()) c.name = input.value.trim();
    });

    if (count > club.courts.length) {
      club.courts = club.courts.concat(makeCourts(count - club.courts.length, club.courts.length));
    } else if (count < club.courts.length) {
      var removing = club.courts.slice(count).map(function (c) { return c.id; });
      var s = activeSession();
      var inUse = s && s.clubId === club.id && playingGames(s).some(function (g) { return removing.indexOf(g.courtId) >= 0; });
      if (inUse) return flash('A court you are removing has a game in play. Finish that game first.', 'error');
      club.courts = club.courts.slice(0, count);
    }
    club.name = name;
    flash('Club saved.', 'ok');
  }

  // ---------------------------------------------------------------------------
  // Page: Players
  // ---------------------------------------------------------------------------

  function renderPlayers() {
    var club = currentClub();
    if (!club) return needClub();
    var players = clubPlayers(club.id);
    var editing = ui.editPlayerId ? playerById(ui.editPlayerId) : null;
    var p = editing || { name: '', strength: 50, gender: '', preferredPartnerId: '', playType: Logic.DEFAULT_PLAY_TYPE, gamePreference: Logic.DEFAULT_GAME_PREFERENCE };

    var partnerOptions = '<option value="">No preference</option>' + players
      .filter(function (x) { return !editing || x.id !== editing.id; })
      .map(function (x) {
        return '<option value="' + x.id + '"' + (x.id === p.preferredPartnerId ? ' selected' : '') + '>' + esc(x.name) + '</option>';
      }).join('');

    var html = '<h1>Players <span class="muted small">at ' + esc(club.name) + '</span></h1>';
    html += '<form class="card" data-form="save-player">' +
      '<h2>' + (editing ? 'Edit ' + esc(editing.name) : 'Add a player') + '</h2>' +
      '<div class="grid2">' +
      '<label>Name<input name="name" required value="' + esc(p.name) + '"></label>' +
      '<label>Strength in points<input name="strength" type="number" step="0.01" min="1" required value="' + esc(p.strength) + '"></label>' +
      '<label>Gender<select name="gender" required>' +
      '<option value="">Choose…</option>' +
      '<option value="M"' + (p.gender === 'M' ? ' selected' : '') + '>Male</option>' +
      '<option value="F"' + (p.gender === 'F' ? ' selected' : '') + '>Female</option>' +
      '</select></label>' +
      '<label>Preferred partner<select name="partner">' + partnerOptions + '</select></label>' +
      '<label>Play type<select name="playType">' +
      Logic.PLAY_TYPE_LIST.map(function (t) {
        return '<option' + (t === p.playType ? ' selected' : '') + '>' + t + '</option>';
      }).join('') + '</select></label>' +
      '<label>Game preference<select name="gamePreference">' +
      Logic.GAME_PREFERENCE_LIST.map(function (t) {
        return '<option' + (t === (p.gamePreference || Logic.DEFAULT_GAME_PREFERENCE) ? ' selected' : '') + '>' + t + '</option>';
      }).join('') + '</select></label>' +
      '</div>' +
      '<p class="muted small">' +
      '<b>All</b>: happy to play any game, singles or doubles, with anyone. ' +
      '<b>Singles</b>: singles against the same gender. <b>Mixed Singles</b>: singles against anyone. ' +
      '<b>Level Doubles</b>: doubles where all four players are the same gender. ' +
      '<b>Mixed Doubles</b>: each pair is one man and one woman. <b>Cross Doubles</b>: any pairing, e.g. M+M vs F+F.</p>' +
      '<p class="muted small">Game preference: <b>Balanced</b> players are kept in games with players of a similar level. ' +
      '<b>Social</b> players are happy to play with clearly weaker players. <b>Competitive</b> players are happy to play with clearly stronger players. ' +
      'Either way the two sides are still matched as evenly as possible.</p>' +
      '<div class="row"><button type="submit" class="primary">Save</button>' +
      (editing ? '<button type="button" data-action="cancel-edit-player">Cancel</button>' : '') + '</div>' +
      '</form>';

    if (!players.length) {
      html += '<p class="muted">No players yet.</p>';
      return html;
    }

    html += '<div class="card"><div class="row spread"><h2>Registered players (' + players.length + ')</h2>' +
      '<div class="row">' + exportButtons(club) + '<a class="button" href="#backup">Import from file</a></div></div>' +
      '<table><thead><tr><th>Name</th><th>Strength</th><th>Gender</th><th>Play type</th><th>Game preference</th><th>Preferred partner</th><th></th></tr></thead><tbody>' +
      players.map(function (x) {
        var partner = x.preferredPartnerId ? playerById(x.preferredPartnerId) : null;
        return '<tr><td>' + esc(x.name) + '</td><td>' + fmtStrength(x.strength) + '</td><td>' + (x.gender === 'F' ? 'Female' : 'Male') +
          '</td><td>' + esc(x.playType) + '</td><td>' + esc(x.gamePreference || Logic.DEFAULT_GAME_PREFERENCE) + '</td><td>' + (partner ? esc(partner.name) : '<span class="muted">none</span>') +
          '</td><td class="actions"><button class="link" data-action="edit-player" data-id="' + x.id + '">Edit</button>' +
          '<button class="link danger" data-action="delete-player" data-id="' + x.id + '">Delete</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    return html;
  }

  function submitSavePlayer(form) {
    var club = currentClub();
    var name = form.name.value.trim();
    var strength = parseFloat(form.strength.value);
    var gender = form.gender.value;
    if (!name) return flash('Please enter a name.', 'error');
    if (!(strength > 0)) return flash('Strength must be a number above 0.', 'error');
    if (gender !== 'M' && gender !== 'F') return flash('Please choose a gender.', 'error');

    var values = {
      name: name,
      strength: Logic.round2(strength),
      gender: gender,
      preferredPartnerId: form.partner.value || null,
      playType: form.playType.value || Logic.DEFAULT_PLAY_TYPE,
      gamePreference: form.gamePreference.value || Logic.DEFAULT_GAME_PREFERENCE
    };
    var existing = ui.editPlayerId ? playerById(ui.editPlayerId) : null;
    if (existing) {
      Object.assign(existing, values);
      flash(name + ' saved.', 'ok');
    } else {
      data.players.push(Object.assign({ id: Store.uid('player'), clubId: club.id }, values));
      flash(name + ' added.', 'ok');
    }
    ui.editPlayerId = null;
  }

  function deletePlayer(id) {
    var p = playerById(id);
    var s = activeSession();
    if (s && attendee(s, id)) return flash(p.name + ' is in the current session, so they cannot be deleted now.', 'error');
    if (!confirm('Delete ' + p.name + '? Their results in past sessions will show as "(deleted player)".')) return;
    data.players = data.players.filter(function (x) { return x.id !== id; });
    data.players.forEach(function (x) { if (x.preferredPartnerId === id) x.preferredPartnerId = null; });
    flash(p.name + ' deleted.', 'ok');
  }

  // ---------------------------------------------------------------------------
  // Page: Sessions
  // ---------------------------------------------------------------------------

  function renderSessions() {
    var club = currentClub();
    if (!club) return needClub();
    var sessions = data.sessions
      .filter(function (s) { return s.clubId === club.id; })
      .sort(function (a, b) { return b.start.localeCompare(a.start); });

    var start = new Date();
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() + 1);
    var end = new Date(start.getTime() + 2 * 3600 * 1000);

    var html = '<h1>Sessions <span class="muted small">at ' + esc(club.name) + '</span></h1>' +
      '<form class="card" data-form="add-session"><h2>Add a session</h2><div class="grid2">' +
      '<label>Start date &amp; time<input name="start" type="datetime-local" required value="' + toLocalInput(start) + '"></label>' +
      '<label>End date &amp; time<input name="end" type="datetime-local" required value="' + toLocalInput(end) + '"></label>' +
      '</div><div class="row"><button type="submit" class="primary">Save</button></div></form>';

    if (!sessions.length) return html + '<p class="muted">No sessions yet.</p>';

    var active = activeSession();
    html += '<div class="card"><h2>All sessions</h2><table><thead><tr><th>Start</th><th>End</th><th>Status</th><th>Games</th><th></th></tr></thead><tbody>' +
      sessions.map(function (s) {
        var actions = [];
        if (s.status === 'scheduled') {
          if (!active) actions.push(btn('start-session', s.id, 'Start'));
          actions.push(btn('abandon-session', s.id, 'Abandon', 'danger'));
          actions.push(btn('delete-session', s.id, 'Delete', 'danger'));
        } else if (s.status === 'in_progress' || s.status === 'paused') {
          actions.push('<a href="#current">Open</a>');
          actions.push(s.status === 'paused' ? btn('resume-session', s.id, 'Resume') : btn('pause-session', s.id, 'Pause'));
          actions.push(btn('complete-session', s.id, 'Complete'));
          actions.push(btn('abandon-session', s.id, 'Abandon', 'danger'));
        }
        actions.push('<a href="#sessions/' + s.id + '">Details</a>');
        return '<tr><td>' + fmtDateTime(s.start) + '</td><td>' + fmtDateTime(s.end) + '</td>' +
          '<td>' + statusBadge(s) + '</td><td>' + finishedGames(s).length + '</td>' +
          '<td class="actions">' + actions.join(' ') + '</td></tr>';
      }).join('') + '</tbody></table>' +
      (active && active.clubId !== club.id ? '<p class="muted small">Another club has a session in progress. Only one session can be in progress at a time.</p>' : '') +
      '</div>';
    return html;
  }

  function btn(action, id, label, cls) {
    return '<button class="link ' + (cls || '') + '" data-action="' + action + '" data-id="' + id + '">' + label + '</button>';
  }

  function statusBadge(s) {
    return '<span class="status status-' + s.status + '"' + (s.autoNote ? ' title="' + esc(s.autoNote) + '"' : '') + '>' +
      STATUS[s.status] + '</span>';
  }

  function submitAddSession(form) {
    var club = currentClub();
    var start = new Date(form.start.value);
    var end = new Date(form.end.value);
    if (isNaN(start) || isNaN(end)) return flash('Please choose a start and end time.', 'error');
    if (end <= start) return flash('The end time must be after the start time.', 'error');
    data.sessions.push({
      id: Store.uid('session'),
      clubId: club.id,
      start: start.toISOString(),
      end: end.toISOString(),
      status: 'scheduled',
      attendees: [],
      games: [],
      pauses: [],
      closedCourtIds: []
    });
    flash('Session added for ' + fmtDateTime(start.toISOString()) + '.', 'ok');
  }

  function startSession(id) {
    var s = sessionById(id);
    var active = activeSession();
    if (active) return flash('Another session is already in progress. Complete or abandon it first.', 'error');
    s.status = 'in_progress';
    s.startedAt = nowIso();
    data.currentClubId = s.clubId;
    ui.proposal = null;
    flash('Session started. Add the players who are here.', 'ok');
    location.hash = '#current';
  }

  function pauseSession(id) {
    var s = sessionById(id);
    s.status = 'paused';
    s.pauses.push({ start: nowIso(), end: null });
    ui.proposal = null;
    flash('Session paused. Paused time does not count towards anyone\'s games.', 'info');
  }

  function resumeSession(id) {
    var s = sessionById(id);
    var open = s.pauses.find(function (p) { return !p.end; });
    if (open) open.end = nowIso();
    s.status = 'in_progress';
    flash('Session resumed.', 'ok');
  }

  function closeSession(s, status) {
    var now = nowIso();
    playingGames(s).forEach(function (g) { g.status = 'cancelled'; g.endedAt = now; });
    s.pauses.forEach(function (p) { if (!p.end) p.end = now; });
    s.attendees.forEach(function (a) {
      var last = a.intervals[a.intervals.length - 1];
      if (last && !last.to) last.to = now;
    });
    s.status = status;
    s.endedAt = now;
    ui.proposal = null;
  }

  function completeSession(id) {
    var s = sessionById(id);
    var playing = playingGames(s).length;
    var msg = 'Complete this session?' + (playing ? ' ' + playing + ' game(s) still in play will be cancelled without scores.' : '');
    if (!confirm(msg)) return;
    closeSession(s, 'completed');
    flash('Session completed.', 'ok');
    location.hash = '#sessions/' + s.id;
  }

  function abandonSession(id) {
    var s = sessionById(id);
    if (!confirm('Abandon this session? Scores already saved stay saved; games in play are cancelled.')) return;
    if (s.status === 'scheduled') {
      s.status = 'abandoned';
    } else {
      closeSession(s, 'abandoned');
    }
    flash('Session abandoned.', 'info');
  }

  function deleteSession(id) {
    if (!confirm('Delete this scheduled session?')) return;
    data.sessions = data.sessions.filter(function (s) { return s.id !== id; });
    flash('Session deleted.', 'ok');
  }

  // ---------------------------------------------------------------------------
  // Page: Session details
  // ---------------------------------------------------------------------------

  function renderSessionDetails(id) {
    var s = sessionById(id);
    if (!s) return '<h1>Session not found</h1><p><a href="#sessions">Back to sessions</a></p>';
    var club = clubById(s.clubId);
    var ids = {};
    s.attendees.forEach(function (a) { ids[a.playerId] = true; });
    s.games.forEach(function (g) { g.teamA.concat(g.teamB).forEach(function (pid) { ids[pid] = true; }); });

    var rows = Object.keys(ids).map(function (pid) {
      var p = playerById(pid);
      var st = sessionStats(s, pid);
      return { name: p ? p.name : '(deleted player)', strength: p ? p.strength : null, st: st };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });

    var html = '<p><a href="#sessions">← All sessions</a></p>' +
      '<h1>Session ' + fmtDateTime(s.start) + '</h1>' +
      '<p>' + statusBadge(s) + ' <span class="muted">' + esc(club ? club.name : '') + ' · ' +
      fmtTime(s.start) + '–' + fmtTime(s.end) +
      (s.startedAt ? ' · started ' + fmtTime(s.startedAt) : '') +
      (s.endedAt ? ' · ended ' + fmtTime(s.endedAt) : '') + '</span></p>';

    if (!rows.length) return html + '<p class="muted">No players have joined this session.</p>';

    html += '<div class="card"><h2>Players</h2><table><thead><tr><th>Player</th><th>Games</th><th>Strength</th>' +
      '<th>Change this session</th><th>Won</th><th>Lost</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + r.st.games + '</td><td>' +
          (r.strength == null ? '–' : fmtStrength(r.strength)) + '</td><td>' + fmtDelta(r.st.change) +
          '</td><td>' + r.st.won + '</td><td>' + r.st.lost + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    var done = finishedGames(s).slice().reverse();
    if (done.length) html += '<div class="card"><h2>Games</h2>' + resultsTable(s, done) + '</div>';
    return html;
  }

  function teamNames(ids) {
    return ids.map(function (id) { var p = playerById(id); return p ? esc(p.name) : '(deleted)'; }).join(' &amp; ');
  }

  function resultsTable(s, games) {
    var club = clubById(s.clubId);
    return '<table><thead><tr><th>Finished</th><th>Court</th><th>Type</th><th>Winners</th><th>Score</th><th>Losers</th><th></th></tr></thead><tbody>' +
      games.map(function (g) {
        var court = club && club.courts.find(function (c) { return c.id === g.courtId; });
        var w = g.winner === 'A' ? g.teamA : g.teamB;
        var l = g.winner === 'A' ? g.teamB : g.teamA;
        var ws = g.winner === 'A' ? g.scoreA : g.scoreB;
        var ls = g.winner === 'A' ? g.scoreB : g.scoreA;
        return '<tr><td>' + fmtTime(g.endedAt) + '</td><td>' + esc(court ? court.name : '') + '</td><td>' + esc(g.type) +
          '</td><td>' + teamNames(w) + '</td><td>' + ws + '–' + ls + '</td><td>' + teamNames(l) + '</td><td>' +
          (g.upset ? '<span class="badge">upset</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  // ---------------------------------------------------------------------------
  // Page: Current session
  // ---------------------------------------------------------------------------

  function renderCurrent() {
    var s = activeSession();
    if (!s) {
      return '<h1>Current session</h1><div class="card"><p>No session is in progress.</p>' +
        '<p><a href="#sessions">Go to Sessions</a> to add or start one.</p></div>';
    }
    var club = clubById(s.clubId);
    var paused = s.status === 'paused';
    var pastEnd = Date.parse(s.end) < nowMs();
    var html = '<h1>Current session <span class="muted small">' + esc(club.name) + '</span></h1>' +
      '<div class="card session-bar"><div>' + statusBadge(s) + ' ' + fmtTime(s.start) + '–' + fmtTime(s.end) +
      ' <span class="muted">· started ' + fmtTime(s.startedAt) + ' · ' + finishedGames(s).length + ' games played</span></div>' +
      '<div class="row">' +
      (paused ? btn('resume-session', s.id, 'Resume', 'button primary') : btn('pause-session', s.id, 'Pause', 'button')) +
      btn('complete-session', s.id, 'Complete', 'button') +
      btn('abandon-session', s.id, 'Abandon', 'button danger') +
      '<a class="button" href="#sessions/' + s.id + '">Details</a></div></div>';

    if (pastEnd) {
      html += '<div class="notice">This session is past its end time (' + fmtTime(s.end) + '). Press <b>Complete</b> when play has finished.</div>';
    }
    if (paused) html += '<div class="notice">The session is paused. Resume it to pick new games.</div>';

    html += '<div class="jump row"><button data-action="scroll-to" data-id="courts-area">Courts</button>' +
      '<button data-action="scroll-to" data-id="players-area">Players &amp; arrivals</button></div>';
    html += '<div class="layout">' + renderCourtsArea(s, club, paused) + renderPlayersArea(s, club) + '</div>';

    var done = finishedGames(s).slice().reverse();
    if (done.length) html += '<div class="card"><h2>Results</h2>' + resultsTable(s, done) + '</div>';
    return html;
  }

  function courtStatus(s, court) {
    var game = playingGames(s).find(function (g) { return g.courtId === court.id; });
    var closed = s.closedCourtIds.indexOf(court.id) >= 0;
    return { game: game, closed: closed, free: !game && !closed };
  }

  function renderCourtsArea(s, club, paused) {
    var freeCourts = club.courts.filter(function (c) { return courtStatus(s, c).free; });
    var html = '<section id="courts-area"><div class="card"><div class="row spread"><h2>Next game</h2>' +
      '<button class="primary" data-action="choose-next"' + (paused ? ' disabled' : '') + '>Choose next game</button></div>';

    if (ui.proposal) {
      var pr = ui.proposal;
      html += '<div class="proposal"><div class="match">' + teamBlock(pr.teamA) + '<span class="vs">vs</span>' + teamBlock(pr.teamB) + '</div>' +
        '<p class="muted small">' + esc(pr.type) + ' · strength gap ' + fmtStrength(pr.imbalance) +
        (pr.relaxed ? ' · <b>play type relaxed</b> (nobody waiting fitted the strict gender rules)' : '') + '</p>' +
        (freeCourts.length
          ? '<div class="row"><label class="inline">Court <select id="proposal-court">' +
            freeCourts.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') +
            '</select></label><button class="primary" data-action="assign-proposal">Assign to court</button>' +
            '<button data-action="discard-proposal">Discard</button></div>'
          : '<p class="notice">No open court is free. Save a score or open a court first.</p>' +
            '<div class="row"><button data-action="discard-proposal">Discard</button></div>') +
        '</div>';
    } else {
      html += '<p class="muted small">Picks the players most owed a game, then the most evenly matched line-up.</p>';
    }
    html += '</div><div class="courts">' +
      club.courts.map(function (c) { return renderCourt(s, c, paused); }).join('') + '</div></section>';
    return html;
  }

  function teamBlock(ids) {
    var players = ids.map(playerById);
    var total = players.reduce(function (t, p) { return t + (p ? p.strength : 0); }, 0);
    return '<div class="team">' + players.map(function (p) {
      return '<div>' + (p ? esc(p.name) : '(deleted)') + ' <span class="muted small">' + (p ? fmtStrength(p.strength) : '') + '</span></div>';
    }).join('') + (ids.length > 1 ? '<div class="muted small">Total ' + fmtStrength(total) + '</div>' : '') + '</div>';
  }

  /** Minutes a game has been on court, not counting time the session was paused. */
  function gameMinutes(s, g) {
    return Math.floor(activeMinutes(s, Date.parse(g.startedAt), nowMs()));
  }

  function gameTimer(s, g) {
    return '<span class="game-timer" data-game-id="' + g.id + '" title="Time on court (pauses not counted)">⏱ ' +
      gameMinutes(s, g) + ' min</span>';
  }

  /** Update the court timers in place, so scores being typed are not disturbed. */
  function tickTimers() {
    var s = activeSession();
    if (!s) return;
    document.querySelectorAll('.game-timer').forEach(function (el) {
      var g = s.games.find(function (x) { return x.id === el.dataset.gameId; });
      if (g) el.textContent = '⏱ ' + gameMinutes(s, g) + ' min';
    });
  }

  function renderCourt(s, court, paused) {
    var st = courtStatus(s, court);
    var cls = 'court' + (st.closed ? ' closed' : '') + (st.game ? ' busy' : '');
    var head = '<div class="row spread"><h3>' + esc(court.name) + '</h3>' +
      (st.closed ? btn('open-court', court.id, 'Open court') :
        (st.game ? gameTimer(s, st.game) : btn('close-court', court.id, 'Close court'))) + '</div>';

    if (st.closed) return '<div class="' + cls + '">' + head + '<p class="muted">Closed</p></div>';
    if (!st.game) {
      return '<div class="' + cls + '">' + head + '<p class="muted">Free</p>' +
        '<button data-action="fill-court" data-id="' + court.id + '"' + (paused ? ' disabled' : '') + '>Pick a game for this court</button></div>';
    }
    var g = st.game;
    var d = ui.scoreDrafts[g.id] || {};
    return '<div class="' + cls + '">' + head +
      '<p class="muted small">' + esc(g.type) + (g.relaxed ? ' (play type relaxed)' : '') + ' · started ' + fmtTime(g.startedAt) + '</p>' +
      '<form class="score" data-form="save-score" data-id="' + g.id + '">' +
      '<div class="score-row">' + teamBlock(g.teamA) +
      '<input name="scoreA" type="number" min="0" max="99" inputmode="numeric" aria-label="Score" value="' + esc(d.scoreA) + '" data-draft="' + g.id + '"></div>' +
      '<div class="score-row">' + teamBlock(g.teamB) +
      '<input name="scoreB" type="number" min="0" max="99" inputmode="numeric" aria-label="Score" value="' + esc(d.scoreB) + '" data-draft="' + g.id + '"></div>' +
      '<div class="row"><button type="submit" class="primary">Save score</button>' +
      '<button type="button" class="link danger" data-action="cancel-game" data-id="' + g.id + '">Cancel game</button></div>' +
      '</form></div>';
  }

  function renderPlayersArea(s, club) {
    var busy = busyPlayerIds(s);
    var waiting = waitingPlayers(s);
    var ranked = Logic.rankByFairness(waiting);
    var rankOf = {};
    ranked.forEach(function (p, i) { rankOf[p.id] = { pos: i + 1, info: p }; });
    var present = presentPlayerIds(s);
    var onBreak = s.attendees.filter(function (a) { return a.onBreak; }).map(function (a) { return a.playerId; });
    var notHere = clubPlayers(club.id).filter(function (p) { return present.indexOf(p.id) < 0 && onBreak.indexOf(p.id) < 0; });

    var here = present.concat(onBreak).map(function (id) { return playerById(id); }).filter(Boolean);
    here.sort(function (a, b) {
      var ra = rankOf[a.id], rb = rankOf[b.id];
      var ba = onBreak.indexOf(a.id) >= 0, bb = onBreak.indexOf(b.id) >= 0;
      if (ba !== bb) return ba ? 1 : -1; // players on a break go to the bottom
      if (ra && rb) return ra.pos - rb.pos;
      if (ra) return -1;
      if (rb) return 1;
      return a.name.localeCompare(b.name);
    });

    var html = '<aside id="players-area"><div class="card"><h2>Playing now (' + (here.length - onBreak.length) + ')' +
      (onBreak.length ? ' <span class="muted small">' + onBreak.length + ' on a break</span>' : '') + '</h2>';
    if (!here.length) {
      html += '<p class="muted">Nobody yet. Add players from the list below as they arrive.</p>';
    } else {
      html += '<table class="compact"><thead><tr><th>#</th><th>Player</th><th>Str.</th><th>Games</th><th></th></tr></thead><tbody>' +
        here.map(function (p) {
          var st = sessionStats(s, p.id);
          var r = rankOf[p.id];
          var paused = onBreak.indexOf(p.id) >= 0;
          var where = paused
            ? '<span class="on-break small">on a break since ' + fmtTime(attendee(s, p.id).breakSince) + '</span>'
            : busy[p.id]
              ? '<span class="muted small">on ' + esc((club.courts.find(function (c) { return c.id === busy[p.id].courtId; }) || {}).name || 'court') + '</span>'
              : '<span class="muted small">waiting ' + Math.round(r.info.idleMinutes) + 'm</span>';
          var actions = paused
            ? btn('unpause-player', p.id, 'Unpause') + btn('leave-session', p.id, 'Remove', 'danger')
            : busy[p.id] ? '' : btn('pause-player', p.id, 'Pause') + btn('leave-session', p.id, 'Remove', 'danger');
          return '<tr' + (paused ? ' class="paused-player"' : '') + '><td>' + (r ? r.pos : '') + '</td><td>' + esc(p.name) + ' <span class="muted small">' + p.gender + ' · ' +
            esc(shortType(p.playType)) + '</span><br>' + where + '</td><td>' + fmtStrength(p.strength) + '</td><td>' + st.games +
            (st.games ? ' <span class="muted small">(' + st.won + 'W ' + st.lost + 'L)</span>' : '') + '</td><td>' +
            actions + '</td></tr>';
        }).join('') + '</tbody></table><p class="muted small"># is the order in which waiting players are owed a game.</p>';
    }
    html += '</div><div class="card"><div class="row spread"><h2>Registered players</h2>' +
      (notHere.length ? '<button class="link" data-action="join-all">Add all</button>' : '') + '</div>';
    if (!notHere.length) {
      html += '<p class="muted">' + (clubPlayers(club.id).length ? 'Everyone is in the session.' : 'No players registered. <a href="#players">Add players</a>.') + '</p>';
    } else {
      html += '<ul class="plain">' + notHere.map(function (p) {
        return '<li class="row spread"><span>' + esc(p.name) + '</span>' + btn('join-session', p.id, 'Add') + '</li>';
      }).join('') + '</ul>';
    }
    return html + '</div></aside>';
  }

  function shortType(t) {
    return { 'All': 'All', 'Singles': 'Singles', 'Mixed Singles': 'Mixed S', 'Level Doubles': 'Level D', 'Mixed Doubles': 'Mixed D', 'Cross Doubles': 'Cross D' }[t] || t;
  }

  function joinSession(playerId) {
    var s = activeSession();
    var att = attendee(s, playerId);
    var now = nowIso();
    if (!att) s.attendees.push({ playerId: playerId, intervals: [{ from: now, to: null }] });
    else if (!isPresent(att)) att.intervals.push({ from: now, to: null });
    if (att) { att.onBreak = false; att.breakSince = null; }
  }

  /**
   * A player taking a break stays on the session list but isn't picked for
   * games, and their break doesn't count as time they were available, so they
   * aren't owed extra games for it when they come back.
   */
  function pausePlayer(playerId) {
    var s = activeSession();
    var att = attendee(s, playerId);
    if (!att || !isPresent(att)) return;
    if (busyPlayerIds(s)[playerId]) return flash('That player is on court. Save or cancel their game first.', 'error');
    var now = nowIso();
    att.intervals[att.intervals.length - 1].to = now;
    att.onBreak = true;
    att.breakSince = now;
    if (ui.proposal && ui.proposal.teamA.concat(ui.proposal.teamB).indexOf(playerId) >= 0) ui.proposal = null;
  }

  function unpausePlayer(playerId) {
    joinSession(playerId);
  }

  function leaveSession(playerId) {
    var s = activeSession();
    var att = attendee(s, playerId);
    if (att && att.onBreak) { att.onBreak = false; att.breakSince = null; return; }
    if (!att || !isPresent(att)) return;
    if (busyPlayerIds(s)[playerId]) return flash('That player is on court. Save or cancel their game first.', 'error');
    att.intervals[att.intervals.length - 1].to = nowIso();
    if (ui.proposal && ui.proposal.teamA.concat(ui.proposal.teamB).indexOf(playerId) >= 0) ui.proposal = null;
  }

  function chooseNext() {
    var s = activeSession();
    var waiting = waitingPlayers(s);
    var pick = Logic.pickNextGame(waiting);
    if (!pick) {
      ui.proposal = null;
      flash(waiting.length < 2
        ? 'Not enough players waiting for a game.'
        : 'No game can be made from the players waiting (for example, only one singles player and three doubles players).', 'error');
      return null;
    }
    ui.proposal = {
      teamA: pick.teamA.map(function (p) { return p.id; }),
      teamB: pick.teamB.map(function (p) { return p.id; }),
      type: pick.type,
      imbalance: pick.imbalance,
      relaxed: pick.relaxed
    };
    return ui.proposal;
  }

  function assignGame(courtId) {
    var s = activeSession();
    var pr = ui.proposal;
    var club = clubById(s.clubId);
    var court = club.courts.find(function (c) { return c.id === courtId; });
    if (!pr || !court) return;
    if (!courtStatus(s, court).free) return flash(court.name + ' is not free.', 'error');
    var busy = busyPlayerIds(s);
    var present = presentPlayerIds(s);
    var ids = pr.teamA.concat(pr.teamB);
    if (ids.some(function (id) { return busy[id] || present.indexOf(id) < 0; })) {
      ui.proposal = null;
      return flash('Someone in that game is no longer waiting. Choose the next game again.', 'error');
    }
    var before = {};
    ids.forEach(function (id) { before[id] = playerById(id).strength; });
    s.games.push({
      id: Store.uid('game'),
      courtId: courtId,
      type: pr.type,
      relaxed: !!pr.relaxed,
      teamA: pr.teamA,
      teamB: pr.teamB,
      strengthsBefore: before,
      startedAt: nowIso(),
      status: 'playing'
    });
    ui.proposal = null;
    flash('Game assigned to ' + court.name + '.', 'ok');
  }

  function fillCourt(courtId) {
    if (chooseNext()) assignGame(courtId);
  }

  function submitScore(form) {
    var s = activeSession();
    var g = s.games.find(function (x) { return x.id === form.dataset.id; });
    if (!g || g.status !== 'playing') return;
    var a = form.scoreA.value, b = form.scoreB.value;
    if (a === '' || b === '') return flash('Enter both scores before saving.', 'error');
    var team = function (ids) { return ids.map(function (id) { return { id: id, strength: g.strengthsBefore[id] }; }); };
    var result;
    try {
      result = Logic.strengthChanges(team(g.teamA), team(g.teamB), parseInt(a, 10), parseInt(b, 10), data.settings);
    } catch (e) {
      return flash(e.message, 'error');
    }
    g.scoreA = parseInt(a, 10);
    g.scoreB = parseInt(b, 10);
    g.winner = result.winner;
    g.upset = result.upset;
    g.changes = result.changes;
    g.status = 'done';
    g.endedAt = nowIso();
    Object.keys(result.changes).forEach(function (id) {
      var p = playerById(id);
      if (p) p.strength = Logic.round2(p.strength + result.changes[id]);
    });
    delete ui.scoreDrafts[g.id];
    flash('Score saved' + (result.upset ? ' (upset: the weaker side won, so a bonus was applied)' : '') + '.', 'ok');
  }

  function cancelGame(id) {
    var s = activeSession();
    var g = s.games.find(function (x) { return x.id === id; });
    if (!g || !confirm('Cancel this game? It will not count for anyone.')) return;
    g.status = 'cancelled';
    g.endedAt = nowIso();
    delete ui.scoreDrafts[g.id];
  }

  function toggleCourt(courtId, open) {
    var s = activeSession();
    s.closedCourtIds = s.closedCourtIds.filter(function (id) { return id !== courtId; });
    if (!open) s.closedCourtIds.push(courtId);
  }

  // ---------------------------------------------------------------------------
  // Page: Backup & settings
  // ---------------------------------------------------------------------------

  function renderBackup() {
    var st = data.settings;
    var club = currentClub();
    return '<h1>Backup &amp; settings</h1>' +
      renderPlayerImport(club) +
      '<div class="card"><h2>Back up</h2>' +
      '<p>All your data is saved in this browser only. Download a backup file to keep a copy, or to move your data to another computer or browser.</p>' +
      '<div class="row"><button class="primary" data-action="export">Download backup</button></div></div>' +
      '<div class="card"><h2>Restore</h2>' +
      '<p>Load a backup file. <b>This replaces everything currently saved in this browser.</b></p>' +
      '<div class="row"><input type="file" id="import-file" accept=".json,application/json">' +
      '<button data-action="import">Restore from file</button></div></div>' +
      '<form class="card" data-form="save-settings"><h2>Strength rules</h2>' +
      '<div class="grid2">' +
      '<label>Strength points per point of score difference<input name="pointsPerScoreDiff" type="number" step="0.01" min="0" value="' + st.pointsPerScoreDiff + '"></label>' +
      '<label>Upset bonus / penalty (points per player)<input name="upsetBonus" type="number" step="0.01" min="0" value="' + st.upsetBonus + '"></label>' +
      '</div><p class="muted small">Example with the current values: a 21–15 win moves each winner up by ' +
      fmtStrength(6 * st.pointsPerScoreDiff) + ' and each loser down by the same. If the weaker side wins, winners get an extra ' +
      fmtStrength(st.upsetBonus) + ' and losers lose an extra ' + fmtStrength(st.upsetBonus) + '.</p>' +
      '<div class="row"><button type="submit" class="primary">Save</button></div></form>' +
      '<div class="card"><h2>Start over</h2><p>Delete all clubs, players and sessions from this browser.</p>' +
      '<button class="danger" data-action="reset-all">Delete everything</button></div>';
  }

  function exportBackup() {
    var d = new Date();
    downloadText(Store.makeBackup(data), 'badders-backup-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json', 'application/json');
    flash('Backup downloaded.', 'ok');
  }

  function importBackup(inputId) {
    var input = document.getElementById(inputId || 'import-file');
    var file = input && input.files[0];
    if (!file) { flash('Choose a backup file first.', 'error'); return render(); }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var restored = Store.parseBackup(reader.result);
        if (!confirm('Replace all current data with this backup (' + restored.clubs.length + ' clubs, ' +
          restored.players.length + ' players, ' + restored.sessions.length + ' sessions)?')) return;
        data = restored;
        ui.proposal = null;
        ui.scoreDrafts = {};
        ui.importPreview = null;
        flash('Backup restored.', 'ok');
        commit();
      } catch (e) {
        flash(e.message, 'error');
        render();
      }
    };
    reader.readAsText(file);
  }

  function submitSettings(form) {
    var per = parseFloat(form.pointsPerScoreDiff.value);
    var bonus = parseFloat(form.upsetBonus.value);
    if (!(per >= 0) || !(bonus >= 0)) return flash('Settings must be numbers of 0 or more.', 'error');
    data.settings.pointsPerScoreDiff = per;
    data.settings.upsetBonus = bonus;
    flash('Strength rules saved.', 'ok');
  }

  function resetAll() {
    if (!confirm('Delete ALL clubs, players and sessions from this browser? Download a backup first if you might want them.')) return;
    data = Store.emptyData();
    ui.proposal = null;
    flash('Everything deleted.', 'info');
  }

  // ---------------------------------------------------------------------------
  // Routing and rendering
  // ---------------------------------------------------------------------------

  function needClub() {
    return '<div class="card"><p>Start by adding your club.</p><p><a class="button primary" href="#club">Add a club</a></p></div>';
  }

  function route() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) h = data.clubs.length ? 'current' : 'club';
    return h.split('/');
  }

  function render() {
    autoUpdateStatuses();
    var parts = route();
    var page = parts[0];
    var html;
    switch (page) {
      case 'club': html = renderClub(); break;
      case 'players': html = renderPlayers(); break;
      case 'sessions': html = parts[1] ? renderSessionDetails(parts[1]) : renderSessions(); break;
      case 'current': html = renderCurrent(); break;
      case 'backup': html = renderBackup(); break;
      default: html = '<h1>Page not found</h1>';
    }

    var msg = '';
    if (ui.message) {
      msg = '<div class="flash ' + ui.message.kind + '">' + esc(ui.message.text) +
        '<button class="link" data-action="dismiss" aria-label="Dismiss">×</button></div>';
    }
    $('#main').innerHTML = msg + html;
    labelTableCells();

    document.querySelectorAll('nav a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('href') === '#' + page);
    });
    var club = currentClub();
    var active = activeSession();
    $('#club-name').textContent = club ? club.name : '';
    $('#live-dot').hidden = !active;
  }

  /**
   * Copy each column heading onto its cells (data-label), so that on a phone
   * the CSS can show every table row as a small card: "Strength: 50".
   */
  function labelTableCells() {
    document.querySelectorAll('#main table').forEach(function (table) {
      var heads = Array.prototype.map.call(table.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
      table.querySelectorAll('tbody tr').forEach(function (tr) {
        Array.prototype.forEach.call(tr.children, function (td, i) {
          if (!heads[i]) return;
          td.setAttribute('data-label', heads[i]);
          // Keep the cell's contents together as one block next to its label.
          td.innerHTML = '<span class="cell">' + td.innerHTML + '</span>';
        });
      });
    });
  }

  var ACTIONS = {
    'scroll-to': function (id) {
      var el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return 'async'; // nothing changed, so no redraw
    },
    'dismiss': function () { ui.message = null; },
    'select-club': function (id) { data.currentClubId = id; flash('Club selected.', 'ok'); },
    'edit-player': function (id) { ui.editPlayerId = id; window.scrollTo(0, 0); },
    'cancel-edit-player': function () { ui.editPlayerId = null; },
    'delete-player': deletePlayer,
    'start-session': startSession,
    'pause-session': pauseSession,
    'resume-session': resumeSession,
    'complete-session': completeSession,
    'abandon-session': abandonSession,
    'delete-session': deleteSession,
    'join-session': function (id) { joinSession(id); },
    'join-all': function () {
      var s = activeSession();
      clubPlayers(s.clubId).forEach(function (p) { joinSession(p.id); });
    },
    'leave-session': leaveSession,
    'pause-player': pausePlayer,
    'unpause-player': unpausePlayer,
    'choose-next': function () { ui.message = null; chooseNext(); },
    'assign-proposal': function () { var sel = $('#proposal-court'); if (sel) assignGame(sel.value); },
    'discard-proposal': function () { ui.proposal = null; },
    'fill-court': function (id) { ui.message = null; fillCourt(id); },
    'cancel-game': cancelGame,
    'open-court': function (id) { toggleCourt(id, true); },
    'close-court': function (id) { toggleCourt(id, false); },
    'export': exportBackup,
    'import': function (id) { importBackup(id); return 'async'; },
    'download-template': function () { downloadText(Import.templateCsv(), 'badders-players-template.csv', 'text/csv'); },
    'confirm-player-import': confirmPlayerImport,
    'export-players': exportPlayers,
    'cancel-player-import': function () { ui.importPreview = null; },
    'reset-all': resetAll
  };

  var FORMS = {
    'add-club': submitAddClub,
    'save-club': submitSaveClub,
    'save-player': submitSavePlayer,
    'add-session': submitAddSession,
    'save-score': submitScore,
    'save-settings': submitSettings
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var fn = ACTIONS[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    if (el.dataset.action !== 'dismiss') ui.message = null;
    if (fn(el.dataset.id) === 'async') return;
    commit();
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    var fn = FORMS[form.dataset.form];
    if (!fn) return;
    e.preventDefault();
    ui.message = null;
    fn(form);
    commit();
  });

  document.addEventListener('change', function (e) {
    if (e.target.id === 'players-file' && e.target.files[0]) readPlayersFile(e.target.files[0]);
  });

  // Keep typed-in scores when the page redraws.
  document.addEventListener('input', function (e) {
    var id = e.target.dataset && e.target.dataset.draft;
    if (!id) return;
    ui.scoreDrafts[id] = ui.scoreDrafts[id] || {};
    ui.scoreDrafts[id][e.target.name] = e.target.value;
  });

  window.addEventListener('hashchange', function () {
    ui.message = null;
    ui.editPlayerId = null;
    ui.importPreview = null;
    render();
    window.scrollTo(0, 0);
  });

  // Another tab changed the data: reload it.
  window.addEventListener('storage', function (e) {
    if (e.key === Store.KEY) { data = Store.load(); render(); }
  });

  // Refresh the current session page every 30 seconds so waiting times stay
  // fresh, unless someone is typing in a box.
  setInterval(function () {
    var focused = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (!focused && route()[0] === 'current') render();
  }, 30000);

  setInterval(tickTimers, 15000);

  // Always open on the default page (Current session), even if the address
  // saved in a bookmark or home-screen icon points at another page.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);

  render();
})();
