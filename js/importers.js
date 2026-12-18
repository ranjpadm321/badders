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

  var COLUMNS = ['Name', 'Strength', 'Gender', 'Preferred Partner', 'Play Type', 'Game Preference'];

  var TEMPLATE_ROWS = [
    COLUMNS,
    ['Asha Patel', '62', 'F', 'Hana Kim', 'Level Doubles', 'Competitive'],
    ['Ben Carter', '48', 'M', '', 'All', 'Balanced'],
    ['Hana Kim', '58', 'F', 'Asha Patel', 'Level Doubles', 'Balanced'],
    ['Ivan Novak', '', 'Male', '', 'Singles', ''],
    ['Jo Evans', '44', 'Female', '', 'Cross Doubles', 'Social']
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
    playType: ['play type', 'playtype', 'type', 'game type'],
    gamePreference: ['game preference', 'gamepreference', 'preference', 'game pref']
  };

  function parseGender(v) {
    var s = norm(v);
    if (s === 'm' || s === 'male' || s === 'man' || s === 'men') return 'M';
    if (s === 'f' || s === 'female' || s === 'woman' || s === 'women') return 'F';
    return null;
  }

  function parseGamePreference(v) {
    var s = norm(v);
    if (!s) return Logic.DEFAULT_GAME_PREFERENCE;
    if (/^soc/.test(s)) return Logic.GAME_PREFERENCES.SOCIAL;
    if (/^bal/.test(s)) return Logic.GAME_PREFERENCES.BALANCED; // also catches "balenced"
    if (/^comp/.test(s)) return Logic.GAME_PREFERENCES.COMPETITIVE;
    return null;
  }

  function parsePlayType(v) {
    var s = norm(v).replace(/s$/, ''); // "singles" -> "single", "doubles" -> "double"
    if (!s) return Logic.DEFAULT_PLAY_TYPE;
    for (var i = 0; i < Logic.PLAY_TYPE_LIST.length; i++) {
      if (norm(Logic.PLAY_TYPE_LIST[i]).replace(/s$/, '') === s) return Logic.PLAY_TYPE_LIST[i];
    }
    return null;
  }

  /**
   * Turn spreadsheet rows (first row = headings) into player records.
   * Returns { players: [...], errors: [{ row, message }], missingColumns: [...] }.
   * Each player: { row, name, strength, gender, playType, gamePreference, partnerName }.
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

      var gamePreference = parseGamePreference(cell('gamePreference'));
      if (!gamePreference) {
        return result.errors.push({ row: rowNum, message: name + ': game preference "' + cell('gamePreference') + '" should be one of ' + Logic.GAME_PREFERENCE_LIST.join(', ') + '.' });
      }

      seen[name.toLowerCase()] = true;
      result.players.push({
        row: rowNum,
        name: name,
        strength: Logic.round2(strength),
        gender: gender,
        playType: playType,
        gamePreference: gamePreference,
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

  // ---------------------------------------------------------------------------
  // Export: players -> rows -> CSV or Excel (.xlsx)
  // ---------------------------------------------------------------------------

  /**
   * Turn players into rows with the same headings as the import template,
   * so an exported file can be edited and imported again.
   * players: [{ name, strength, gender, preferredPartnerId, playType }]
   * nameOf: function (playerId) -> partner's name or ''
   */
  function playersToRows(players, nameOf) {
    return [COLUMNS].concat(players.map(function (p) {
      return [p.name, p.strength, p.gender, p.preferredPartnerId ? (nameOf(p.preferredPartnerId) || '') : '', p.playType,
        p.gamePreference || Logic.DEFAULT_GAME_PREFERENCE];
    }));
  }

  function rowsToCsv(rows) {
    // The BOM makes Excel open the file as UTF-8, so accented names survive.
    return '\uFEFF' + rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
  }

  var CRC_TABLE = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /** Build an uncompressed zip from { path: string } entries. */
  function buildZip(entries) {
    var enc = new TextEncoder();
    var locals = [], centrals = [], offset = 0;
    Object.keys(entries).forEach(function (path) {
      var name = enc.encode(path);
      var data = enc.encode(entries[path]);
      var crc = crc32(data);
      var local = new Uint8Array(30 + name.length + data.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 names
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      local.set(name, 30);
      local.set(data, 30 + name.length);

      var central = new Uint8Array(46 + name.length);
      var cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      central.set(name, 46);

      locals.push(local);
      centrals.push(central);
      offset += local.length;
    });
    var centralSize = centrals.reduce(function (t, c) { return t + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, centrals.length, true);
    ev.setUint16(10, centrals.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    var out = new Uint8Array(offset + centralSize + 22);
    var pos = 0;
    locals.concat(centrals, [end]).forEach(function (part) { out.set(part, pos); pos += part.length; });
    return out;
  }

  function xmlEscape(v) {
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }

  function colLetter(i) {
    var s = '';
    for (i = i + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  /** Build a one-sheet .xlsx file from rows. The first row is shown in bold. */
  function rowsToXlsx(rows, sheetName) {
    sheetName = xmlEscape(String(sheetName || 'Players').replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31));
    var sheetRows = rows.map(function (r, ri) {
      return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
        var ref = colLetter(ci) + (ri + 1);
        var style = ri === 0 ? ' s="1"' : '';
        if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + style + '><v>' + v + '</v></c>';
        if (v == null || v === '') return '';
        return '<c r="' + ref + '"' + style + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(v) + '</t></is></c>';
      }).join('') + '</row>';
    }).join('');
    var widths = [22, 10, 9, 22, 16, 18];
    var cols = '<cols>' + widths.map(function (w, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
    }).join('') + '</cols>';
    var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    var NS = 'http://schemas.openxmlformats.org/';
    return buildZip({
      '[Content_Types].xml': X + '<Types xmlns="' + NS + 'package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
      '_rels/.rels': X + '<Relationships xmlns="' + NS + 'package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + NS + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
      'xl/workbook.xml': X + '<workbook xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + NS + 'officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + sheetName + '" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': X + '<Relationships xmlns="' + NS + 'package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + NS + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="' + NS + 'officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>',
      'xl/styles.xml': X + '<styleSheet xmlns="' + NS + 'spreadsheetml/2006/main">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>',
      'xl/worksheets/sheet1.xml': X + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main">' + cols +
        '<sheetData>' + sheetRows + '</sheetData></worksheet>'
    });
  }

  return {
    COLUMNS: COLUMNS,
    playersToRows: playersToRows,
    rowsToCsv: rowsToCsv,
    rowsToXlsx: rowsToXlsx,
    parseCsv: parseCsv,
    templateCsv: templateCsv,
    rowsToPlayers: rowsToPlayers,
    readXlsx: readXlsx,
    readFileRows: readFileRows
  };
});
