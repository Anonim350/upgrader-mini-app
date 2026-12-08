require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "200kb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = Number(process.env.10000 || 3000);
const BOT_TOKEN = process.env.9214898093:AAGwYVBlfK6QiWH3KE7XVtmvPPQWFUdKF3Q || "";
const APP_URL = process.env.https://upgrader-mini-app.onrender.com || "";
const DEV_AUTH = process.env.false === "true" && process.env.NODE_ENV !== "production";
const ADMIN_IDS = new Set((process.env.8488440202 || "").split(",").map(x => x.trim()).filter(Boolean));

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
 show_in_live INTEGER NOT NULL DEFAULT 1,
 last_daily_bonus INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
 game TEXT NOT NULL, challenge TEXT NOT NULL, created_at INTEGER NOT NULL,
 finished INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS game_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 game TEXT NOT NULL, score INTEGER NOT NULL, won INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL,
 rarity TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'cosmetic',
 price INTEGER NOT NULL DEFAULT 0, image TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 item_id INTEGER NOT NULL REFERENCES items(id), source TEXT NOT NULL,
 obtained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id,item_id)
);
CREATE TABLE IF NOT EXISTS achievements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL,
 title TEXT NOT NULL, description TEXT NOT NULL, threshold INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS user_achievements (
 user_id INTEGER NOT NULL REFERENCES users(id), achievement_id INTEGER NOT NULL REFERENCES achievements(id),
 obtained_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,achievement_id)
);
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id),
 type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS purchases (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 item_id INTEGER NOT NULL REFERENCES items(id), price INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS coin_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 amount INTEGER NOT NULL, message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 handled_at TEXT, handled_by TEXT
);
CREATE TABLE IF NOT EXISTS admin_log (
 id INTEGER PRIMARY KEY AUTOINCREMENT, admin_telegram_id TEXT NOT NULL,
 action TEXT NOT NULL, details TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

function hasColumn(table, column) {
 return db.prepare(`PRAGMA table_info(${table})`).all().some(x => x.name === column);
}
if (!hasColumn("users", "last_daily_bonus")) db.exec("ALTER TABLE users ADD COLUMN last_daily_bonus INTEGER NOT NULL DEFAULT 0");

const seedAchievement = db.prepare("INSERT OR IGNORE INTO achievements(code,title,description,threshold) VALUES(?,?,?,?)");
[
 ["first_game","Первый запуск","Заверши первое испытание",1],
 ["first_win","Точное попадание","Успешно пройди испытание",1],
 ["games_10","Уже втянулся","Заверши 10 испытаний",10],
 ["games_50","Постоянный игрок","Заверши 50 испытаний",50],
 ["score_1000","Тысяча COIN","Получи суммарно 1000 COIN за испытания",1000]
].forEach(x => seedAchievement.run(...x));

if (!db.prepare("SELECT COUNT(*) n FROM items").get().n) {
 const add = db.prepare("INSERT INTO items(name,description,rarity,category,price) VALUES(?,?,?,?,?)");
 [
  ["Серебряная рамка","Минималистичная рамка профиля.","Обычная","Рамка",120],
  ["Хромированный значок","Металлический значок коллекции.","Редкая","Значок",300],
  ["Полярный фон","Холодный серебристый фон профиля.","Эпическая","Фон",650],
  ["Титул: Мастер","Косметический титул для профиля.","Легендарная","Титул",1000]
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
 const check = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
 const secret = crypto.createHmac("sha256","WebAppData").update(BOT_TOKEN).digest();
 const expected = crypto.createHmac("sha256",secret).update(check).digest("hex");
 const a = Buffer.from(hash,"hex"), b = Buffer.from(expected,"hex");
 if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return null;
 try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}
function auth(req,res,next) {
 let tg = validateTelegramInitData(req.get("x-telegram-init-data") || "");
 if (!tg && DEV_AUTH) tg = {id:999000111,first_name:"Локальный игрок",username:"local_player"};
 if (!tg?.id) return res.status(401).json({error:"Открой приложение через Telegram."});
 const telegramId = String(tg.id);
 const old = db.prepare("SELECT * FROM users WHERE telegram_id=?").get(telegramId);
 if (old?.is_blocked) return res.status(403).json({error:"Доступ ограничен администратором."});
 db.prepare(`INSERT INTO users(telegram_id,username,first_name,photo_url) VALUES(?,?,?,?)
 ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username,first_name=excluded.first_name,
 photo_url=COALESCE(excluded.photo_url,users.photo_url)`)
 .run(telegramId,tg.username||null,tg.first_name||"Игрок",tg.photo_url||null);
 req.user = db.prepare("SELECT * FROM users WHERE telegram_id=?").get(telegramId);
 next();
}
function admin(req,res,next) {
 if (!ADMIN_IDS.has(req.user.telegram_id)) return res.status(403).json({error:"Нет доступа к админ-панели."});
 next();
}
function event(userId,type,payload) {
 db.prepare("INSERT INTO events(user_id,type,payload) VALUES(?,?,?)").run(userId,type,JSON.stringify(payload));
}
function logAdmin(adminId,action,details) {
 db.prepare("INSERT INTO admin_log(admin_telegram_id,action,details) VALUES(?,?,?)").run(adminId,action,JSON.stringify(details));
}
function randomInt(min,max){return Math.floor(Math.random()*(max-min+1))+min;}
function makeChallenge(game) {
 if (game==="upgrade") return {targetMs:randomInt(900,1700),windowMs:120};
 if (game==="mines") { const traps=new Set(); while(traps.size<5) traps.add(randomInt(0,24)); return {traps:[...traps],total:25}; }
 if (game==="rocket" || game==="cow") {
  const length=game==="rocket"?8:10;
  const blocked=Array.from({length},()=>{const safe=randomInt(0,2);return [0,1,2].filter(x=>x!==safe);});
  return {blocked};
 }
 throw new Error("Неизвестный режим.");
}
function unlockAchievements(userId) {
 const u=db.prepare("SELECT * FROM users WHERE id=?").get(userId);
 const total=db.prepare("SELECT COALESCE(SUM(score),0) n FROM game_history WHERE user_id=?").get(userId).n;
 const earned=new Set(db.prepare("SELECT a.code FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=?").all(userId).map(x=>x.code));
 const checks=[["first_game",u.games_played>=1],["first_win",u.wins>=1],["games_10",u.games_played>=10],["games_50",u.games_played>=50],["score_1000",total>=1000]];
 for(const [code,ok] of checks) if(ok&&!earned.has(code)) {
  const a=db.prepare("SELECT * FROM achievements WHERE code=?").get(code);
  db.prepare("INSERT OR IGNORE INTO user_achievements(user_id,achievement_id) VALUES(?,?)").run(userId,a.id);
  event(userId,"achievement",{title:a.title});
 }
}

app.get("/health",(req,res)=>res.json({ok:true,service:"UPGRADER"}));
app.get("/api/me",auth,(req,res)=>{
 const u=req.user;
 res.json({user:{id:u.id,telegramId:u.telegram_id,username:u.username,firstName:u.first_name,photoUrl:u.photo_url,
 points:u.points,gamesPlayed:u.games_played,wins:u.wins,createdAt:u.created_at,showInLive:!!u.show_in_live,
 dailyReady:Date.now()-u.last_daily_bonus>=86400000}});
});
app.post("/api/daily",auth,(req,res)=>{
 const now=Date.now(), u=db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
 if(now-u.last_daily_bonus<86400000) return res.status(429).json({error:"Ежедневный бонус уже получен. Попробуй позже."});
 const tx=db.transaction(()=>{
  db.prepare("UPDATE users SET points=points+25,last_daily_bonus=? WHERE id=?").run(now,u.id);
  event(u.id,"daily",{amount:25});
 });
 tx();
 res.json({ok:true,amount:25,points:db.prepare("SELECT points FROM users WHERE id=?").get(u.id).points});
});
app.get("/api/dashboard",auth,(req,res)=>{
 const inventory=db.prepare("SELECT i.id inventoryId,i.obtained_at,it.name,it.description,it.rarity,it.category FROM inventory i JOIN items it ON it.id=i.item_id WHERE i.user_id=? ORDER BY i.obtained_at DESC").all(req.user.id);
 const achievements=db.prepare("SELECT a.*,ua.obtained_at FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=? ORDER BY ua.obtained_at DESC").all(req.user.id);
 const history=db.prepare("SELECT game,score,won,created_at FROM game_history WHERE user_id=? ORDER BY id DESC LIMIT 15").all(req.user.id);
 const requests=db.prepare("SELECT id,amount,message,status,created_at FROM coin_requests WHERE user_id=? ORDER BY id DESC LIMIT 10").all(req.user.id);
 res.json({inventory,achievements,history,requests});
});
app.get("/api/games",auth,(req,res)=>res.json({games:["upgrade","mines","rocket","cow"]}));
app.post("/api/games/start",auth,(req,res)=>{
 const game=String(req.body.game||"");
 if(!["upgrade","mines","rocket","cow"].includes(game)) return res.status(400).json({error:"Неизвестный режим."});
 const challenge=makeChallenge(game), id=crypto.randomUUID();
 db.prepare("INSERT INTO sessions(id,user_id,game,challenge,created_at) VALUES(?,?,?,?,?)").run(id,req.user.id,game,JSON.stringify(challenge),Date.now());
 const shown={...challenge}; delete shown.traps;
 res.json({sessionId:id,challenge:shown});
});
app.post("/api/games/finish",auth,(req,res)=>{
 const {sessionId,actions}=req.body||{};
 if(typeof sessionId!=="string"||!Array.isArray(actions)) return res.status(400).json({error:"Некорректный результат."});
 const s=db.prepare("SELECT * FROM sessions WHERE id=? AND user_id=?").get(sessionId,req.user.id);
 if(!s||s.finished) return res.status(400).json({error:"Раунд не найден или уже завершён."});
 if(Date.now()-s.created_at>10*60*1000) return res.status(400).json({error:"Время раунда истекло."});
 const c=JSON.parse(s.challenge); let score=0,won=0;
 if(s.game==="upgrade"){
  const ms=Number(actions[0]); if(!Number.isFinite(ms)||ms<0||ms>10000) return res.status(400).json({error:"Некорректное действие."});
  const diff=Math.abs(ms-c.targetMs); score=Math.max(0,Math.round(100-diff/10)); won=diff<=c.windowMs?1:0;
 } else if(s.game==="mines"){
  const picks=actions.map(Number);
  if(picks.length>25||picks.some(x=>!Number.isInteger(x)||x<0||x>24)||new Set(picks).size!==picks.length) return res.status(400).json({error:"Некорректные клетки."});
  const hit=picks.find(x=>c.traps.includes(x)); const safe=hit===undefined?picks.length:picks.indexOf(hit);
  score=safe*12; won=safe>=5?1:0;
 } else {
  const lanes=actions.map(Number);
  if(lanes.length>c.blocked.length||lanes.some(x=>!Number.isInteger(x)||x<0||x>2)) return res.status(400).json({error:"Некорректный маршрут."});
  const correct=lanes.filter((x,i)=>!c.blocked[i].includes(x)).length;
  score=correct*15; won=correct>=Math.ceil(c.blocked.length*.7)?1:0;
 }
 const tx=db.transaction(()=>{
  db.prepare("UPDATE sessions SET finished=1 WHERE id=?").run(sessionId);
  db.prepare("INSERT INTO game_history(user_id,game,score,won) VALUES(?,?,?,?)").run(req.user.id,s.game,score,won);
  db.prepare("UPDATE users SET points=points+?,games_played=games_played+1,wins=wins+? WHERE id=?").run(score,won,req.user.id);
  event(req.user.id,"game",{game:s.game,score});
  unlockAchievements(req.user.id);
 });
 tx();
 res.json({score,won,points:db.prepare("SELECT points FROM users WHERE id=?").get(req.user.id).points});
});
app.post("/api/coin-requests",auth,(req,res)=>{
 const amount=Number(req.body.amount), message=String(req.body.message||"").trim().slice(0,180);
 if(!Number.isInteger(amount)||amount<1||amount>5000) return res.status(400).json({error:"Укажи число от 1 до 5000 COIN."});
 const pending=db.prepare("SELECT COUNT(*) n FROM coin_requests WHERE user_id=? AND status='pending'").get(req.user.id).n;
 if(pending>=2) return res.status(429).json({error:"У тебя уже есть две необработанные заявки."});
 const r=db.prepare("INSERT INTO coin_requests(user_id,amount,message) VALUES(?,?,?)").run(req.user.id,amount,message);
 event(req.user.id,"request",{amount});
 res.json({ok:true,id:r.lastInsertRowid});
});
app.get("/api/inventory",auth,(req,res)=>res.json(db.prepare("SELECT i.id inventoryId,i.obtained_at,it.* FROM inventory i JOIN items it ON it.id=i.item_id WHERE i.user_id=? ORDER BY i.obtained_at DESC").all(req.user.id)));
app.get("/api/shop",auth,(req,res)=>res.json(db.prepare("SELECT * FROM items WHERE active=1 ORDER BY price ASC").all()));
app.post("/api/shop/buy",auth,(req,res)=>{
 const itemId=Number(req.body.itemId), item=db.prepare("SELECT * FROM items WHERE id=? AND active=1").get(itemId);
 if(!Number.isInteger(itemId)||!item) return res.status(404).json({error:"Предмет не найден."});
 if(db.prepare("SELECT 1 FROM inventory WHERE user_id=? AND item_id=?").get(req.user.id,itemId)) return res.status(409).json({error:"Этот предмет уже есть."});
 const u=db.prepare("SELECT points FROM users WHERE id=?").get(req.user.id);
 if(u.points<item.price) return res.status(400).json({error:"Недостаточно COIN."});
 const tx=db.transaction(()=>{
  db.prepare("UPDATE users SET points=points-? WHERE id=?").run(item.price,req.user.id);
  db.prepare("INSERT INTO inventory(user_id,item_id,source) VALUES(?,?,?)").run(req.user.id,itemId,"shop");
  db.prepare("INSERT INTO purchases(user_id,item_id,price) VALUES(?,?,?)").run(req.user.id,itemId,item.price);
  event(req.user.id,"purchase",{item:item.name});
 });
 tx();
 res.json({ok:true,points:db.prepare("SELECT points FROM users WHERE id=?").get(req.user.id).points});
});
app.get("/api/leaderboard",auth,(req,res)=>res.json(db.prepare("SELECT first_name,username,points,games_played,wins FROM users WHERE is_blocked=0 ORDER BY points DESC,games_played DESC LIMIT 50").all()));
app.get("/api/live",auth,(req,res)=>res.json(db.prepare(`SELECT e.type,e.payload,e.created_at,u.first_name,u.username FROM events e LEFT JOIN users u ON u.id=e.user_id WHERE (u.show_in_live=1 OR e.user_id IS NULL) ORDER BY e.id DESC LIMIT 50`).all().map(x=>({...x,payload:JSON.parse(x.payload)}))));
app.post("/api/privacy/live",auth,(req,res)=>{
 const show=req.body.show===true?1:0; db.prepare("UPDATE users SET show_in_live=? WHERE id=?").run(show,req.user.id); res.json({ok:true,show:!!show});
});
app.get("/api/achievements",auth,(req,res)=>res.json(db.prepare(`SELECT a.*,CASE WHEN ua.user_id IS NULL THEN 0 ELSE 1 END unlocked,ua.obtained_at FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id=a.id AND ua.user_id=? ORDER BY a.id`).all(req.user.id)));

app.get("/api/admin/summary",auth,admin,(req,res)=>res.json({
 users:db.prepare("SELECT COUNT(*) n FROM users").get().n,
 games:db.prepare("SELECT COUNT(*) n FROM game_history").get().n,
 coins:db.prepare("SELECT COALESCE(SUM(points),0) n FROM users").get().n,
 pending:db.prepare("SELECT COUNT(*) n FROM coin_requests WHERE status='pending'").get().n
}));
app.get("/api/admin/users",auth,admin,(req,res)=>{
 const q=`%${String(req.query.q||"").slice(0,60)}%`;
 res.json(db.prepare("SELECT id,telegram_id,username,first_name,points,games_played,wins,is_blocked FROM users WHERE username LIKE ? OR telegram_id LIKE ? OR first_name LIKE ? ORDER BY id DESC LIMIT 100").all(q,q,q));
});
app.post("/api/admin/coins",auth,admin,(req,res)=>{
 const userId=Number(req.body.userId), amount=Number(req.body.amount), note=String(req.body.note||"").slice(0,160);
 if(!Number.isInteger(userId)||!Number.isInteger(amount)||amount===0||Math.abs(amount)>1000000) return res.status(400).json({error:"Проверь ID и число COIN."});
 const target=db.prepare("SELECT * FROM users WHERE id=?").get(userId);
 if(!target) return res.status(404).json({error:"Пользователь не найден."});
 if(target.points+amount<0) return res.status(400).json({error:"Баланс не может стать отрицательным."});
 const tx=db.transaction(()=>{
  db.prepare("UPDATE users SET points=points+? WHERE id=?").run(amount,userId);
  logAdmin(req.user.telegram_id,"coin_adjust",{userId,amount,note});
  event(userId,"admin_coin",{amount});
 });
 tx();
 res.json({ok:true,points:db.prepare("SELECT points FROM users WHERE id=?").get(userId).points});
});
app.get("/api/admin/requests",auth,admin,(req,res)=>res.json(db.prepare(`SELECT r.*,u.first_name,u.username,u.telegram_id,u.points FROM coin_requests r JOIN users u ON u.id=r.user_id ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.id DESC LIMIT 100`).all()));
app.post("/api/admin/requests/handle",auth,admin,(req,res)=>{
 const id=Number(req.body.id), decision=String(req.body.decision||"");
 if(!Number.isInteger(id)||!["approve","reject"].includes(decision)) return res.status(400).json({error:"Некорректное действие."});
 const request=db.prepare("SELECT * FROM coin_requests WHERE id=?").get(id);
 if(!request||request.status!=="pending") return res.status(409).json({error:"Заявка уже обработана или не найдена."});
 const tx=db.transaction(()=>{
  if(decision==="approve") {
   db.prepare("UPDATE users SET points=points+? WHERE id=?").run(request.amount,request.user_id);
   event(request.user_id,"topup",{amount:request.amount});
  }
  db.prepare("UPDATE coin_requests SET status=?,handled_at=CURRENT_TIMESTAMP,handled_by=? WHERE id=?").run(decision==="approve"?"approved":"rejected",req.user.telegram_id,id);
  logAdmin(req.user.telegram_id,"coin_request",{id,decision,amount:request.amount,userId:request.user_id});
 });
 tx(); res.json({ok:true});
});
app.post("/api/admin/block",auth,admin,(req,res)=>{
 const id=Number(req.body.userId), blocked=req.body.blocked===true?1:0;
 if(!Number.isInteger(id)) return res.status(400).json({error:"Некорректный ID."});
 db.prepare("UPDATE users SET is_blocked=? WHERE id=?").run(blocked,id);
 logAdmin(req.user.telegram_id,"user_block",{userId:id,blocked}); res.json({ok:true});
});
app.post("/api/admin/item",auth,admin,(req,res)=>{
 const {name,description,rarity,price}=req.body||{};
 if(!name||!description||!rarity||!Number.isInteger(Number(price))||Number(price)<0) return res.status(400).json({error:"Проверь поля предмета."});
 db.prepare("INSERT INTO items(name,description,rarity,price) VALUES(?,?,?,?)").run(String(name).slice(0,80),String(description).slice(0,240),String(rarity).slice(0,30),Number(price));
 logAdmin(req.user.telegram_id,"item_create",{name,price}); res.json({ok:true});
});
app.get("/api/admin/log",auth,admin,(req,res)=>res.json(db.prepare("SELECT * FROM admin_log ORDER BY id DESC LIMIT 100").all()));

async function telegram(method,body) {
 if(!BOT_TOKEN) return null;
 const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 return r.json();
}
async function botLoop(offset=0) {
 if(!BOT_TOKEN||!APP_URL.startsWith("https://")) return;
 try {
  const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);
  const data=await r.json();
  if(data.ok) for(const u of data.result) {
   offset=u.update_id+1; const m=u.message, t=(m?.text||"").trim(); if(!m?.chat?.id) continue;
   if(t==="/start"||t==="/app") await telegram("sendMessage",{chat_id:m.chat.id,text:"UPGRADER — игровые испытания, виртуальные COIN и коллекция предметов. COIN не имеют денежной стоимости и не выводятся.",reply_markup:{inline_keyboard:[[{text:"Открыть UPGRADER",web_app:{url:APP_URL}}]]}});
   else if(t==="/help") await telegram("sendMessage",{chat_id:m.chat.id,text:"Команды:\n/start — открыть приложение\n/app — открыть приложение\n/help — справка"});
  }
  setTimeout(()=>botLoop(offset),1000);
 } catch(e) { console.error("Bot polling:",e.message); setTimeout(()=>botLoop(offset),5000); }
}
app.listen(PORT,()=>{console.log(`UPGRADER listening on ${PORT}`); if(BOT_TOKEN&&APP_URL.startsWith("https://")) botLoop();});
