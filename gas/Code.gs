/**
 * Prime Gold - free backend on Google Apps Script (no credit card).
 * Same API as the old Firebase Functions version: state, init, whoami, setpin, post.
 * Data is kept in Script Properties. Push notifications use a Firebase service account
 * stored in the Script Property SA_JSON (optional: without it, messages are saved but no push is sent).
 */
var PROJECT_ID = "prime-gold-44e56";
var ID_RE = /^[a-z0-9_]{1,30}$/;
var STATUS = ["ok", "warn", "bad"], KINDS = ["ok", "warn", "bad", "offer", "info"];

function P_() { return PropertiesService.getScriptProperties(); }
function get_(k, d) { var v = P_().getProperty(k); return v ? JSON.parse(v) : d; }
function set_(k, v) { P_().setProperty(k, JSON.stringify(v)); }

function hex_(bytes) { return bytes.map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function hash_(pin, salt) {
  var h = salt + ":" + pin;
  for (var i = 0; i < 300; i++) h = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt));
  return h;
}
function mk_(pin) { var salt = Utilities.getUuid(); return { salt: salt, hash: hash_(pin, salt) }; }
function chk_(pin, rec) { return !!rec && hash_(pin, rec.salt) === rec.hash; }
function validPin_(p) { return typeof p === "string" && /^[0-9]{4,10}$/.test(p); }
function now_() {
  var d = new Date(Date.now() + 3 * 3600 * 1000), z = function (n) { return ("0" + n).slice(-2); };
  return d.getUTCFullYear() + "-" + z(d.getUTCMonth() + 1) + "-" + z(d.getUTCDate()) + " " + z(d.getUTCHours()) + ":" + z(d.getUTCMinutes());
}

function auth_(pin) {
  if (!validPin_(pin)) return null;
  var lock = get_("lock", {});
  if (lock.until && lock.until > Date.now()) return { locked: true };
  var staff = get_("staff", {});
  var who = null;
  if (chk_(pin, staff.owner)) who = { role: "owner" };
  else { var res = staff.res || {}; for (var id in res) if (chk_(pin, res[id])) { who = { role: "reseller", id: id }; break; } }
  if (who) { if (lock.n) set_("lock", { n: 0, until: 0 }); return who; }
  var n = (lock.n || 0) + 1;
  set_("lock", { n: n >= 8 ? 0 : n, until: n >= 8 ? Date.now() + 10 * 60 * 1000 : 0 });
  return null;
}

