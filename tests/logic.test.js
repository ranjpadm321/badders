// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');
const PT = L.PLAY_TYPES;

let n = 0;
function player(over) {
  n++;
  return Object.assign({
    id: 'p' + n, name: 'P' + n, strength: 50, gender: 'M', playType: PT.LEVEL_DOUBLES,
    preferredPartnerId: null, gamesPlayed: 0, availableMinutes: 60, idleMinutes: 0, lastPartnerIds: []
  }, over);
}
const ids = (team) => team.map((p) => p.id).sort();
const total = (team) => team.reduce((t, p) => t + p.strength, 0);

test('doubles: picks the most balanced split', () => {
  const ps = [player({ strength: 80 }), player({ strength: 70 }), player({ strength: 40 }), player({ strength: 30 })];
  const g = L.pickNextGame(ps);
  assert.equal(g.teamA.length, 2);
  // 80+30 vs 70+40 is the only perfectly even split
  assert.equal(total(g.teamA), 110);
  assert.equal(total(g.teamB), 110);
  assert.equal(g.imbalance, 0);
});

test('singles: opponents of similar strength', () => {
  const ps = [
    player({ strength: 60, playType: PT.SINGLES, gamesPlayed: 0 }),
    player({ strength: 30, playType: PT.SINGLES, gamesPlayed: 0 }),
    player({ strength: 58, playType: PT.SINGLES, gamesPlayed: 0 })
  ];
  const g = L.pickNextGame(ps);
  assert.deepEqual(ids(g.teamA.concat(g.teamB)), ids([ps[0], ps[2]]));
});

test('singles players are never put in doubles and vice versa', () => {
  const ps = [
    player({ playType: PT.SINGLES }),
    player({ playType: PT.LEVEL_DOUBLES }),
    player({ playType: PT.LEVEL_DOUBLES }),
    player({ playType: PT.LEVEL_DOUBLES })
  ];
  assert.equal(L.pickNextGame(ps), null);
});

test('Singles needs same gender; Mixed Singles accepts anyone', () => {
  const m = player({ gender: 'M', playType: PT.SINGLES });
  const f = player({ gender: 'F', playType: PT.SINGLES });
  const strict = L.pickNextGame([m, f]);
  assert.equal(strict.relaxed, true, 'a man and a woman who both chose Singles only play if rules are relaxed');

  const m2 = player({ gender: 'M', playType: PT.MIXED_SINGLES });
  const f2 = player({ gender: 'F', playType: PT.MIXED_SINGLES });
  const g = L.pickNextGame([m2, f2]);
  assert.equal(g.relaxed, false);
  assert.equal(g.type, PT.MIXED_SINGLES);
});

test('Level Doubles keeps all four the same gender when possible', () => {
  const ps = [
    player({ gender: 'F', strength: 50 }), player({ gender: 'M', strength: 50 }),
    player({ gender: 'F', strength: 50 }), player({ gender: 'M', strength: 50 }),
    player({ gender: 'F', strength: 50 }), player({ gender: 'F', strength: 50 })
  ];
  const g = L.pickNextGame(ps);
  assert.equal(g.type, PT.LEVEL_DOUBLES);
  assert.equal(g.relaxed, false);
  assert.ok(g.teamA.concat(g.teamB).every((p) => p.gender === 'F'));
});

test('Mixed Doubles makes man+woman pairs', () => {
  const ps = [
    player({ gender: 'M', playType: PT.MIXED_DOUBLES, strength: 70 }),
    player({ gender: 'M', playType: PT.MIXED_DOUBLES, strength: 50 }),
    player({ gender: 'F', playType: PT.MIXED_DOUBLES, strength: 40 }),
    player({ gender: 'F', playType: PT.MIXED_DOUBLES, strength: 60 })
  ];
  const g = L.pickNextGame(ps);
  assert.equal(g.type, PT.MIXED_DOUBLES);
  for (const t of [g.teamA, g.teamB]) assert.notEqual(t[0].gender, t[1].gender);
  assert.equal(g.imbalance, 0); // 70+40 vs 50+60
});

test('Cross Doubles allows M+M vs F+F', () => {
  const ps = [
    player({ gender: 'M', playType: PT.CROSS_DOUBLES, strength: 45 }),
    player({ gender: 'M', playType: PT.CROSS_DOUBLES, strength: 45 }),
    player({ gender: 'F', playType: PT.CROSS_DOUBLES, strength: 45 }),
    player({ gender: 'F', playType: PT.CROSS_DOUBLES, strength: 45 })
  ];
  const g = L.pickNextGame(ps);
  assert.equal(g.relaxed, false);
});

