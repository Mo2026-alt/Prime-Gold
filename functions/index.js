"use strict";
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");
admin.initializeApp();
const db = admin.firestore();
const FV = admin.firestore.FieldValue;

const REGION = "europe-west1";
const ID_RE = /^[a-z0-9_]{1,30}$/;
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const mk = (pin) => { const salt = crypto.randomBytes(16).toString("hex"); return { salt, hash: hashPin(pin, salt) }; };
const chk = (pin, rec) => !!rec && same(hashPin(pin, rec.salt), rec.hash);
const validPin = (p) => typeof p === "string" && /^[0-9]{4,10}$/.test(p);

function nowBaghdad() {
  const d = new Date(Date.now() + 3 * 3600 * 1000), z = (n) => String(n).padStart(2, "0");
  return d.getUTCFullYear() + "-" + z(d.getUTCMonth() + 1) + "-" + z(d.getUTCDate()) + " " + z(d.getUTCHours()) + ":" + z(d.getUTCMinutes());
}

async function auth(pin) {
  if (!validPin(pin)) return null;
  const lockRef = db.doc("config/lock"), lock = (await lockRef.get()).data() || {};
  if (lock.until && lock.until > Date.now()) return { locked: true };
  const staff = (await db.doc("config/staff").get()).data() || {};
  let who = null;
  if (chk(pin, staff.owner)) who = { role: "owner" };
  else for (const id of Object.keys(staff.res || {})) if (chk(pin, staff.res[id])) { who = { role: "reseller", id }; break; }
  if (who) { if (lock.n) await lockRef.set({ n: 0, until: 0 }); return who; }
  const n = (lock.n || 0) + 1;
  await lockRef.set({ n: n >= 8 ? 0 : n, until: n >= 8 ? Date.now() + 10 * 60 * 1000 : 0 });
  return null;
}

async function push(topic, body) {
  try {
    await admin.messaging().send({
      topic, notification: { title: "Prime Gold", body },
      android: { priority: "high", notification: { channelId: "pg_alerts" } },
    });
    return true;
  } catch (e) { console.error("push failed", e.message); return false; }
}

const handlers = {
  async state() {
    const st = (await db.doc("state/main").get()).data() || {};
    const al = await db.collection("alerts").orderBy("id", "desc").limit(40).get();
    const staff = (await db.doc("config/staff").get()).data() || {};
    return { code: 200, body: {
      status: st.status || "ok", smAr: st.smAr || "", smEn: st.smEn || "", areas: st.areas || {}, news: st.news || [],
      alerts: al.docs.map((d) => d.data()), hasOwner: !!staff.owner,
    } };
  },
  async init(b) {
    const staff = (await db.doc("config/staff").get()).data() || {};
    if (staff.owner) return { code: 409, body: { error: "already set" } };
    if (!validPin(b.pin) || b.pin.length < 6) return { code: 400, body: { error: "PIN must be 6-10 digits" } };
    await db.doc("config/staff").set({ owner: mk(b.pin), res: {} }, { merge: true });
    return { code: 200, body: { ok: true } };
  },
  async whoami(b) {
    const w = await auth(b.pin);
    if (!w) return { code: 401, body: { error: "wrong PIN" } };
    if (w.locked) return { code: 429, body: { error: "locked, try later" } };
    return { code: 200, body: w };
  },
  async setpin(b) {
    const w = await auth(b.pin);
    if (!w || w.locked || w.role !== "owner") return { code: 403, body: { error: "owner only" } };
    if (!validPin(b.newPin)) return { code: 400, body: { error: "PIN must be 4-10 digits" } };
    if (b.id !== "owner" && !ID_RE.test(b.id || "")) return { code: 400, body: { error: "bad id" } };
    const ref = db.doc("config/staff"), staff = (await ref.get()).data() || {};
    for (const [k, rec] of Object.entries({ owner: staff.owner, ...(staff.res || {}) })) if (k !== b.id && chk(b.newPin, rec)) return { code: 400, body: { error: "PIN already used by someone else" } };
    if (b.id === "owner") await ref.set({ owner: mk(b.newPin) }, { merge: true });
    else await ref.set({ res: { [b.id]: mk(b.newPin) } }, { merge: true });
    return { code: 200, body: { ok: true } };
  },
  async post(b) {
    const w = await auth(b.pin);
    if (!w) return { code: 401, body: { error: "wrong PIN" } };
    if (w.locked) return { code: 429, body: { error: "locked, try later" } };
    let area = typeof b.area === "string" ? b.area : "";
    const kind = b.kind, STATUS = ["ok", "warn", "bad"], KINDS = STATUS.concat(["offer", "info"]);
    if (!KINDS.includes(kind)) return { code: 400, body: { error: "bad kind" } };
    if (w.role === "reseller") area = w.id;
    else if (area && area !== "resellers" && !ID_RE.test(area)) return { code: 400, body: { error: "bad area" } };
    if (STATUS.includes(kind) && area === "resellers") return { code: 400, body: { error: "status cannot target resellers" } };
    let ar = String(b.ar || "").trim().slice(0, 400), en = String(b.en || "").trim().slice(0, 400);
    if (!ar && !en) {
      if (kind !== "ok") return { code: 400, body: { error: "text required" } };
      ar = "الشبكة تعمل بشكل طبيعي"; en = "The network is running normally";
    }
    if (STATUS.includes(kind)) {
      const v = { status: kind, smAr: ar, smEn: en };
      if (area) await db.doc("state/main").set({ areas: { [area]: kind === "ok" && !b.ar && !b.en ? FV.delete() : v } }, { merge: true });
      else await db.doc("state/main").set(v, { merge: true });
    }
    const id = Date.now();
    await db.collection("alerts").doc(String(id)).set({ id, to: area || "all", type: STATUS.includes(kind) ? (kind === "ok" ? "info" : "fault") : kind, t: nowBaghdad(), ar, en, by: w.role === "owner" ? "owner" : w.id });
    let pushed = false;
    if (b.push !== false) pushed = await push(area === "" ? "all" : area === "resellers" ? "staff" : "res_" + area, ar || en);
    return { code: 200, body: { ok: true, pushed } };
  },
};

exports.api = functions.region(REGION).https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).send("");
  const route = (req.path || "/").replace(/^\/+|\/+$/g, "");
  const h = handlers[route];
  if (!h || (route === "state" ? req.method !== "GET" : req.method !== "POST")) return res.status(404).json({ error: "not found" });
  try {
    const out = await h(req.body && typeof req.body === "object" ? req.body : {});
    res.status(out.code).json(out.body);
  } catch (e) { console.error(e); res.status(500).json({ error: "server error" }); }
});

module.exports._handlers = handlers;
