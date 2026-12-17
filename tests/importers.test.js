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

test('headings are matched loosely and play type defaults to Level Doubles', () => {
  const r = I.rowsToPlayers([['player name', 'SEX', 'points'], ['Al', 'male', '61.5']]);
  assert.deepEqual(r.players[0], { row: 2, name: 'Al', strength: 61.5, gender: 'M', playType: 'Level Doubles', partnerName: '' });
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