test('players who have played fewer games go first', () => {
  const rested = [player({ gamesPlayed: 1 }), player({ gamesPlayed: 1 }), player({ gamesPlayed: 1 }), player({ gamesPlayed: 1 })];
  const busy = [player({ gamesPlayed: 3 }), player({ gamesPlayed: 3 }), player({ gamesPlayed: 3 }), player({ gamesPlayed: 3 })];
  const g = L.pickNextGame(busy.concat(rested));
  assert.deepEqual(ids(g.teamA.concat(g.teamB)), ids(rested));
});

test('a late joiner is owed games only for the time they have been there', () => {
  // Everyone else has been here 120 minutes and played 6 games (one per 20 minutes).
  const regulars = [1, 2, 3, 4, 5].map(() => player({ gamesPlayed: 6, availableMinutes: 120 }));
  // Joined 40 minutes ago and played 2 games: right on the average, so not owed extra.
  const late = player({ gamesPlayed: 2, availableMinutes: 40 });
  const ranked = L.rankByFairness(regulars.concat(late));
  const me = ranked.find((p) => p.id === late.id);
  assert.ok(Math.abs(me.owed) < 0.1, 'owed ' + me.owed);

  // Joined 40 minutes ago but played nothing: owed about 2 games, so goes first.
  const late2 = player({ gamesPlayed: 0, availableMinutes: 40 });
  const ranked2 = L.rankByFairness(regulars.concat(late2));
  assert.equal(ranked2[0].id, late2.id);
});

test('waiting longest breaks ties', () => {
  const ps = [player({ idleMinutes: 2 }), player({ idleMinutes: 15 }), player({ idleMinutes: 5 })];
  assert.equal(L.rankByFairness(ps)[0].id, ps[1].id);
});

test('preferred partners are paired together when it costs little balance', () => {
  const a = player({ strength: 50 });
  const b = player({ strength: 52 });
  a.preferredPartnerId = b.id;
  const ps = [a, b, player({ strength: 51 }), player({ strength: 50 })];
  const g = L.pickNextGame(ps);
  const teamWithA = g.teamA.some((p) => p.id === a.id) ? g.teamA : g.teamB;
  assert.ok(teamWithA.some((p) => p.id === b.id));
});

test('strength: change grows with the score difference', () => {
  const A = [{ id: 'a', strength: 50 }], B = [{ id: 'b', strength: 50 }];
  const close = L.strengthChanges(A, B, 21, 19);
  const big = L.strengthChanges(A, B, 21, 5);
  assert.equal(close.changes.a, 0.2);
  assert.equal(close.changes.b, -0.2);
  assert.equal(big.changes.a, 1.6);
  assert.equal(big.changes.b, -1.6);
  assert.equal(big.upset, false);
});

test('strength: upset bonus and penalty when the weaker pair wins', () => {
  const strong = [{ id: 's1', strength: 60 }, { id: 's2', strength: 60 }];
  const weak = [{ id: 'w1', strength: 50 }, { id: 'w2', strength: 50 }];
  const r = L.strengthChanges(strong, weak, 18, 21);
  assert.equal(r.winner, 'B');
  assert.equal(r.upset, true);
  assert.equal(r.changes.w1, 0.35); // 3 * 0.1 + 0.05
  assert.equal(r.changes.s1, -0.35);
});

test('strength: no bonus when the stronger pair wins', () => {
  const strong = [{ id: 's1', strength: 60 }, { id: 's2', strength: 60 }];
  const weak = [{ id: 'w1', strength: 50 }, { id: 'w2', strength: 50 }];
  const r = L.strengthChanges(strong, weak, 21, 18);
  assert.equal(r.upset, false);
  assert.equal(r.changes.s1, 0.3);
  assert.equal(r.changes.w1, -0.3);
});

test('strength: settings are respected and ties rejected', () => {
  const A = [{ id: 'a', strength: 50 }], B = [{ id: 'b', strength: 50 }];
  assert.equal(L.strengthChanges(A, B, 21, 11, { pointsPerScoreDiff: 0.5 }).changes.a, 5);
  assert.throws(() => L.strengthChanges(A, B, 21, 21));
});

test('simulated session: games stay even across players', () => {
  // 13 players, 3 courts, play 30 rounds where one court frees up at a time.
  const roster = [];
  for (let i = 0; i < 13; i++) roster.push(player({ strength: 35 + i * 3, gender: i % 3 ? 'M' : 'F', playType: PT.CROSS_DOUBLES }));
  const played = Object.fromEntries(roster.map((p) => [p.id, 0]));
  const onCourt = [];
  for (let minute = 0; minute < 180; minute += 5) {
    // the oldest game finishes
    if (onCourt.length === 3) onCourt.shift();
    const busy = new Set(onCourt.flat());
    const waiting = roster.filter((p) => !busy.has(p.id))
      .map((p) => Object.assign({}, p, { gamesPlayed: played[p.id], availableMinutes: minute + 1 }));
    const g = L.pickNextGame(waiting);
    const four = g.teamA.concat(g.teamB).map((p) => p.id);
    four.forEach((id) => played[id]++);
    onCourt.push(four);
  }
  const counts = Object.values(played);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, 'games per player: ' + counts.join(','));
});

