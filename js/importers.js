/*
 * Bulk player import from CSV or Excel (.xlsx) files.
 *
 * - parseCsv / rowsToPlayers are plain functions (unit tested in Node).
 * - readXlsx reads the first sheet of an .xlsx file in the browser without any
 *   extra library: an .xlsx file is a zip of XML files, so we unzip it with the
 *   browser's built-in DecompressionStream and read the XML with DOMParser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./logic.js'));
  } else {
    root.BaddersImport = factory(root.BaddersLogic);
  }
})(typeof self !== 'undefined' ? self : this, function (Logic) {
  'use strict';

  var COLUMNS = ['Name', 'Strength', 'Gender', 'Preferred Partner', 'Play Type'];

  var TEMPLATE_ROWS = [
    COLUMNS,
    ['Asha Patel', '62', 'F', 'Hana Kim', 'Level Doubles'],
    ['Ben Carter', '48', 'M', '', 'Mixed Doubles'],
    ['Hana Kim', '58', 'F', 'Asha Patel', 'Level Doubles'],
    ['Ivan Novak', '', 'Male', '', 'Singles'],
    ['Jo Evans', '44', 'Female', '', 'Cross Doubles']
  ];

  // ---------------------------------------------------------------------------
  // CSV
  // ---------------------------------------------------------------------------

  /** Parse CSV text into rows of strings. Handles quotes, and comma, semicolon or tab separators. */
  function parseCsv(text) {
    text = String(text).replace(/^\uFEFF/, '');
    var firstLine = text.split(/\r?\n/)[0] || '';
    var counts = { ',': 0, ';': 0, '\t': 0 };
    for (var i = 0; i < firstLine.length; i++) if (counts[firstLine[i]] != null) counts[firstLine[i]]++;
    var sep = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];

    var rows = [], row = [], field = '', inQuotes = false;
    for (var j = 0; j < text.length; j++) {
      var ch = text[j];
      if (inQuotes) {
        if (ch === '"') {
          if (text[j + 1] === '"') { field += '"'; j++; } else inQuotes = false;
        } else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === sep) {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[j + 1] === '\n') j++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function csvEscape(v) {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  function templateCsv() {
    return TEMPLATE_ROWS.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
  }

  // ---------------------------------------------------------------------------
  // Rows -> players
  // ---------------------------------------------------------------------------

  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/[\s_\-]+/g, ' '); }

  var HEADER_ALIASES = {
    name: ['name', 'player', 'player name', 'full name'],
    strength: ['strength', 'strength in points', 'points', 'rating', 'level'],
    gender: ['gender', 'sex'],
    partner: ['preferred partner', 'partner', 'preferred partner name'],
    playType: ['play type', 'playtype', 'type', 'game type']
  };

  function parseGender(v) {
    var s = norm(v);
    if (s === 'm' || s === 'male' || s === 'man' || s === 'men') return 'M';
    if (s === 'f' || s === 'female' || s === 'woman' || s === 'women') return 'F';
    return null;
  }

  function parsePlayType(v) {
    var s = norm(v).replace(/s$/, ''); // "singles" -> "single", "doubles" -> "double"
    if (!s) return Logic.PLAY_TYPES.LEVEL_DOUBLES;
    for (var i = 0; i < Logic.PLAY_TYPE_LIST.length; i++) {
      if (norm(Logic.PLAY_TYPE_LIST[i]).replace(/s$/, '') === s) return Logic.PLAY_TYPE_LIST[i];
    }
    return null;
  }

  /**
   * Turn spreadsheet rows (first row = headings) into player records.
   * Returns { players: [...], errors: [{ row, message }], missingColumns: [...] }.
   * Each player: { row, name, strength, gender, playType, partnerName }.
   */
  function rowsToPlayers(rows) {
    var result = { players: [], errors: [], missingColumns: [] };
    rows = (rows || []).filter(function (r) { return r && r.some(function (c) { return String(c == null ? '' : c).trim() !== ''; }); });
    if (!rows.length) {
      result.errors.push({ row: 0, message: 'The file is empty.' });
      return result;
    }

    var header = rows[0].map(norm);
    var col = {};
    Object.keys(HEADER_ALIASES).forEach(function (key) {
      col[key] = header.findIndex(function (h) { return HEADER_ALIASES[key].indexOf(h) >= 0; });
    });
    ['name', 'gender'].forEach(function (key) {
      if (col[key] < 0) result.missingColumns.push(key === 'name' ? 'Name' : 'Gender');
    });
    if (result.missingColumns.length) return result;

    var seen = {};
    rows.slice(1).forEach(function (r, i) {
      var rowNum = i + 2; // spreadsheet row number, counting the heading row as 1
      var cell = function (key) { return col[key] >= 0 ? String(r[col[key]] == null ? '' : r[col[key]]).trim() : ''; };
      var name = cell('name');
      if (!name) return result.errors.push({ row: rowNum, message: 'Name is empty.' });
      if (seen[name.toLowerCase()]) return result.errors.push({ row: rowNum, message: name + ' appears more than once in the file.' });

      var strengthText = cell('strength');
      var strength = strengthText === '' ? 50 : Number(strengthText.replace(',', '.'));
      if (!(strength > 0)) return result.errors.push({ row: rowNum, message: name + ': strength "' + strengthText + '" is not a number above 0.' });

      var gender = parseGender(cell('gender'));
      if (!gender) return result.errors.push({ row: rowNum, message: name + ': gender "' + cell('gender') + '" should be M or F.' });

      var playType = parsePlayType(cell('playType'));
      if (!playType) {
        return result.errors.push({ row: rowNum, message: name + ': play type "' + cell('playType') + '" should be one of ' + Logic.PLAY_TYPE_LIST.join(', ') + '.' });
      }

      seen[name.toLowerCase()] = true;
      result.players.push({
        row: rowNum,
        name: name,
        strength: Logic.round2(strength),
        gender: gender,
        playType: playType,
        partnerName: cell('partner')
      });
    });
    return result;
  }

  // ---------------------------------------------------------------------------
  // Excel (.xlsx) reading, browser only
  // ---------------------------------------------------------------------------

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot read Excel files. Save the sheet as CSV and import that instead.');
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Read the files inside a zip. Returns { path: async () => Uint8Array }. */
  function readZip(buf) {
    var view = new DataView(buf);
    var bytes = new Uint8Array(buf);
    var eocd = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('That file is not an Excel .xlsx file. (Older .xls files are not supported: save as .xlsx or CSV.)');
    var count = view.getUint16(eocd + 10, true);
    var offset = view.getUint32(eocd + 16, true);
    var files = {};
    var decoder = new TextDecoder();
    for (var n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      var method = view.getUint16(offset + 10, true);
      var compSize = view.getUint32(offset + 20, true);
      var nameLen = view.getUint16(offset + 28, true);
      var extraLen = view.getUint16(offset + 30, true);
      var commentLen = view.getUint16(offset + 32, true);
      var localOffset = view.getUint32(offset + 42, true);
      var name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
      (function (method, compSize, localOffset) {
        files[name] = function () {
          var lNameLen = view.getUint16(localOffset + 26, true);
          var lExtraLen = view.getUint16(localOffset + 28, true);
          var start = localOffset + 30 + lNameLen + lExtraLen;
          var data = bytes.subarray(start, start + compSize);
          if (method === 0) return Promise.resolve(data);
          if (method === 8) return inflateRaw(data);
          return Promise.reject(new Error('Unsupported compression in Excel file.'));
        };
      })(method, compSize, localOffset);
      offset += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  async function readXml(files, path) {
    if (!files[path]) return null;
    var text = new TextDecoder().decode(await files[path]());
    return new DOMParser().parseFromString(text, 'application/xml');
  }

  function byTag(node, tag) {
    return Array.prototype.slice.call(node.getElementsByTagNameNS('*', tag));
  }

  function colIndex(ref) {
    var letters = (ref.match(/^[A-Z]+/) || ['A'])[0];
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }

  /** Read the first worksheet of an .xlsx file into rows of strings. */
  async function readXlsx(arrayBuffer) {
    var files = readZip(arrayBuffer);

    // Find the first sheet's file through the workbook and its relationships.
    var sheetPath = 'xl/worksheets/sheet1.xml';
    var wb = await readXml(files, 'xl/workbook.xml');
    var rels = await readXml(files, 'xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      var first = byTag(wb, 'sheet')[0];
      var rid = first && (first.getAttribute('r:id') ||
        first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      var rel = byTag(rels, 'Relationship').find(function (r) { return r.getAttribute('Id') === rid; });
      if (rel) {
        var target = rel.getAttribute('Target');
        sheetPath = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      }
    }

    var shared = [];
    var sst = await readXml(files, 'xl/sharedStrings.xml');
    if (sst) {
      shared = byTag(sst, 'si').map(function (si) {
        return byTag(si, 't').map(function (t) { return t.textContent; }).join('');
      });
    }

    var sheet = await readXml(files, sheetPath);
    if (!sheet) throw new Error('Could not find a worksheet in that Excel file.');
    var rows = [];
    byTag(sheet, 'row').forEach(function (rowEl, ri) {
      var rIndex = rowEl.getAttribute('r') ? parseInt(rowEl.getAttribute('r'), 10) - 1 : ri;
      var row = [];
      byTag(rowEl, 'c').forEach(function (c, ci) {
        var ref = c.getAttribute('r');
        var idx = ref ? colIndex(ref) : ci;
        var type = c.getAttribute('t');
        var v = byTag(c, 'v')[0];
        var value = '';
        if (type === 's') value = v ? (shared[parseInt(v.textContent, 10)] || '') : '';
        else if (type === 'inlineStr') value = byTag(c, 't').map(function (t) { return t.textContent; }).join('');
        else value = v ? v.textContent : '';
        row[idx] = value;
      });
      for (var k = 0; k < row.length; k++) if (row[k] == null) row[k] = '';
      rows[rIndex] = row;
    });
    for (var m = 0; m < rows.length; m++) if (!rows[m]) rows[m] = [];
    return rows;
  }

  /** Read a File chosen by the user into rows, whichever format it is. */
  async function readFileRows(file) {
    var name = (file.name || '').toLowerCase();
    if (/\.xls$/.test(name)) {
      throw new Error('Older .xls files are not supported. In Excel, use File → Save As and choose .xlsx or CSV.');
    }
    if (/\.xlsx$/.test(name)) return readXlsx(await file.arrayBuffer());
    return parseCsv(await file.text());
  }

  return {
    COLUMNS: COLUMNS,
    parseCsv: parseCsv,
    templateCsv: templateCsv,
    rowsToPlayers: rowsToPlayers,
    readXlsx: readXlsx,
    readFileRows: readFileRows
  };
});
