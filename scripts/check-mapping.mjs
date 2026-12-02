// Checks the backup mapping and the list-status rules. No network, no secrets.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mapDetection, mapRecord, mapSuspicious } from "./record-map.mjs";
import { buildStatements, heldNames } from "./remap-taxonomy.mjs";
import { archiveAsset, recordFrom } from "../worker/index.js";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WBRecords = require(join(root, "js/records.js"));
const WBJpeg = require(join(root, "js/jpegmark.js"));

let failed = 0;
function assert(cond, message) {
  if (!cond) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

const rawText = readFileSync(join(root, "data/observations.json"), "utf8");
const raw = JSON.parse(rawText);
const notes = JSON.parse(readFileSync(join(root, "data/notes.json"), "utf8"));
const mapped = raw.records.map(mapRecord);

assert(mapped.length === raw.records.length, "record count changed");
assert(Object.keys(notes).length === 0, "notes backup is not empty; migration must keep it");
assert("鸲".codePointAt(0) === 0x9e32, "鸲 code point");
assert("鹛".codePointAt(0) === 0x9e5b, "鹛 code point");
assert(rawText.includes("蓝额红尾鸲"), "backup is missing 蓝额红尾鸲");
assert(rawText.includes("红头穗鹛"), "backup is missing 红头穗鹛");
assert(!rawText.includes("蓝额红尾鸪"), "backup contains the wrong 鸪 character");
assert(!rawText.includes("红头穗鸳"), "backup contains the wrong 鸳 character");

const packBytes = Buffer.from(readFileSync(join(root, "data/pack.b64"), "utf8").replace(/\s+/g, ""), "base64");
const packText = gunzipSync(packBytes).toString("utf8");
assert(packText.includes("蓝额红尾鸲"), "checklist is missing 蓝额红尾鸲");
assert(packText.includes("红头穗鹛"), "checklist is missing 红头穗鹛");
assert(!packText.includes("蓝额红尾鸪"), "checklist contains the wrong 鸪 character");

const pack = JSON.parse(packText);
assert(pack.tax === "AviList v2026", "taxonomy label");
assert(pack.n === 11172 && pack.r.split("\n").filter(Boolean).length === 11172, "AviList species count");
assert(pack.o.length === 45 && pack.f.length === 250 && pack.g.length === 2379, "AviList ranks");
assert(Array.isArray(pack.mz) && pack.mz.length === 1 && pack.mz[0] === "Sakesphorus pulchellus", "blank Chinese name");
assert(!packText.includes("IOC"), "checklist still names IOC");
const speciesNames = new Set();
for (const line of pack.r.split("\n")) {
  if (!line) continue;
  const parts = line.split("\t");
  speciesNames.add(pack.g[Number(parts[5])] + " " + parts[0]);
}
assert(!speciesNames.has("Strix davidi"), "四川林鸮 is not an AviList species");
assert(!speciesNames.has("Garrulax owstoni"), "海南画眉 is not an AviList species");
const synTo = new Map();
for (const line of String(pack.sy || "").split("\n")) {
  if (!line) continue;
  const tab = line.indexOf("\t");
  const current = line.slice(0, tab);
  const older = line.slice(tab + 1);
  assert(speciesNames.has(current), "synonym target missing " + current);
  assert(!synTo.has(older), "synonym collision " + older);
  synTo.set(older, current);
}
assert(synTo.get("Emberiza siemsseni") === "Schoeniclus siemsseni", "蓝鹀 rename");
assert(synTo.get("Emberiza spodocephala") === "Schoeniclus spodocephalus", "灰头鹀 rename");
const remap = JSON.parse(readFileSync(join(root, "data/scientific-name-remap.json"), "utf8"));
const held = heldNames(remap);
const sql = buildStatements(remap);
assert(sql.includes("Schoeniclus siemsseni"), "remap sql siemsseni");
assert(sql.includes("Schoeniclus spodocephalus"), "remap sql spodocephala");
assert(!sql.includes("Anas carolinensis"), "lump must not be rewritten");
assert(!sql.includes("Strix davidi"), "subspecies rank must not be rewritten");
for (const record of mapped) {
  const name = record.scientificName;
  const resolved = speciesNames.has(name) ? name : synTo.get(name);
  assert(resolved && speciesNames.has(resolved), "observation does not resolve " + name);
  assert(!held.has(name), "observation is in the do-not-reassign list " + name);
}
const china = JSON.parse(readFileSync(join(root, "data/china-recordable-sci.json"), "utf8"));
assert(china.count === 1482 && china.scientificNames.length === 1482, "China filter count");
for (const name of china.scientificNames) assert(speciesNames.has(name), "China filter name is not AviList " + name);
const ranks = JSON.parse(readFileSync(join(root, "data/protection-ranks.json"), "utf8"));
assert(ranks.byScientificName["Platalea minor"].iucn === "VU" && ranks.byScientificName["Platalea minor"].cn === "I", "黑脸琵鹭");
assert(ranks.byScientificName["Strix uralensis"].cn === "II" && ranks.byScientificName["Strix uralensis"].iucn === "LC", "长尾林鸮 stays II");
assert(ranks.byScientificName["Garrulax canorus"].cn === "II", "画眉 stays II");
assert(!ranks.byScientificName["Strix davidi"] && !ranks.byScientificName["Garrulax owstoni"], "subspecies ranks omitted");
for (const name of Object.keys(ranks.byScientificName)) {
  assert(speciesNames.has(name), "rank is not an AviList species " + name);
  const rank = ranks.byScientificName[name];
  if (rank.iucn === "LC") assert(rank.cn === "I" || rank.cn === "II", "LC without national protection " + name);
}

assert(mapDetection("seen") === "seen", "seen");
assert(mapDetection("seen_heard") === "seen", "seen_heard must become 看到");
assert(mapDetection("heard_only") === "heard", "heard_only must become 听到");
assert(mapSuspicious({ tentative: true, confidence: "high" }) === true, "tentative true");
assert(mapSuspicious({ tentative: false, confidence: "medium-high" }) === false, "confidence must not imply 可疑");
assert(mapSuspicious({ confidence: "tentative" }) === false, "confidence string alone is not 可疑");

const suspiciousIds = mapped.filter((record) => record.suspicious).map((record) => record.id).sort();
assert(JSON.stringify(suspiciousIds) === JSON.stringify([
  "obs-2026-11-10-001",
  "obs-2026-11-11-007",
  "obs-2026-11-11-008",
]), "可疑 ids: " + suspiciousIds.join(", "));

for (const record of mapped) {
  const original = raw.records.find((item) => item.id === record.id);
  assert(record.suspicious === (original.tentative === true), "suspicious drift " + record.id);
  assert(record.detection === "seen" || record.detection === "heard", "detection " + record.id);
  assert(!("confidence" in record) || record.confidence == null, "public shape still has confidence " + record.id);
  const when = WBRecords.displayWhen(record);
  assert(when.time === "" || /^\d{2}:\d{2}$/.test(when.time), "time is not hour:minute " + record.id + " " + when.time);
  assert(!WBRecords.whenLine(record).includes("钟点未记"), "钟点未记 " + record.id);
  assert(!WBRecords.whenLine(record).includes("Asia/Shanghai"), "zone label " + record.id);
  assert(!WBRecords.phraseLine({ ...record }).includes("置信"), "置信 " + record.id);
  assert(!WBRecords.phraseLine(record).includes("看到+听到"), "看到+听到 " + record.id);
  assert(record.legacy.datetime === original.datetime, "legacy datetime dropped " + record.id);
  assert(record.legacy.confidence === original.confidence, "legacy confidence dropped " + record.id);
}

const dated = WBRecords.displayWhen({ datetime: "2026-11-11T14:37:06" });
assert(dated.date === "2026-11-11" && dated.time === "14:37", "seconds hidden");
const dateless = WBRecords.displayWhen({ datetime: "2026-11-11" });
assert(dateless.date === "2026-11-11" && dateless.time === "", "blank clock");
assert(WBRecords.phraseLine({ detection: "seen", suspicious: true, sex: "female" }) === "雌鸟 · 看到 · 可疑", "phrase");
assert(WBRecords.phraseLine({ detection: "heard", suspicious: true }) === "听到 · 可疑", "heard phrase");

const bySci = new Map();
for (const record of mapped) {
  if (!bySci.has(record.scientificName)) bySci.set(record.scientificName, []);
  bySci.get(record.scientificName).push(record);
}
const heardSpecies = [];
const seenSpecies = [];
for (const [sci, records] of bySci) {
  const status = WBRecords.statusForRecords(records);
  if (status === "heard") heardSpecies.push(sci);
  if (status === "seen") seenSpecies.push(sci);
}
assert(JSON.stringify(heardSpecies) === JSON.stringify(["Cyanoderma ruficeps"]), "仅听到 species " + heardSpecies.join(", "));
assert(seenSpecies.includes("Phoenicurus frontalis"), "蓝额红尾鸲 has a later 看到 record, so the species is 已发现");
assert(seenSpecies.includes("Struthio camelus"), "ostrich");
assert(seenSpecies.includes("Ploceus castaneiceps"), "Taveta weaver");
assert(seenSpecies.includes("Ploceus spekei"), "Speke weaver");
assert(WBRecords.statusForRecords(bySci.get("Phoenicurus frontalis").filter((record) => record.detection !== "seen")) === "heard", "deleting the last 看到 leaves 仅听到");
assert(WBRecords.statusForRecords([]) === "unseen", "no records is 未发现");
assert(WBRecords.statusForRecords([{ detection: "seen" }, { detection: "heard" }]) === "seen", "one 看到 is 已发现");

const frontalis = bySci.get("Phoenicurus frontalis");
assert(frontalis.some((record) => record.detection === "heard" && record.suspicious), "heard frontalis is 可疑");
assert(frontalis.some((record) => record.detection === "seen" && !record.suspicious), "later frontalis sighting is not 可疑");

assert(WBRecords.observationStamp({ datetime: "2026-11-11T14:37:06" }) === "2026-11-11T14:37:06", "stamp keeps the clock");
assert(WBRecords.observationStamp({ datetime: "2026-11-11" }) === "2026-11-11T00:00:00", "date-only stamp is midnight");
assert(WBRecords.observationStamp({ datetime: "not-a-date" }) === "", "bad stamp is blank");
assert(
  WBRecords.newestObservationKey([
    { datetime: "2026-11-11" },
    { datetime: "2026-11-11T14:37:06" },
    { datetime: "2026-10-01T23:59:00" },
  ]) === "2026-11-11T14:37:06",
  "newest stamp is the latest clock"
);
assert(WBRecords.newestObservationKey([]) === "", "no records have no newest date");
assert(WBRecords.newestObservationKey([{ datetime: "" }]) === "", "undated record is not a date");

const newestOrder = WBRecords.sortByNewestObservation(
  [
    { i: 2, sci: "none" },
    { i: 0, sci: "old" },
    { i: 4, sci: "tie-late" },
    { i: 3, sci: "tie-early" },
    { i: 1, sci: "new" },
  ],
  (sp) => ({
    none: [],
    old: [{ datetime: "2020-01-01" }],
    "tie-late": [{ datetime: "2026-01-02" }],
    "tie-early": [{ datetime: "2026-01-02T00:00:00" }],
    new: [{ datetime: "2024-01-01" }, { datetime: "2026-11-20T08:00:00" }],
  })[sp.sci]
);
assert(
  newestOrder.map((sp) => sp.sci).join(",") === "new,tie-early,tie-late,old,none",
  "newest observation first, ties keep taxonomic order, undated species last: " + newestOrder.map((sp) => sp.sci).join(",")
);

const shanghai = WBRecords.visibleRecords(mapped, { region: "上海" });
assert(shanghai.length > 0 && shanghai.every((record) => WBRecords.matchesRegion(record, "上海")), "上海 region");
assert(shanghai.every((record) => !String((record.location && record.location.place) || record.place || "").includes("肯尼亚")), "上海 hides Kenya");
const sichuan = WBRecords.visibleRecords(mapped, { region: " 四 川 " });
assert(sichuan.length > 0 && sichuan.every((record) => WBRecords.matchesRegion(record, "四川")), "四川 folds spaces");
assert(WBRecords.matchesRegion({ place: "四川唐家河" }, "唐家河"), "place substring");
assert(WBRecords.matchesRegion({ location: { province: "四川省", place: "石门子村" } }, "四川"), "province");
assert(!WBRecords.matchesRegion({ location: { note: "seen in Sichuan", place: "肯尼亚" }, place: "肯尼亚" }, "四川"), "notes are not a region");
assert(WBRecords.visibleRecords(mapped, { region: "   " }).length === mapped.length, "blank region keeps every record");

const suspiciousOnly = WBRecords.visibleRecords(mapped, { suspicious: true });
assert(suspiciousOnly.length === suspiciousIds.length && suspiciousOnly.every((record) => record.suspicious), "可疑 filter");
const sichuanSuspicious = WBRecords.visibleRecords(mapped, { region: "四川", suspicious: true });
assert(sichuanSuspicious.length > 0, "四川 has a 可疑 record");
assert(sichuanSuspicious.every((record) => record.suspicious && WBRecords.matchesRegion(record, "四川")), "region and 可疑 together");
assert(
  WBRecords.visibleRecords(bySci.get("Phoenicurus frontalis"), { suspicious: true }).every((record) => record.suspicious),
  "species page would hide the later sighting"
);
assert(
  WBRecords.visibleRecords(bySci.get("Phoenicurus frontalis"), { region: "肯尼亚" }).length === 0,
  "frontalis has no Kenya record"
);

const species = [
  { sci: "A" },
  { sci: "B" },
  { sci: "C" },
  { sci: "D" },
];
const sample = new Map([
  ["A", [{ detection: "seen" }]],
  ["B", [{ detection: "heard" }]],
  ["C", [{ detection: "seen" }, { detection: "heard" }]],
]);
const filtered = WBRecords.tally([species[0], species[1]], sample);
assert(filtered.seen === 1 && filtered.heard === 1 && filtered.unseen === 0, "filtered census");
const world = WBRecords.tally(species, sample);
assert(world.seen === 2 && world.heard === 1 && world.unseen === 1, "unfiltered census");

const recent = WBRecords.recentSpecies([
  { id: "old", scientificName: "A", datetime: "2026-11-18T10:00:00" },
  { id: "mid", scientificName: "B", datetime: "2026-11-18T09:00:00", uploadedAt: "2026-11-19T00:00:00.000Z" },
  { id: "dup", scientificName: "A", datetime: "2026-11-01", uploadedAt: "2026-11-19T03:00:00.000Z" },
  { id: "c", scientificName: "C", datetime: "2026-11-17" },
  { id: "d", scientificName: "D", datetime: "2026-11-16" },
  { id: "e", scientificName: "E", datetime: "2026-11-15" },
  { id: "f", scientificName: "F", datetime: "2026-11-14" },
], 5);
assert(recent.map((record) => record.scientificName).join(",") === "A,B,C,D,E", "recent five uploads " + recent.map((record) => record.id).join(","));

const favorites = raw.favorites.slice();
const gallery = WBRecords.galleryEntries({ records: mapped, favorites });
assert(gallery.length === favorites.length, "favorite dropped " + gallery.length + " vs " + favorites.length);
for (let i = 1; i < gallery.length; i++) {
  assert(gallery[i - 1].sort >= gallery[i].sort, "gallery not newest observation first");
}
const shuffled = favorites.map((item, index) => ({ ...item, at: "2000-01-01T00:00:0" + (index % 9) + ".000Z" }));
const again = WBRecords.galleryEntries({ records: mapped, favorites: shuffled });
assert(again.map((item) => item.path).join("|") === gallery.map((item) => item.path).join("|"), "gallery follows observation time, not favorite time");

const files = readdirSync(join(root, "photos"));
const referenced = new Set(mapped.flatMap((record) => record.photos));
assert(files.length === referenced.size, "photo file count");
for (const file of files) {
  const bytes = readFileSync(join(root, "photos", file));
  assert(WBJpeg.hasMarker(bytes), "missing WBWM marker " + file);
  assert(referenced.has("photos/" + file), "unreferenced " + file);
}

const d1Row = {
  id: "obs-test",
  scientific_name: "Phoenicurus frontalis",
  datetime: "2026-11-11",
  timezone: "Asia/Shanghai",
  detection: "heard",
  suspicious: 1,
  place: "石门子村（霍比特徒步线）",
  location_json: JSON.stringify({ place: "石门子村（霍比特徒步线）", province: "四川省" }),
  notes: "heard only",
  habitat: "霍比特徒步线途中听见",
  weather_light: "白天徒步途中（具体时段未记）",
  source_group: "雀形目 Passeriformes · 鹟科 Muscicapidae",
  logged_chinese: "蓝额红尾鸲",
  logged_english: "Blue-fronted Redstart",
  open_question_json: JSON.stringify({ text: "尚未完全排除", scientificName: "Phylloscopus proregulus" }),
  uploaded_at: null,
};
assert(!Object.prototype.hasOwnProperty.call(d1Row, "weatherLight"), "fixture is a D1 row, not a camelCase object");
const fromRow = recordFrom(d1Row, [
  { path: "photos/b.jpg", sort_index: 1, watermark: "@SerinS" },
  { path: "photos/a.jpg", sort_index: 0, watermark: "@SerinS" },
]);
assert(fromRow.weatherLight === "白天徒步途中（具体时段未记）", "weather_light must surface as weatherLight, got " + fromRow.weatherLight);
assert(fromRow.habitat === d1Row.habitat, "habitat");
assert(fromRow.sourceGroup === d1Row.source_group, "source_group");
assert(fromRow.loggedChinese === "蓝额红尾鸲" && "鸲".codePointAt(0) === 0x9e32, "logged_chinese");
assert(fromRow.loggedEnglish === d1Row.logged_english, "logged_english");
assert(fromRow.openQuestion && fromRow.openQuestion.scientificName === "Phylloscopus proregulus", "open_question_json");
assert(fromRow.scientificName === d1Row.scientific_name, "scientific_name");
assert(fromRow.location.province === "四川省" && fromRow.location.place === d1Row.place, "location_json");
assert(fromRow.photos.join(",") === "photos/a.jpg,photos/b.jpg", "sort_index");
assert(fromRow.suspicious === true, "suspicious flag");
assert(!fromRow.uploadedAt, "null uploaded_at stays unset");
assert(!recordFrom({ ...d1Row, weather_light: "" }).weatherLight, "blank weather_light stays hidden");

const archiveIndex = archiveAsset("/species-archive/");
assert(archiveIndex && archiveIndex.file === "index.html" && archiveIndex.type.startsWith("text/html"), "archive index");
assert(archiveIndex.upstream === "https://raw.githubusercontent.com/serinshen/species-archive/main/index.html", "archive origin");
assert(archiveAsset("/species-archive").redirect === "/species-archive/", "archive slash redirect");
assert(archiveAsset("/species-archive/index.html").upstream.endsWith("/index.html"), "archive index file");
const archiveCss = archiveAsset("/species-archive/css/styles.css");
assert(archiveCss && archiveCss.type.startsWith("text/css") && archiveCss.upstream.endsWith("/css/styles.css"), "archive css");
assert(archiveAsset("/species-archive/js/app.js").type.startsWith("text/javascript"), "archive script");
assert(archiveAsset("/species-archive/images/osprey.jpg").type === "image/jpeg", "archive jpeg");
assert(archiveAsset("/species-archive/%2e%2e/worker/index.js").notFound, "archive rejects encoded dot segments");
assert(archiveAsset("/species-archive/css/../../worker/index.js").notFound, "archive rejects traversal");
assert(archiveAsset("/species-archive/..%2fworker/index.js").notFound, "archive rejects encoded slash");
assert(archiveAsset("/api/health") == null, "archive does not claim the api");
assert(archiveAsset("/species-archive-extra") == null, "archive prefix is exact");
assert(archiveAsset("/media/photos/a.jpg") == null, "archive does not claim media");
const wranglerText = readFileSync(join(root, "wrangler.jsonc"), "utf8");
assert(wranglerText.includes('"/species-archive"') && wranglerText.includes('"/species-archive/*"'), "worker handles the archive path");
assert(!wranglerText.includes("routes"), "wrangler does not add a custom-domain route");
assert(!existsSyncSafe(join(root, "CNAME")), "no pages CNAME");
assert(!existsSyncSafe(join(root, ".github/workflows/pages.yml")), "no pages workflow");

const uiFiles = ["index.html", "js/app.js", "js/api.js", "js/crop.js", "js/config.js", "css/site.css"];
const banned = ["钟点未记", "已观察", "仓库", "看到+听到", "看到或听到", "中文名空缺", "置信", "GitHub", "oauth", "Ov23li", "client_secret", "GITHUB_CLIENT"];
for (const file of uiFiles) {
  const text = readFileSync(join(root, file), "utf8");
  for (const word of banned) assert(!text.includes(word), file + " contains " + word);
}
const pageHtml = readFileSync(join(root, "index.html"), "utf8");
assert(pageHtml.includes('href="/species-archive/"'), "sidebar archive path");
assert(pageHtml.includes("物种卡片"), "nav label 物种卡片");
assert(!pageHtml.includes("晨间物种卡</a>"), "nav no longer says 晨间物种卡");
assert(!pageHtml.includes("github.io/species-archive"), "sidebar archive host");
assert(pageHtml.includes("MY BIRDING NOTEBOOK"), "eyebrow");
assert(pageHtml.includes("世界总鸟种数") && pageHtml.includes("中国总鸟种数") && pageHtml.includes("我已发现"), "sidebar totals");
assert(!pageHtml.includes('id="count-heard"') && !pageHtml.includes('id="count-unseen"'), "sidebar drops 仅听到 and 未发现");
assert(pageHtml.includes('id="seen-filter"') && pageHtml.includes(">仅听到<") && pageHtml.includes(">未发现<"), "status dropdown keeps 仅听到 and 未发现");
assert(pageHtml.includes("img/nav-owl.png") && !pageHtml.includes("nav-bird"), "owl icon, not the sparrow svg");
assert(pageHtml.includes('id="sort"') && pageHtml.includes("最近观察") && pageHtml.includes("分类顺序"), "newest sort option");
assert(pageHtml.includes('id="region"') && pageHtml.includes('id="suspicious-only"'), "region and 可疑 filters");
assert(!/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(pageHtml), "no login email in the page");
const sideCss = readFileSync(join(root, "css/site.css"), "utf8");
assert(sideCss.includes("#554938") && sideCss.includes("#CBBE65") && sideCss.includes("#B0DE63") && sideCss.includes("#F7F3EB"), "sidebar colors");
assert(sideCss.includes('font-family: "Chalkduster"') && sideCss.includes("/fonts/Chalkduster.woff2"), "Chalkduster from /fonts");
assert(sideCss.includes('font-family: "ZQKZYT"') && sideCss.includes("/fonts/ZhengQingKeZhiYa.woff2"), "智雅体 from /fonts");
assert(sideCss.includes('font-family: "FZLanTingHeiS-EL-GB"') && sideCss.includes("/fonts/FZLTXHJW.woff2"), "兰亭纤黑 from /fonts");
assert(sideCss.includes('font-family: "Dolce Vita Light"') && sideCss.includes("/fonts/DolceVitaLight.woff2"), "Dolce Vita from /fonts");
assert(readFileSync(join(root, ".gitignore"), "utf8").includes("/fonts/"), "font files stay out of git");
assert(readFileSync(join(root, "js/app.js"), "utf8").includes('"/species-archive/#"'), "species archive path");
assert(!readFileSync(join(root, "js/app.js"), "utf8").includes("github.io/species-archive"), "species archive host");
assert(!readFileSync(join(root, "css/site.css"), "utf8").includes("#nav-cards::after"), "archive link stays on this site");
assert(readFileSync(join(root, "js/config.js"), "utf8").includes('apiOrigin: ""'), "public config");
assert(!readFileSync(join(root, "worker/index.js"), "utf8").includes("Ov23li"), "worker still has the old client id");
assert(!existsSyncSafe(join(root, "oauth/worker.js")), "oauth worker should be gone");
assert(!existsSyncSafe(join(root, "js/github.js")), "github client should be gone");

function existsSyncSafe(path) {
  try {
    readFileSync(path);
    return true;
  } catch (err) {
    return false;
  }
}

console.log("records", mapped.length);
console.log("已发现", seenSpecies.length);
console.log("仅听到", heardSpecies.join(", ") || "(none)");
console.log("favorites", favorites.length);
console.log("photos", files.length);
console.log("suspicious", suspiciousIds.join(", "));
if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("ok");
