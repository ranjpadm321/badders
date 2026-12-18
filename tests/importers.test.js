// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../js/importers.js');

test('parseCsv handles quotes, separators and a BOM', () => {
  assert.deepEqual(I.parseCsv('\uFEFFName,Gender\r\n"Smith, Jo",F\r\n"Say ""hi""",M\n'),
    [['Name', 'Gender'], ['Smith, Jo', 'F'], ['Say "hi"', 'M']]);
  assert.deepEqual(I.parseCsv('Name;Gender;Strength\nAl;M;55,5'), [['Name', 'Gender', 'Strength'], ['Al', 'M', '55,5']]);
  assert.deepEqual(I.parseCsv('Name\tGender\nAl\tM'), [['Name', 'Gender'], ['Al', 'M']]);
});

test('the template imports cleanly', () => {
  const r = I.rowsToPlayers(I.parseCsv(I.templateCsv()));
  assert.equal(r.errors.length, 0);
  assert.equal(r.players.length, 5);
  const ivan = r.players.find((p) => p.name === 'Ivan Novak');
  assert.equal(ivan.strength, 50, 'blank strength defaults to 50');
  assert.equal(ivan.gender, 'M');
  assert.equal(ivan.playType, 'Singles');
  assert.equal(r.players[0].partnerName, 'Hana Kim');
});

test('headings are matched loosely and play type defaults to All', () => {
  const r = I.rowsToPlayers([['player name', 'SEX', 'points'], ['Al', 'male', '61.5']]);
  assert.deepEqual(r.players[0], { row: 2, name: 'Al', strength: 61.5, gender: 'M', playType: 'All', gamePreference: 'Balanced', partnerName: '' });
});

test('bad rows are reported and skipped, good rows kept', () => {
  const r = I.rowsToPlayers([
    ['Name', 'Strength', 'Gender', 'Preferred Partner', 'Play Type'],
    ['Al', '50', 'M', '', 'mixed doubles'],
    ['', '50', 'M', '', ''],
    ['Bo', 'strong', 'F', '', ''],
    ['Cy', '50', 'X', '', ''],
    ['Di', '50', 'F', '', 'Triples'],
    ['al', '40', 'M', '', ''],
    ['', '', '', '', '']
  ]);
  assert.deepEqual(r.players.map((p) => p.name), ['Al']);
  assert.equal(r.players[0].playType, 'Mixed Doubles');
  assert.deepEqual(r.errors.map((e) => e.row), [3, 4, 5, 6, 7]);
});

test('missing required columns are reported', () => {
  assert.deepEqual(I.rowsToPlayers([['Name', 'Strength'], ['Al', '50']]).missingColumns, ['Gender']);
});

test('exported players re-import to the same values', () => {
  const players = [
    { id: 'a', name: 'Asha, "Ace"', strength: 62.5, gender: 'F', preferredPartnerId: 'b', playType: 'Mixed Doubles' },
    { id: 'b', name: 'Björn', strength: 48, gender: 'M', preferredPartnerId: null, playType: 'Singles' }
  ];
  const nameOf = (id) => players.find((p) => p.id === id).name;
  const rows = I.playersToRows(players, nameOf);
  assert.deepEqual(rows[0], I.COLUMNS);
  const back = I.rowsToPlayers(I.parseCsv(I.rowsToCsv(rows))).players;
  assert.deepEqual(back.map((p) => [p.name, p.strength, p.gender, p.partnerName, p.playType]), [
    ['Asha, "Ace"', 62.5, 'F', 'Björn', 'Mixed Doubles'],
    ['Björn', 48, 'M', '', 'Singles']
  ]);
});

test('xlsx export is a valid zip with the sheet inside', () => {
  const bytes = I.rowsToXlsx([I.COLUMNS, ['Al', 50, 'M', '', 'Singles']], 'My Club');
  assert.equal(bytes[0], 0x50); // "PK"
  assert.equal(bytes[1], 0x4b);
  const text = Buffer.from(bytes).toString('utf8');
  assert.match(text, /xl\/worksheets\/sheet1\.xml/);
  assert.match(text, /<t xml:space="preserve">Al<\/t>/);
  assert.match(text, /<v>50<\/v>/);
});

test('game preference column: optional, defaults to Balanced, tolerant of spelling', () => {
  const r = I.rowsToPlayers([
    ['Name', 'Gender', 'Game Preference'],
    ['A', 'M', 'social'], ['B', 'F', ''], ['C', 'M', 'Balenced'], ['D', 'F', 'COMPETITIVE'], ['E', 'M', 'Fierce']
  ]);
  assert.deepEqual(r.players.map((p) => p.gamePreference), ['Social', 'Balanced', 'Balanced', 'Competitive']);
  assert.equal(r.errors.length, 1);
  assert.equal(I.rowsToPlayers([['Name', 'Gender'], ['A', 'M']]).players[0].gamePreference, 'Balanced');
});

test('game preference survives export and re-import', () => {
  const rows = I.playersToRows([{ id: 'a', name: 'A', strength: 50, gender: 'M', playType: 'All', gamePreference: 'Social' }], () => '');
  assert.deepEqual(rows[0].slice(-1), ['Game Preference']);
  assert.equal(I.rowsToPlayers(I.parseCsv(I.rowsToCsv(rows))).players[0].gamePreference, 'Social');
});
