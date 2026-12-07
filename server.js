require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const app = express();
app.use(express.json({ limit: "200kb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const APP_URL = process.env.APP_URL || "";
const DEV_AUTH = process.env.DEV_AUTH === "true" && process.env.NODE_ENV !== "production";
const ADMIN_IDS = new Set((process.env.ADMIN_TELEGRAM_IDS || "").split(",").map(x => x.trim()).filter(Boolean));

const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "upgrader.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT UNIQUE NOT NULL,
  username TEXT,
  first_name TEXT NOT NULL,
  photo_url TEXT,
  points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
  games_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  show_in_live INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  game TEXT NOT NULL,
  challenge TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  finished INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS game_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  game TEXT NOT NULL,
  score INTEGER NOT NULL,
  won INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  rarity TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'cosmetic',
  price INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  source TEXT NOT NULL,
  obtained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, item_id)
);
CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  threshold INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS user_achievements (
  user_id INTEGER NOT NULL REFERENCES users(id),
  achievement_id INTEGER NOT NULL REFERENCES achievements(id),
  obtained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id, achievement_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  price INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_telegram_id TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

const seed = db.prepare("INSERT OR IGNORE INTO achievements(code,title,description,threshold) VALUES(?,?,?,?)");
[
  ["first_game","Первый запуск","Сыграй первую игру",1],
  ["first_win","Первая победа","Набери очки в первой успешной игре",1],
  ["games_10","Уже втянулся","Сыграй 10 игр",10],
  ["games_50","Постоянный игрок","Сыграй 50 игр",50],
  ["score_1000","Тысяча очков","Набери суммарно 1000 очков",1000]
].forEach(a => seed.run(...a));

const itemCount = db.prepare("SELECT COUNT(*) n FROM items").get().n;
if (!itemCount) {
  const add = db.prepare("INSERT INTO items(name,description,rarity,category,price,image) VALUES(?,?,?,?,?,?)");
  [
    ["Серебряная рамка","Минималистичная рамка профиля.","Обычная","Рамка",120,null],
    ["Хромированный значок","Металлический значок коллекции.","Редкая","Значок",300,null],
    ["Полярный фон","Холодный серебристый фон профиля.","Эпическая","Фон",650,null],
    ["Титул: Мастер","Косметический титул для профиля.","Легендарная","Титул",1000,null]
  ].forEach(x => add.run(...x));
}

function validateTelegramInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now()/1000 - authDate) > 86400) return null;
  const dataCheckString = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const expected = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  const a = Buffer.from(hash, "hex"), b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return null;
  try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}

function auth(req, res, next) {
  const initData = req.get("x-telegram-init-data") || "";
  let tgUser = validateTelegramInitData(initData);
  if (!tgUser && DEV_AUTH) {
    tgUser = { id: 999000111, first_name: "Локальный игрок", username: "local_player" };
  }
  if (!tgUser || !tgUser.id) return res.status(401).json({ error: "Не удалось подтвердить Telegram-авторизацию. Открой приложение через Telegram." });
  const telegramId = String(tgUser.id);
  const existing = db.prepare("SELECT * FROM users WHERE telegram_id=?").get(telegramId);
  if (existing && existing.is_blocked) return res.status(403).json({ error: "Доступ к приложению ограничен." });
  db.prepare(`INSERT INTO users(telegram_id,username,first_name,photo_url)
    VALUES(?,?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET
    username=excluded.username, first_name=excluded.first_name, photo_url=COALESCE(excluded.photo_url,users.photo_url)`)
    .run(telegramId, tgUser.username || null, tgUser.first_name || "Игрок", tgUser.photo_url || null);
  req.user = db.prepare("SELECT * FROM users WHERE telegram_id=?").get(telegramId);
  next();
}
function admin(req,res,next) {
  if (!ADMIN_IDS.has(req.user.telegram_id)) return res.status(403).json({error:"Недостаточно прав."});
  next();
}
function event(userId, type, payload) {
  db.prepare("INSERT INTO events(user_id,type,payload) VALUES(?,?,?)").run(userId,type,JSON.stringify(payload));
}
function unlockAchievements(userId) {
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(userId);
  const totalScore = db.prepare("SELECT COALESCE(SUM(score),0) n FROM game_history WHERE user_id=?").get(userId).n;
  const earned = new Set(db.prepare("SELECT a.code FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=?").all(userId).map(x=>x.code));
  const checks = [
    ["first_game",u.games_played>=1],["first_win",u.wins>=1],
    ["games_10",u.games_played>=10],["games_50",u.games_played>=50],["score_1000",totalScore>=1000]
  ];
  for (const [code,ok] of checks) if (ok && !earned.has(code)) {
    const a=db.prepare("SELECT * FROM achievements WHERE code=?").get(code);
    db.prepare("INSERT OR IGNORE INTO user_achievements(user_id,achievement_id) VALUES(?,?)").run(userId,a.id);
    event(userId,"achievement",{title:a.title});
  }
}
function randomInt(min,max){ return Math.floor(Math.random()*(max-min+1))+min; }
function makeChallenge(game) {
  if (game === "upgrade") return { targetMs: randomInt(900,1700), windowMs: 120, item: ["Стальной жетон","Серебряный модуль","Хром-деталь"][randomInt(0,2)] };
  if (game === "mines") {
    const mines = new Set(); while(mines.size<5) mines.add(randomInt(0,24));
    return { mines:[...mines], total:25 };
  }
  if (game === "rocket" || game === "cow") {
    const length = game === "rocket" ? 8 : 10;
    const blocked = Array.from({length}, () => {
      const safe = randomInt(0,2);
      return [0,1,2].filter(lane => lane !== safe);
    });
    return { blocked, difficulty:game==="cow"?"NORMAL":"STANDARD" };
  }
  throw new Error("Неизвестная игра");
}