function b64u_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ""); }
function readSa_(raw) {
  // tolerant reader: works even if the pasted JSON got line breaks or spaces mangled
  var em = /"client_email"\s*:\s*"([^"]+)"/.exec(raw), pk = /"private_key"\s*:\s*"([^"]*)"/.exec(raw);
  if (!em || !pk) throw new Error("SA_JSON is missing client_email or private_key");
  var key = pk[1].replace(/\\n/g, "\n").replace(/\r/g, "");
  key = key.replace(/-----BEGIN PRIVATE KEY-----\s*/, "-----BEGIN PRIVATE KEY-----\n").replace(/\s*-----END PRIVATE KEY-----/, "\n-----END PRIVATE KEY-----");
  var body = key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  key = "-----BEGIN PRIVATE KEY-----\n" + body.match(/.{1,64}/g).join("\n") + "\n-----END PRIVATE KEY-----\n";
  return { client_email: em[1], private_key: key };
}
function token_() {
  var c = CacheService.getScriptCache(), t = c.get("fcm_tok");
  if (t) return t;
  var raw = P_().getProperty("SA_JSON");
  if (!raw) return null;
  var sa = readSa_(raw), now = Math.floor(Date.now() / 1000);
  var head = b64u_(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  var claim = b64u_(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head + "." + claim, sa.private_key)).replace(/=+$/, "");
  var r = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", { method: "post", payload: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + sig }, muteHttpExceptions: true });
  var j = JSON.parse(r.getContentText());
  if (!j.access_token) return null;
  c.put("fcm_tok", j.access_token, 3000);
  return j.access_token;
}
var LAST_ERR = "";
function push_(topic, body) {
  LAST_ERR = "";
  try {
    var t = token_();
    if (!t) { LAST_ERR = P_().getProperty("SA_JSON") ? "could not get access token (check SA_JSON content)" : "SA_JSON property is missing"; return false; }
    var r = UrlFetchApp.fetch("https://fcm.googleapis.com/v1/projects/" + PROJECT_ID + "/messages:send", {
      method: "post", contentType: "application/json", headers: { Authorization: "Bearer " + t }, muteHttpExceptions: true,
      payload: JSON.stringify({ message: { topic: topic, notification: { title: "Prime Gold", body: body }, android: { priority: "high", notification: { channel_id: "pg_alerts" } } } })
    });
    if (r.getResponseCode() !== 200) LAST_ERR = "FCM " + r.getResponseCode() + ": " + r.getContentText().slice(0, 400);
    return r.getResponseCode() === 200;
  } catch (e) { LAST_ERR = "exception: " + e; return false; }
}

var handlers = {
  state: function () {
    var st = get_("state", {}), al = get_("alerts", []), staff = get_("staff", {});
    return { code: 200, body: { status: st.status || "ok", smAr: st.smAr || "", smEn: st.smEn || "", areas: st.areas || {}, news: st.news || [], alerts: al.slice(0, 40), hasOwner: !!staff.owner } };
  },
  init: function (b) {
    var staff = get_("staff", {});
    if (staff.owner) return { code: 409, body: { error: "already set" } };
    if (!validPin_(b.pin) || b.pin.length < 6) return { code: 400, body: { error: "PIN must be 6-10 digits" } };
    staff.owner = mk_(b.pin); staff.res = staff.res || {}; set_("staff", staff);
    return { code: 200, body: { ok: true } };
  },
  whoami: function (b) {
    var w = auth_(b.pin);
    if (!w) return { code: 401, body: { error: "wrong PIN" } };
    if (w.locked) return { code: 429, body: { error: "locked, try later" } };
    return { code: 200, body: w };
  },
  setpin: function (b) {
    var w = auth_(b.pin);
    if (!w || w.locked || w.role !== "owner") return { code: 403, body: { error: "owner only" } };
    if (!validPin_(b.newPin)) return { code: 400, body: { error: "PIN must be 4-10 digits" } };
    if (b.id !== "owner" && !ID_RE.test(b.id || "")) return { code: 400, body: { error: "bad id" } };
    var staff = get_("staff", {}), all = { owner: staff.owner }, res = staff.res || {};
    for (var k in res) all[k] = res[k];
    for (var k2 in all) if (k2 !== b.id && chk_(b.newPin, all[k2])) return { code: 400, body: { error: "PIN already used by someone else" } };
    if (b.id === "owner") staff.owner = mk_(b.newPin); else { staff.res = res; staff.res[b.id] = mk_(b.newPin); }
    set_("staff", staff);
    return { code: 200, body: { ok: true } };
  },
  post: function (b) {
    var w = auth_(b.pin);
    if (!w) return { code: 401, body: { error: "wrong PIN" } };
    if (w.locked) return { code: 429, body: { error: "locked, try later" } };
    var area = typeof b.area === "string" ? b.area : "", kind = b.kind;
    if (KINDS.indexOf(kind) < 0) return { code: 400, body: { error: "bad kind" } };
    if (w.role === "reseller") area = w.id;
    else if (area && area !== "resellers" && !ID_RE.test(area)) return { code: 400, body: { error: "bad area" } };
    var isStatus = STATUS.indexOf(kind) >= 0;
    if (isStatus && area === "resellers") return { code: 400, body: { error: "status cannot target resellers" } };
    var ar = String(b.ar || "").trim().slice(0, 400), en = String(b.en || "").trim().slice(0, 400);
    var blank = !ar && !en;
    if (blank) {
      if (kind !== "ok") return { code: 400, body: { error: "text required" } };
      ar = "الشبكة تعمل بشكل طبيعي"; en = "The network is running normally";
    }
    if (isStatus) {
      var st = get_("state", {});
      if (area) { st.areas = st.areas || {}; if (kind === "ok" && blank) delete st.areas[area]; else st.areas[area] = { status: kind, smAr: ar, smEn: en }; }
      else { st.status = kind; st.smAr = ar; st.smEn = en; }
      set_("state", st);
    }
    var id = Date.now(), al = get_("alerts", []);
    al.unshift({ id: id, to: area || "all", type: isStatus ? (kind === "ok" ? "info" : "fault") : kind, t: now_(), ar: ar, en: en, by: w.role === "owner" ? "owner" : w.id });
    set_("alerts", al.slice(0, 60));
    var pushed = false;
    if (b.push !== false) pushed = push_(area === "" ? "all" : area === "resellers" ? "staff" : "res_" + area, ar || en);
    return { code: 200, body: { ok: true, pushed: pushed, pushError: pushed ? "" : LAST_ERR } };
  }
};

function run_(route, body) {
  var h = handlers[route];
  if (!h) return { code: 404, body: { error: "not found" } };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return h(body || {}); } catch (e) { return { code: 500, body: { error: "server error" } }; } finally { lock.releaseLock(); }
}
function out_(o) {
  var body = o.body; body._code = o.code;
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
function doGet(e) { return out_(run_((e.parameter && e.parameter.r) || "state", {})); }
function doPost(e) {
  var b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) {}
  return out_(run_(e.parameter && e.parameter.r, b));
}

/** Run once from the editor to test push: Run > testPush */
function testPush() { var ok = push_("all", "Test from Prime Gold"); Logger.log("RESULT: " + ok + " | " + LAST_ERR); }
