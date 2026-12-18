/*
 * Badders local storage. Everything lives in the browser's localStorage under
 * one key, so there is no server and nothing leaves this device unless you
 * download a backup.
 */
(function (root) {
  'use strict';

  var KEY = 'badders.data.v1';

  function emptyData() {
    return {
      version: 1,
      clubs: [],
      players: [],
      sessions: [],
      settings: Object.assign({}, root.BaddersLogic.DEFAULT_SETTINGS),
      currentClubId: null
    };
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function normalise(data) {
    var base = emptyData();
    data = Object.assign(base, data || {});
    data.settings = Object.assign({}, root.BaddersLogic.DEFAULT_SETTINGS, data.settings || {});
    ['clubs', 'players', 'sessions'].forEach(function (k) {
      if (!Array.isArray(data[k])) data[k] = [];
    });
    data.clubs.forEach(function (c) { if (!Array.isArray(c.courts)) c.courts = []; });
    data.players.forEach(function (p) {
      if (!p.gamePreference) p.gamePreference = root.BaddersLogic.DEFAULT_GAME_PREFERENCE;
    });
    data.sessions.forEach(function (s) {
      ['attendees', 'games', 'pauses', 'closedCourtIds'].forEach(function (k) {
        if (!Array.isArray(s[k])) s[k] = [];
      });
    });
    return data;
  }

  function load() {
    try {
      var raw = root.localStorage.getItem(KEY);
      return normalise(raw ? JSON.parse(raw) : null);
    } catch (e) {
      console.error('Could not read saved data', e);
      return emptyData();
    }
  }

  function save(data) {
    root.localStorage.setItem(KEY, JSON.stringify(data));
  }

  /** Turn a backup file's text into data, or throw a readable error. */
  function parseBackup(text) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new Error('That file is not a Badders backup (it is not valid JSON).');
    }
    var data = parsed && parsed.app === 'badders' ? parsed.data : parsed;
    if (!data || !Array.isArray(data.clubs) || !Array.isArray(data.players) || !Array.isArray(data.sessions)) {
      throw new Error('That file is not a Badders backup (clubs, players or sessions are missing).');
    }
    return normalise(data);
  }

  function makeBackup(data) {
    return JSON.stringify({ app: 'badders', exportedAt: new Date().toISOString(), data: data }, null, 2);
  }

  root.BaddersStore = {
    KEY: KEY,
    load: load,
    save: save,
    uid: uid,
    emptyData: emptyData,
    parseBackup: parseBackup,
    makeBackup: makeBackup
  };
})(typeof self !== 'undefined' ? self : this);