test('"All" is the default and first play type', () => {
  assert.equal(L.DEFAULT_PLAY_TYPE, 'All');
  assert.equal(L.PLAY_TYPE_LIST[0], 'All');
});

test('"All" players get doubles when four can play, with any gender mix', () => {
  const ps = [
    player({ playType: PT.ALL, gender: 'M', strength: 60 }),
    player({ playType: PT.ALL, gender: 'F', strength: 55 }),
    player({ playType: PT.ALL, gender: 'M', strength: 45 }),
    player({ playType: PT.ALL, gender: 'F', strength: 40 })
  ];
  const g = L.pickNextGame(ps);
  assert.equal(g.teamA.length, 2);
  assert.equal(g.relaxed, false);
  assert.equal(g.imbalance, 0); // 60+40 vs 55+45
});

test('"All" players get singles when only two are waiting', () => {
  const g = L.pickNextGame([player({ playType: PT.ALL, gender: 'M' }), player({ playType: PT.ALL, gender: 'F' })]);
  assert.equal(g.teamA.length, 1);
  assert.equal(g.relaxed, false);
});

test('"All" players fill in for singles and doubles players', () => {
  const singlesFan = player({ playType: PT.SINGLES, gender: 'F', gamesPlayed: 0 });
  const flexible = player({ playType: PT.ALL, gender: 'F', gamesPlayed: 1 });
  const g = L.pickNextGame([singlesFan, flexible]);
  assert.equal(g.teamA.length, 1);
  assert.equal(g.relaxed, false);

  const mixed = [
    player({ playType: PT.MIXED_DOUBLES, gender: 'M', strength: 50 }),
    player({ playType: PT.MIXED_DOUBLES, gender: 'F', strength: 50 }),
    player({ playType: PT.ALL, gender: 'M', strength: 50 }),
    player({ playType: PT.ALL, gender: 'F', strength: 50 })
  ];
  const g2 = L.pickNextGame(mixed);
  assert.equal(g2.type, PT.MIXED_DOUBLES);
  assert.equal(g2.relaxed, false);
});

test('"All" players still respect the others\' gender rules', () => {
  // Three men who want Level Doubles and one woman who plays anything:
  // the only game is relaxed, because the men want all-male doubles.
  const ps = [
    player({ playType: PT.LEVEL_DOUBLES, gender: 'M' }), player({ playType: PT.LEVEL_DOUBLES, gender: 'M' }),
    player({ playType: PT.LEVEL_DOUBLES, gender: 'M' }), player({ playType: PT.ALL, gender: 'F' })
  ];
  assert.equal(L.pickNextGame(ps).relaxed, true);
});

// Six equally-owed players: A goes first (waited longest). A, B, C, G are
// around 66-70; D and E are around 40.
function levelSquad(prefs) {
  const mk = (key, strength, idle) => player({ name: key, strength, idleMinutes: idle, playType: PT.ALL, gamePreference: prefs[key] || 'Balanced' });
  return [mk('A', 70, 30), mk('B', 68, 1), mk('C', 67, 1), mk('G', 66, 1), mk('D', 42, 1), mk('E', 40, 1)];
}
const names = (g) => g.teamA.concat(g.teamB).map((p) => p.name).sort().join('');

test('Balanced players are kept with players of a similar level', () => {
  // 70+40 vs 68+42 would be perfectly even, but mixes levels; A, B, C, G is 1 point apart.
  assert.equal(names(L.pickNextGame(levelSquad({}))), 'ABCG');
});

test('Social stronger players may play with weaker players', () => {
  assert.equal(names(L.pickNextGame(levelSquad({ A: 'Social', B: 'Social' }))), 'ABDE');
});

test('Competitive weaker players may play with stronger players', () => {
  assert.equal(names(L.pickNextGame(levelSquad({ D: 'Competitive', E: 'Competitive' }))), 'ABDE');
});

test('one Social player alone does not force a mixed-level game on Balanced players', () => {
  assert.equal(names(L.pickNextGame(levelSquad({ A: 'Social' }))), 'ABCG');
});

test('players without a game preference count as Balanced', () => {
  assert.equal(L.DEFAULT_GAME_PREFERENCE, 'Balanced');
  const squad = levelSquad({}).map((p) => { const q = Object.assign({}, p); delete q.gamePreference; return q; });
  assert.equal(names(L.pickNextGame(squad)), 'ABCG');
});
