/*
 * Badders core logic: game picking (fair + balanced) and strength updates.
 *
 * This file has no dependencies on the page, so it runs both in the browser
 * (as window.BaddersLogic) and in Node for the tests (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BaddersLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PLAY_TYPES = {
    SINGLES: 'Singles',
    MIXED_SINGLES: 'Mixed Singles',
    LEVEL_DOUBLES: 'Level Doubles',
    MIXED_DOUBLES: 'Mixed Doubles',
    CROSS_DOUBLES: 'Cross Doubles',
    ALL: 'All'
  };
  var PLAY_TYPE_LIST = [
    PLAY_TYPES.ALL,
    PLAY_TYPES.SINGLES,
    PLAY_TYPES.MIXED_SINGLES,
    PLAY_TYPES.LEVEL_DOUBLES,
    PLAY_TYPES.MIXED_DOUBLES,
    PLAY_TYPES.CROSS_DOUBLES
  ];

  var DEFAULT_SETTINGS = {
    // Strength points moved per point of score difference (21-15 => 6 * 0.1 = 0.6).
    pointsPerScoreDiff: 0.1,
    // Extra points given to each winner (and taken from each loser) on an upset.
    upsetBonus: 0.05,
    // Lowest strength a player can drop to.
    minStrength: 1
  };

  var DEFAULT_PLAY_TYPE = PLAY_TYPES.ALL;

  var GAME_PREFERENCES = {
    SOCIAL: 'Social',
    BALANCED: 'Balanced',
    COMPETITIVE: 'Competitive'
  };
  var GAME_PREFERENCE_LIST = [GAME_PREFERENCES.SOCIAL, GAME_PREFERENCES.BALANCED, GAME_PREFERENCES.COMPETITIVE];
  var DEFAULT_GAME_PREFERENCE = GAME_PREFERENCES.BALANCED;

  function isSinglesType(t) {
    return t === PLAY_TYPES.SINGLES || t === PLAY_TYPES.MIXED_SINGLES;
  }

  /** Can this player play a game with this many players (2 = singles, 4 = doubles)? */
  function canPlaySize(player, size) {
    if (player.playType === PLAY_TYPES.ALL) return true;
    return isSinglesType(player.playType) === (size === 2);
  }

  /** Game sizes to try when this player is first in line, in order of preference. */
  function sizesFor(player) {
    if (player.playType === PLAY_TYPES.ALL) return [4, 2]; // doubles if possible, else singles
    return isSinglesType(player.playType) ? [2] : [4];
  }

  function sum(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  // ---------------------------------------------------------------------------
  // Game format rules
  // ---------------------------------------------------------------------------

  /** What kind of doubles game four players make: 'level', 'mixed' or 'cross'. */
  function doublesKind(teamA, teamB) {
    var all = teamA.concat(teamB);
    var allSame = all.every(function (p) { return p.gender === all[0].gender; });
    if (allSame) return 'level';
    var mixedTeam = function (t) { return t[0].gender !== t[1].gender; };
    if (mixedTeam(teamA) && mixedTeam(teamB)) return 'mixed';
    return 'cross';
  }

  /**
   * Does this player accept this game?
   * strict = true follows the player's play type exactly.
   * strict = false (fallback) only keeps singles players in singles and doubles
   * players in doubles, ignoring the gender rules.
   * Players with play type "All" accept any game.
   */
  function playerAccepts(player, teamA, teamB, strict) {
    var singlesGame = teamA.length === 1;
    var type = player.playType;
    if (!canPlaySize(player, singlesGame ? 2 : 4)) return false;
    if (!strict || type === PLAY_TYPES.ALL) return true;
    if (singlesGame) {
      var sameGender = teamA[0].gender === teamB[0].gender;
      if (type === PLAY_TYPES.SINGLES) return sameGender;
      return true; // Mixed Singles: any opponent
    }
    var kind = doublesKind(teamA, teamB);
    if (type === PLAY_TYPES.LEVEL_DOUBLES) return kind === 'level';
    if (type === PLAY_TYPES.MIXED_DOUBLES) return kind === 'mixed';
    return true; // Cross Doubles: any pairing
  }

  function gameAcceptable(teamA, teamB, strict) {
    var all = teamA.concat(teamB);
    for (var i = 0; i < all.length; i++) {
      if (!playerAccepts(all[i], teamA, teamB, strict)) return false;
    }
    return true;
  }

  function gameLabel(teamA, teamB) {
    if (teamA.length === 1) {
      return teamA[0].gender === teamB[0].gender ? PLAY_TYPES.SINGLES : PLAY_TYPES.MIXED_SINGLES;
    }
    var kind = doublesKind(teamA, teamB);
    if (kind === 'level') return PLAY_TYPES.LEVEL_DOUBLES;
    if (kind === 'mixed') return PLAY_TYPES.MIXED_DOUBLES;
    return PLAY_TYPES.CROSS_DOUBLES;
  }

  // ---------------------------------------------------------------------------
  // Fairness: who is owed a game?
  // ---------------------------------------------------------------------------

  /**
   * Work out how many games each waiting player "should" have played by now.
   *
   * players: [{ id, gamesPlayed, availableMinutes, idleMinutes }]
   *   availableMinutes = active session time since they were marked available
   *   idleMinutes      = time since their last game ended (or since joining)
   *
   * The session-wide rate is total games played / total available minutes,
   * so a late joiner is only owed games for the time they have been there.
   * Returns the same players with `expected` and `owed` added, sorted so that
   * the player most owed a game comes first.
   */
  function rankByFairness(players) {
    var totalGames = sum(players.map(function (p) { return p.gamesPlayed; }));
    var totalMinutes = sum(players.map(function (p) { return Math.max(0, p.availableMinutes); }));
    var rate = totalMinutes > 0 ? totalGames / totalMinutes : 0;
    var ranked = players.map(function (p) {
      var expected = rate * Math.max(0, p.availableMinutes);
      return Object.assign({}, p, { expected: expected, owed: expected - p.gamesPlayed });
    });
    ranked.sort(function (a, b) {
      // Fewer games than expected first. Differences under a quarter of a game
      // count as a tie, and then whoever has waited longest goes first.
      var d = b.owed - a.owed;
      if (Math.abs(d) >= 0.25) return d;
      if (a.gamesPlayed !== b.gamesPlayed) return a.gamesPlayed - b.gamesPlayed;
      return (b.idleMinutes || 0) - (a.idleMinutes || 0);
    });
    return ranked;
  }

  // ---------------------------------------------------------------------------
  // Picking the next game
  // ---------------------------------------------------------------------------

  function combinations(arr, k) {
    var out = [];
    (function go(start, chosen) {
      if (chosen.length === k) { out.push(chosen.slice()); return; }
      for (var i = start; i < arr.length; i++) {
        chosen.push(arr[i]);
        go(i + 1, chosen);
        chosen.pop();
      }
    })(0, []);
    return out;
  }

  /** All ways to split 2 or 4 players into two teams. */
  function splits(group) {
    if (group.length === 2) return [[[group[0]], [group[1]]]];
    var a = group[0], b = group[1], c = group[2], d = group[3];
    return [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
  }

  function teamStrength(team) {
    return sum(team.map(function (p) { return p.strength; }));
  }

  function samePairing(t1, t2) {
    if (t1.length !== t2.length) return false;
    var ids = t1.map(function (p) { return p.id; }).sort().join('|');
    return ids === t2.slice().sort().join('|');
  }

  /**
   * Penalty for putting players of very different strength in the same game.
   * Each pair of players more than ctx.levelTolerance points apart adds
   * ctx.levelWeight per point beyond that, unless either of them has said
   * they're happy with it: the stronger is Social, or the weaker is Competitive.
   */
  function levelGapPenalty(players, ctx) {
    var penalty = 0;
    for (var i = 0; i < players.length; i++) {
      for (var j = i + 1; j < players.length; j++) {
        var strong = players[i].strength >= players[j].strength ? players[i] : players[j];
        var weak = strong === players[i] ? players[j] : players[i];
        var gap = strong.strength - weak.strength - ctx.levelTolerance;
        if (gap <= 0) continue;
        if (strong.gamePreference === GAME_PREFERENCES.SOCIAL) continue;
        if (weak.gamePreference === GAME_PREFERENCES.COMPETITIVE) continue;
        penalty += gap * ctx.levelWeight;
      }
    }
    return penalty;
  }

  /**
   * Score a candidate game. Lower is better.
   *  - imbalance: difference in combined strength (the main goal)
   *  - fairness: how many fewer games these players are owed than the most-owed
   *  - preferred partners kept together get a bonus, split up get a penalty
   *  - repeating the same partner as their last game gets a small penalty
   *  - level gap: players far apart in strength in the same game (on either
   *    side) get a penalty, unless the stronger one is "Social" (happy to play
   *    down) or the weaker one is "Competitive" (happy to play up)
   */
  function scoreGame(teamA, teamB, ctx) {
    var imbalance = Math.abs(teamStrength(teamA) - teamStrength(teamB));
    var all = teamA.concat(teamB);
    var fairness = sum(all.map(function (p) { return ctx.topOwed - p.owed; }));
    var score = imbalance + ctx.fairnessWeight * fairness + levelGapPenalty(all, ctx);

    if (teamA.length === 2) {
      var teams = [teamA, teamB];
      teams.forEach(function (team, ti) {
        var other = teams[1 - ti];
        team.forEach(function (p, i) {
          var mate = team[1 - i];
          if (p.preferredPartnerId) {
            if (mate.id === p.preferredPartnerId) score -= ctx.partnerBonus;
            else if (other.some(function (o) { return o.id === p.preferredPartnerId; })) score += ctx.partnerBonus;
          }
          if (p.lastPartnerIds && p.lastPartnerIds.length && samePairing([mate], p.lastPartnerIds)) {
            score += ctx.repeatPenalty;
          }
        });
      });
    }
    return { score: score, imbalance: imbalance };
  }

  /**
   * Choose the next game from the players who are waiting.
   *
   * waiting: [{ id, name, strength, gender, playType, preferredPartnerId,
   *             gamesPlayed, availableMinutes, idleMinutes, lastPartnerIds }]
   *
   * How it works:
   *  1. Rank waiting players by who is most owed a game (see rankByFairness).
   *  2. The top player is the "anchor": they will definitely play, and their
   *     play type decides singles or doubles. An "All" anchor gets doubles if
   *     enough players can play doubles, otherwise singles.
   *  3. Take the other most-owed players who can play that kind of game (and
   *     anyone within half a game of them) and try every line-up that includes
   *     the anchor. Keep the one with the closest combined strengths, nudged
   *     by fairness, preferred partners and game preference (Balanced players
   *     are kept with players of a similar level; Social and Competitive
   *     players allow wider gaps).
   *  4. If nobody fits the anchor's gender rules, try again ignoring them, and
   *     if the anchor still can't get a game, move on to the next player.
   *
   * Returns { teamA, teamB, type, imbalance, relaxed } or null.
   */
  function pickNextGame(waiting, options) {
    options = options || {};
    // Always consider at least this many extra players beyond the minimum.
    var poolExtra = options.poolExtra != null ? options.poolExtra : 0;
    // Players within this many games of the cut-off count as equally owed.
    var poolSlack = options.poolSlack != null ? options.poolSlack : 0.5;
    var ctx = {
      fairnessWeight: options.fairnessWeight != null ? options.fairnessWeight : 20,
      partnerBonus: options.partnerBonus != null ? options.partnerBonus : 6,
      repeatPenalty: options.repeatPenalty != null ? options.repeatPenalty : 2,
      // Players within this many points count as the same level.
      levelTolerance: options.levelTolerance != null ? options.levelTolerance : 10,
      levelWeight: options.levelWeight != null ? options.levelWeight : 0.25,
      topOwed: 0
    };

    var ranked = rankByFairness(waiting);
    if (ranked.length < 2) return null;
    ctx.topOwed = ranked[0].owed;

    function tryGame(anchor, ai, size, strict) {
      var sameKind = ranked.filter(function (p) {
        return p.id !== anchor.id && canPlaySize(p, size);
      });
      if (sameKind.length < size - 1) return null;
      // Start with the players who are (nearly) as owed as the last one
      // needed to fill the game, then widen the pool until we find a valid
      // game or run out of players.
      var cutoff = sameKind[size - 2].owed - poolSlack;
      var startSize = size - 1;
      while (startSize < sameKind.length && sameKind[startSize].owed >= cutoff) startSize++;
      for (var poolSize = Math.max(startSize, size - 1 + poolExtra); ; poolSize += 4) {
        var pool = sameKind.slice(0, poolSize);
        var best = null;
        combinations(pool, size - 1).forEach(function (others) {
          var group = [anchor].concat(others);
          splits(group).forEach(function (s) {
            if (!gameAcceptable(s[0], s[1], strict)) return;
            var r = scoreGame(s[0], s[1], ctx);
            if (!best || r.score < best.score - 1e-9) {
              best = { score: r.score, imbalance: r.imbalance, teamA: s[0], teamB: s[1] };
            }
          });
        });
        if (best) {
          return {
            teamA: best.teamA,
            teamB: best.teamB,
            type: gameLabel(best.teamA, best.teamB),
            imbalance: round2(best.imbalance),
            relaxed: !strict,
            skipped: ranked.slice(0, ai).map(function (p) { return p.id; })
          };
        }
        if (poolSize >= sameKind.length) return null;
      }
    }

    for (var ai = 0; ai < ranked.length; ai++) {
      var sizes = sizesFor(ranked[ai]);
      // Keep everyone's gender rules if any game size allows it, before relaxing them.
      for (var strictPass = 0; strictPass < 2; strictPass++) {
        for (var si = 0; si < sizes.length; si++) {
          var game = tryGame(ranked[ai], ai, sizes[si], strictPass === 0);
          if (game) return game;
        }
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Strength updates
  // ---------------------------------------------------------------------------

  /**
   * Work out strength changes after a game.
   * teamA/teamB: [{ id, strength }] (strength at the start of the game)
   * Returns { winner: 'A'|'B', upset, changes: { playerId: delta } }.
   *
   *  - Every winner gains, and every loser loses, scoreDiff * pointsPerScoreDiff.
   *  - If the weaker team (lower combined strength) wins, each winner gets an
   *    extra upsetBonus and each loser loses an extra upsetBonus.
   *  - If the stronger team wins (or the teams are equal) there is no extra.
   */
  function strengthChanges(teamA, teamB, scoreA, scoreB, settings) {
    settings = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    scoreA = Number(scoreA);
    scoreB = Number(scoreB);
    if (!isFinite(scoreA) || !isFinite(scoreB) || scoreA < 0 || scoreB < 0) {
      throw new Error('Scores must be numbers of 0 or more');
    }
    if (scoreA === scoreB) throw new Error('A game needs a winner: scores cannot be equal');

    var winner = scoreA > scoreB ? 'A' : 'B';
    var winners = winner === 'A' ? teamA : teamB;
    var losers = winner === 'A' ? teamB : teamA;
    var diff = Math.abs(scoreA - scoreB);
    var base = diff * settings.pointsPerScoreDiff;
    var upset = teamStrength(winners) < teamStrength(losers);
    var extra = upset ? settings.upsetBonus : 0;

    var changes = {};
    winners.forEach(function (p) { changes[p.id] = round2(base + extra); });
    losers.forEach(function (p) {
      var delta = -(base + extra);
      // Don't let anyone drop below the minimum strength.
      if (p.strength + delta < settings.minStrength) delta = settings.minStrength - p.strength;
      changes[p.id] = round2(Math.min(0, delta));
    });
    return { winner: winner, upset: upset, changes: changes };
  }

  return {
    PLAY_TYPES: PLAY_TYPES,
    PLAY_TYPE_LIST: PLAY_TYPE_LIST,
    DEFAULT_PLAY_TYPE: DEFAULT_PLAY_TYPE,
    GAME_PREFERENCES: GAME_PREFERENCES,
    GAME_PREFERENCE_LIST: GAME_PREFERENCE_LIST,
    DEFAULT_GAME_PREFERENCE: DEFAULT_GAME_PREFERENCE,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    isSinglesType: isSinglesType,
    doublesKind: doublesKind,
    playerAccepts: playerAccepts,
    gameLabel: gameLabel,
    rankByFairness: rankByFairness,
    pickNextGame: pickNextGame,
    strengthChanges: strengthChanges,
    round2: round2
  };
});