app.get("/api/me", auth, (req,res) => {
  const u=req.user;
  res.json({user:{id:u.id,telegramId:u.telegram_id,username:u.username,firstName:u.first_name,photoUrl:u.photo_url,points:u.points,gamesPlayed:u.games_played,wins:u.wins,createdAt:u.created_at,showInLive:!!u.show_in_live}});
});
app.get("/api/dashboard", auth, (req,res) => {
  const u=req.user;
  const inventory=db.prepare(`SELECT i.*,it.name,it.description,it.rarity,it.category,it.image FROM inventory i JOIN items it ON it.id=i.item_id WHERE i.user_id=? ORDER BY i.obtained_at DESC`).all(u.id);
  const achievements=db.prepare(`SELECT a.*,ua.obtained_at FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=? ORDER BY ua.obtained_at DESC`).all(u.id);
  const history=db.prepare("SELECT game,score,won,created_at FROM game_history WHERE user_id=? ORDER BY id DESC LIMIT 10").all(u.id);
  res.json({inventory,achievements,history});
});
app.get("/api/games", auth, (req,res)=>res.json({games:["upgrade","mines","rocket","cow"]}));
app.post("/api/games/start", auth, (req,res)=>{
  const game=String(req.body.game||"");
  if(!["upgrade","mines","rocket","cow"].includes(game)) return res.status(400).json({error:"Неизвестный режим."});
  const challenge=makeChallenge(game), id=crypto.randomUUID();
  db.prepare("INSERT INTO sessions(id,user_id,game,challenge,created_at) VALUES(?,?,?,?,?)").run(id,req.user.id,game,JSON.stringify(challenge),Date.now());
  const publicChallenge={...challenge}; delete publicChallenge.mines;
  res.json({sessionId:id,challenge:publicChallenge});
});
app.post("/api/games/finish", auth, (req,res)=>{
  const {sessionId,actions}=req.body||{};
  if(typeof sessionId!=="string" || !Array.isArray(actions)) return res.status(400).json({error:"Некорректный результат."});
  const s=db.prepare("SELECT * FROM sessions WHERE id=? AND user_id=?").get(sessionId,req.user.id);
  if(!s || s.finished) return res.status(400).json({error:"Игра не найдена или уже завершена."});
  if(Date.now()-s.created_at>10*60*1000) return res.status(400).json({error:"Время игровой сессии истекло."});
  const c=JSON.parse(s.challenge);
  let score=0, won=0, details={};
  if(s.game==="upgrade"){
    const ms=Number(actions[0]);
    if(!Number.isFinite(ms) || ms<0 || ms>10000) return res.status(400).json({error:"Некорректное действие."});
    const diff=Math.abs(ms-c.targetMs);
    score=Math.max(0,Math.round(100-diff/10));
    won=diff<=c.windowMs?1:0; details={differenceMs:diff,perfect:diff<=40};
  } else if(s.game==="mines"){
    const picks=actions.map(Number);
    if(picks.length>25 || picks.some(x=>!Number.isInteger(x)||x<0||x>24) || new Set(picks).size!==picks.length) return res.status(400).json({error:"Некорректные клетки."});
    const hit=picks.find(x=>c.mines.includes(x));
    const safe=hit===undefined?picks.length:picks.indexOf(hit);
    score=safe*12; won=safe>=5?1:0; details={safeCells:safe,hit:hit!==undefined};
  } else {
    const lanes=actions.map(Number);
    if(lanes.length>c.blocked.length || lanes.some(x=>!Number.isInteger(x)||x<0||x>2)) return res.status(400).json({error:"Некорректный маршрут."});
    const correct=lanes.filter((x,i)=>!c.blocked[i].includes(x)).length;
    score=correct*15; won=correct>=Math.ceil(c.blocked.length*0.7)?1:0; details={correct,total:c.blocked.length};
  }
  db.prepare("UPDATE sessions SET finished=1 WHERE id=?").run(sessionId);
  const points=score;
  const tx=db.transaction(()=>{
    db.prepare("INSERT INTO game_history(user_id,game,score,won) VALUES(?,?,?,?)").run(req.user.id,s.game,score,won);
    db.prepare("UPDATE users SET points=points+?,games_played=games_played+1,wins=wins+? WHERE id=?").run(points,won,req.user.id);
    event(req.user.id,"game",{game:s.game,score});
    if(score>0) event(req.user.id,"points",{score});
    unlockAchievements(req.user.id);
  });
  tx();
  const updated=db.prepare("SELECT points FROM users WHERE id=?").get(req.user.id);
  res.json({score,won,details,points:updated.points});
});
app.get("/api/inventory", auth, (req,res)=>{
  res.json(db.prepare(`SELECT i.id inventoryId,i.obtained_at,it.* FROM inventory i JOIN items it ON it.id=i.item_id WHERE i.user_id=? ORDER BY i.obtained_at DESC`).all(req.user.id));
});
app.get("/api/shop", auth, (req,res)=>res.json(db.prepare("SELECT * FROM items WHERE active=1 ORDER BY price ASC").all()));
app.post("/api/shop/buy", auth, (req,res)=>{
  const itemId=Number(req.body.itemId);
  if(!Number.isInteger(itemId)) return res.status(400).json({error:"Некорректный предмет."});
  const item=db.prepare("SELECT * FROM items WHERE id=? AND active=1").get(itemId);
  if(!item) return res.status(404).json({error:"Предмет не найден."});
  if(db.prepare("SELECT 1 FROM inventory WHERE user_id=? AND item_id=?").get(req.user.id,itemId)) return res.status(409).json({error:"Этот предмет уже есть в инвентаре."});
  if(req.user.points<item.price) return res.status(400).json({error:"Недостаточно игровых очков."});
  const tx=db.transaction(()=>{
    db.prepare("UPDATE users SET points=points-? WHERE id=?").run(item.price,req.user.id);
    db.prepare("INSERT INTO inventory(user_id,item_id,source) VALUES(?,?,?)").run(req.user.id,itemId,"shop");
    db.prepare("INSERT INTO purchases(user_id,item_id,price) VALUES(?,?,?)").run(req.user.id,itemId,item.price);
    event(req.user.id,"purchase",{item:item.name});
  });
  tx();
  res.json({ok:true,points:db.prepare("SELECT points FROM users WHERE id=?").get(req.user.id).points});
});
app.get("/api/leaderboard", auth, (req,res)=>res.json(db.prepare("SELECT first_name,username,points,games_played,wins FROM users WHERE is_blocked=0 ORDER BY points DESC,games_played DESC LIMIT 50").all()));
app.get("/api/live", auth, (req,res)=>{
  res.json(db.prepare(`SELECT e.type,e.payload,e.created_at,u.first_name,u.username FROM events e LEFT JOIN users u ON u.id=e.user_id WHERE (u.show_in_live=1 OR e.user_id IS NULL) ORDER BY e.id DESC LIMIT 50`).all().map(e=>({...e,payload:JSON.parse(e.payload)})));
});
app.post("/api/privacy/live", auth, (req,res)=>{
  const show=req.body.show===true?1:0;
  db.prepare("UPDATE users SET show_in_live=? WHERE id=?").run(show,req.user.id);
  res.json({ok:true,show:!!show});
});
app.get("/api/achievements", auth, (req,res)=>{
  res.json(db.prepare(`SELECT a.*,CASE WHEN ua.user_id IS NULL THEN 0 ELSE 1 END unlocked,ua.obtained_at FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id=a.id AND ua.user_id=? ORDER BY a.id`).all(req.user.id));
});
app.get("/api/admin/summary", auth, admin, (req,res)=>{
  res.json({users:db.prepare("SELECT COUNT(*) n FROM users").get().n,games:db.prepare("SELECT COUNT(*) n FROM game_history").get().n,points:db.prepare("SELECT COALESCE(SUM(points),0) n FROM users").get().n,events:db.prepare("SELECT COUNT(*) n FROM events").get().n});
});
app.get("/api/admin/users", auth, admin, (req,res)=>{
  const q=`%${String(req.query.q||"").slice(0,60)}%`;
  res.json(db.prepare("SELECT id,telegram_id,username,first_name,points,games_played,wins,is_blocked,created_at FROM users WHERE username LIKE ? OR telegram_id LIKE ? OR first_name LIKE ? ORDER BY id DESC LIMIT 100").all(q,q,q));
});
app.post("/api/admin/block", auth, admin, (req,res)=>{
  const id=Number(req.body.userId), blocked=req.body.blocked===true?1:0;
  if(!Number.isInteger(id)) return res.status(400).json({error:"Некорректный ID."});
  db.prepare("UPDATE users SET is_blocked=? WHERE id=?").run(blocked,id);
  db.prepare("INSERT INTO admin_log(admin_telegram_id,action,details) VALUES(?,?,?)").run(req.user.telegram_id,"user_block",JSON.stringify({userId:id,blocked}));
  res.json({ok:true});
});
app.post("/api/admin/item", auth, admin, (req,res)=>{
  const {name,description,rarity,price}=req.body||{};
  if(!name||!description||!rarity||!Number.isInteger(Number(price))||Number(price)<0) return res.status(400).json({error:"Проверьте поля предмета."});
  db.prepare("INSERT INTO items(name,description,rarity,price) VALUES(?,?,?,?)").run(String(name).slice(0,80),String(description).slice(0,240),String(rarity).slice(0,30),Number(price));
  db.prepare("INSERT INTO admin_log(admin_telegram_id,action,details) VALUES(?,?,?)").run(req.user.telegram_id,"item_create",JSON.stringify({name,price}));
  res.json({ok:true});
});
app.get("/api/admin/log", auth, admin, (req,res)=>res.json(db.prepare("SELECT * FROM admin_log ORDER BY id DESC LIMIT 100").all()));

