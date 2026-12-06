/** @OnlyCurrentDoc */
// ^ Limits this script to the one spreadsheet it is attached to (not your other sheets).

/**
 * Mock auction → Google Sheet backup (plan B if the database goes down).
 *
 * Setup (5 minutes, once):
 *   1. Make a new Google Sheet. Extensions → Apps Script. Delete what is there, paste this file.
 *   2. Project settings (gear) → Script properties → Add: SECRET = the same value as
 *      SHEETS_WEBHOOK_SECRET in Vercel (16+ random characters).
 *   3. Deploy → New deployment → type "Web app". Execute as: Me. Who has access: Anyone.
 *      Copy the web app URL (ends in /exec) into SHEETS_WEBHOOK_URL in Vercel. Redeploy the site.
 *   4. Admin → Settings → Backup → "Send to sheet now". The tabs appear and fill in.
 *
 * Tabs:
 *   Status  – revision, last update, player on the block.
 *   Sales   – every sale. Rows with Source "site" are rewritten on each update. Rows you
 *             type yourself (Source "manual") are kept, so the sheet is where you carry on
 *             if the site's database is down.
 *   Teams   – purse left, squad size and overseas count are FORMULAS over the Sales tab,
 *             so they stay right while you add sales by hand.
 *   Players – the pool. "In sheet" shows SOLD for players sold on the Sales tab (also by hand).
 *
 * Back online: Admin → Settings → Backup → "Import sales typed by hand", paste the manual rows
 * (Player, Team, Price). Once imported they are site sales and the manual rows drop out here.
 */

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var secret = PropertiesService.getScriptProperties().getProperty("SECRET");
    if (!secret || body.secret !== secret) return reply({ ok: false, error: "Wrong or missing SECRET in Script properties." });
    lock.waitLock(25000);
    var props = PropertiesService.getDocumentProperties();
    var have = Number(props.getProperty("revision") || -1);
    if (typeof body.revision !== "number") return reply({ ok: false, error: "No revision." });
    if (body.revision < have) return reply({ ok: true, skipped: true, revision: have });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    writeSales(ss, body);
    writeTeams(ss, body);
    writePlayers(ss, body);
    writeStatus(ss, body);
    props.setProperty("revision", String(body.revision));
    return reply({ ok: true, revision: body.revision });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function doGet() {
  return reply({ ok: true, hello: "Mock auction backup is ready. The site posts here." });
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function tab(ss, name, header) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  sh.setFrozenRows(1);
  return sh;
}

function writeRows(sh, rows, width) {
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, Math.max(width, sh.getLastColumn())).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, width).setValues(rows);
}

var SALES_HEADER = ["#", "Time", "Player", "Team", "Price (L)", "Price", "Overseas", "Source"];

function writeSales(ss, b) {
  var sh = tab(ss, "Sales", SALES_HEADER);
  var site = b.sales.map(function (x) {
    return [x.n, x.at, x.player, x.team, x.price, x.priceText, x.overseas, "site"];
  });
  var sold = {};
  b.sales.forEach(function (x) { sold[String(x.player).toLowerCase()] = true; });
  // Keep rows typed by hand (anything not marked "site") unless the site now has that sale.
  var manual = [];
  var last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, SALES_HEADER.length).getValues().forEach(function (r) {
      if (!r[2] || r[7] === "site") return;
      if (sold[String(r[2]).toLowerCase()]) return;
      r[7] = r[7] || "manual";
      manual.push(r);
    });
  }
  writeRows(sh, site.concat(manual), SALES_HEADER.length);
  if (manual.length) sh.getRange(2 + site.length, 1, manual.length, SALES_HEADER.length).setBackground("#fff3cd");
  if (site.length) sh.getRange(2, 1, site.length, SALES_HEADER.length).setBackground(null);
}

function writeTeams(ss, b) {
  var header = ["Team", "Name", "Purse (L)", "Retained", "Retained OS", "Spent (L)", "Left (L)", "Squad", "Overseas"];
  var sh = tab(ss, "Teams", header);
  var rows = b.teams.map(function (t, i) {
    var r = i + 2;
    return [
      t.team, t.name, t.purse, t.retainedCount, t.retainedOverseas,
      "=SUMIF(Sales!D:D,A" + r + ",Sales!E:E)",
      "=C" + r + "-F" + r,
      "=D" + r + "+COUNTIF(Sales!D:D,A" + r + ")",
      "=E" + r + "+COUNTIFS(Sales!D:D,A" + r + ",Sales!G:G,\"Y\")",
    ];
  });
  writeRows(sh, rows, header.length);
}

function writePlayers(ss, b) {
  var header = ["Sr", "Name", "Country", "Role", "Base (L)", "Overseas", "Set", "Status (site)", "Team", "Price (L)", "In sheet"];
  var sh = tab(ss, "Players", header);
  var rows = b.players.map(function (p, i) {
    var r = i + 2;
    return [p.sr, p.name, p.country, p.role, p.base, p.overseas, p.set, p.status, p.team, p.price, "=IF(COUNTIF(Sales!C:C,B" + r + ")>0,\"SOLD\",\"\")"];
  });
  writeRows(sh, rows, header.length);
}

function writeStatus(ss, b) {
  var sh = ss.getSheetByName("Status") || ss.insertSheet("Status", 0);
  sh.clearContents();
  var lot = b.lot;
  sh.getRange(1, 1, 9, 2).setValues([
    ["Auction", b.title],
    ["Phase", b.phase],
    ["Revision", b.revision],
    ["Last update from the site", b.at],
    ["On the block", lot ? lot.player : "—"],
    ["Current bid (L)", lot ? lot.bid || "" : ""],
    ["Leader", lot ? lot.leader : ""],
    ["", ""],
    ["If the site is down", "Carry on here: add each sale on the Sales tab (Player, Team code, Price in lakhs, Overseas Y). Teams update by formula. When the site is back: Admin → Settings → Backup → Import sales typed by hand."],
  ]);
  sh.getRange(1, 1, 9, 1).setFontWeight("bold");
  sh.setColumnWidth(1, 220);
  sh.setColumnWidth(2, 520);
}