app.get("/health", (req,res)=>res.json({ok:true,service:"UPGRADER"}));
app.get("*", (req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));

async function telegram(method, body) {
  if(!BOT_TOKEN) return null;
  const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  return r.json();
}
async function botLoop(offset=0) {
  if(!BOT_TOKEN) return;
  try {
    const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);
    const data=await r.json();
    if(data.ok) for(const update of data.result) {
      offset=update.update_id+1;
      const m=update.message, text=(m?.text||"").trim();
      if(!m?.chat?.id) continue;
      const chat_id=m.chat.id;
      if(text==="/start" || text==="/app") {
        await telegram("sendMessage",{chat_id,text:"Добро пожаловать в UPGRADER!\nИграй в головоломки, набирай виртуальные очки и собирай косметические предметы. Денежных ставок и выплат нет.",reply_markup:{inline_keyboard:[[{text:"Открыть UPGRADER",web_app:{url:APP_URL}}]]}});
      } else if(text==="/profile") {
        await telegram("sendMessage",{chat_id,text:"Профиль и игровая статистика доступны внутри приложения: нажми «Открыть UPGRADER» в /start."});
      } else if(text==="/help") {
        await telegram("sendMessage",{chat_id,text:"Команды:\n/start — открыть приложение\n/app — открыть приложение\n/profile — профиль в приложении\n/help — эта справка"});
      }
    }
    setTimeout(()=>botLoop(offset),1000);
  } catch(e) { console.error("Bot polling error:",e.message); setTimeout(()=>botLoop(offset),5000); }
}
app.listen(PORT,()=>{ console.log(`UPGRADER listening on ${PORT}`); if(BOT_TOKEN && APP_URL.startsWith("https://")) botLoop(); else console.log("Bot polling disabled: set BOT_TOKEN and HTTPS APP_URL."); });
