// Exercises the real App, session hook, login screen and data layer against synthetic Firebase
// substitutes that enforce the final rules: the full staff list needs an active, linked account.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..').replaceAll('\\','/');
const {build}=require(repo+'/node_modules/esbuild');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'aristo-login-flow-'));

const mock=String.raw`
const load=(key,fallback)=>JSON.parse(sessionStorage.getItem(key)||'null')??fallback;
const staff=(name,role,uid,more={})=>({name,role,avatar:'A',googleUid:uid,googleEmail:uid&&uid+'@private.test',pin:'0000',...more});
const fx=window.__fx={
  users:load('users',{u0:staff('測試老闆','boss','boss'),u1:staff('測試主管','supervisor','sup'),u2:staff('測試工讀','intern','intern'),n9:staff('測試新人','trainee',undefined),x8:staff('停用人員','intern','gone',{isActive:false})}),
  session:load('session',null),nextAccount:null,denied:[],userReads:0,offline:false,rulesMissing:location.search.includes('rulesMissing'),
};
const listeners=new Set(),authListeners=new Set();
const persist=()=>{sessionStorage.setItem('users',JSON.stringify(fx.users));sessionStorage.setItem('session',JSON.stringify(fx.session));};
const own=uid=>{const e=Object.entries(fx.users).find(([,u])=>u.googleUid===uid&&u.isActive!==false);return e?{userId:e[0],name:e[1].name,role:e[1].role,isActive:true,permissions:{}}:undefined;};
const read=(collection,id)=>{
  const active=fx.session&&own(fx.session);
  if(collection==='loginProfiles')return Object.entries(fx.users).filter(([,u])=>u.isActive!==false).map(([k,u])=>[k,{name:u.name,avatar:u.avatar,isLinked:!!u.googleUid}]);
  if(collection==='users'&&active){fx.userReads++;return Object.entries(fx.users);}
  if(collection==='googleUserProfiles'&&id===fx.session&&!fx.rulesMissing)return [[id,own(id)]];
  fx.denied.push(collection);throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
};
const snap=(id,data,fromCache=false)=>({id,exists:()=>data!==undefined,data:()=>data,metadata:{fromCache}});
const emit=l=>{if(!listeners.has(l))return;try{const rows=read(l.collection,l.id);const value=JSON.stringify(rows);if(value===l.last)return;l.last=value;l.next(l.id?snap(l.id,rows[0][1]):{docs:rows.map(([k,d])=>snap(k,d))});}catch(e){listeners.delete(l);l.error(e);}};
fx.change=fn=>{fn(fx.users);persist();[...listeners].forEach(emit);};
fx.loseConnection=()=>[...listeners].filter(l=>l.id).forEach(l=>l.next(snap(l.id,undefined,true)));
export const db={},functions={},auth={get currentUser(){return fx.session?{uid:fx.session}:null;}};
const setSession=uid=>{fx.session=uid;persist();authListeners.forEach(cb=>cb(auth.currentUser));setTimeout(()=>[...listeners].forEach(emit),0);};
fx.setSession=setSession;
export const collection=(_,name)=>({collection:name});
export const doc=(_,name,id)=>({collection:name,id});
export const query=c=>c;
export const onSnapshot=(ref,next,error)=>{const l={...ref,next,error};listeners.add(l);setTimeout(()=>emit(l),30);return()=>listeners.delete(l);};
export const runTransaction=async()=>{};
export const updateDoc=async()=>{},setDoc=updateDoc,deleteDoc=updateDoc,getDoc=updateDoc,getDocs=async()=>({docs:[]}),deleteField=()=>{},where=()=>{},orderBy=where,limit=where,writeBatch=where;
export class GoogleAuthProvider{setCustomParameters(){}}
export const browserLocalPersistence={},setPersistence=async()=>{};
export const onAuthStateChanged=(_,cb)=>{authListeners.add(cb);setTimeout(()=>cb(auth.currentUser),20);return()=>authListeners.delete(cb);};
export const signOut=async()=>setSession(null);
export const signInWithPopup=async()=>{if(!fx.nextAccount)throw Object.assign(new Error('closed'),{code:'auth/popup-closed-by-user'});setSession(fx.nextAccount);};
export const httpsCallable=(_,name)=>async data=>{
  await new Promise(r=>setTimeout(r,80));
  if(name!=='requestAccountBinding')return {data:{}};
  const user=fx.users[data.profileId];
  if(user.googleUid&&user.googleUid!==fx.session)throw Object.assign(new Error('mismatch'),{code:'functions/failed-precondition'});
  if(user.googleUid)return {data:{status:'linked',profile:{id:data.profileId,...user}}};
  if(own(fx.session))throw Object.assign(new Error('taken'),{code:'functions/already-exists'});
  return {data:{status:'pending'}};
};
`;
// Two built-in staff members missing from the fixture are added by the data layer, so 5 records show as 7.
const dashboard=`import React from 'react';export default ({currentUser,users,onLogout})=><main><h1>平台：{currentUser.name}</h1><p>人員 {users.length}</p><button onClick={onLogout}>登出</button></main>;`;
(async()=>{
 const stub=name=>({path:name,namespace:'fixture'});
 await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import App from './App';createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:repo,loader:'tsx'},bundle:true,format:'iife',outfile:path.join(out,'app.js'),plugins:[{name:'synthetic-firebase',setup(b){
  b.onResolve({filter:/^firebase\/(firestore|auth|functions)$/},()=>stub('mock'));b.onResolve({filter:/^\.\/firebase$/},()=>stub('mock'));
  b.onResolve({filter:/^\.\/Dashboard$/},()=>stub('dashboard'));b.onResolve({filter:/^\.\/AdminNotification$/},()=>stub('notification'));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='mock'?mock:a.path==='dashboard'?dashboard:'export const AdminNotification=()=>null;',loader:'tsx',resolveDir:repo}));
 }}]});
 const server=http.createServer((req,res)=>{const js=req.url==='/app.js';res.setHeader('Content-Type',js?'application/javascript':'text/html; charset=utf-8');res.end(js?fs.readFileSync(path.join(out,'app.js')):'<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}`;let browser;let passed=0;
 try{
  browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'msedge'});
  const scenario=async(name,run,{session=null,query='',cache}={})=>{
   const context=await browser.newContext();const page=await context.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(({session,cache})=>{if(sessionStorage.getItem('ready'))return;sessionStorage.setItem('ready','1');if(session)sessionStorage.setItem('session',JSON.stringify(session));if(cache)localStorage.setItem('shuoye_users_v1',cache);},{session,cache});
   await page.goto(url+'/'+query);
   const api={page,
    card:n=>page.getByText(n,{exact:true}).first(),
    heading:()=>page.getByRole('heading',{name:'誰正在使用系統？'}),
    inside:n=>page.getByRole('heading',{name:'平台：'+n}),
    pick:async(n,account)=>{await page.evaluate(a=>{window.__fx.nextAccount=a;},account);await page.getByText(n,{exact:true}).first().click();await page.getByRole('button',{name:/使用 Google 帳號/}).click();},
    fx:fn=>page.evaluate(fn),
   };
   try{await run(api);assert.deepEqual(errors,[]);passed++;console.log('ok - '+name);}catch(e){console.error('FAILED - '+name+'\n'+await page.locator('body').innerText());throw e;}finally{await context.close();}
  };
  await scenario('signed-out visitors see names only and never request the full list',async t=>{
   await t.heading().waitFor();await t.card('測試新人').waitFor();assert.equal(await t.page.getByText('停用人員').count(),0);
   await t.card('測試新人').click();await t.page.getByRole('button',{name:'使用 Google 帳號並申請綁定'}).waitFor();
   assert.deepEqual(await t.fx(()=>window.__fx.denied),[]);
   const stored=await t.fx(()=>JSON.stringify({...localStorage}));assert.doesNotMatch(stored,/private\.test|pin|googleUid|role/);
  });
  await scenario('the old full-list cache is removed from the computer',async t=>{
   await t.heading().waitFor();assert.equal(await t.fx(()=>localStorage.getItem('shuoye_users_v1')),null);
  },{cache:'[{"id":"u1","googleEmail":"old@private.test","pin":"1234"}]'});
  for(const [name,uid] of [['測試老闆','boss'],['測試主管','sup'],['測試工讀','intern']])await scenario(name+' signs in, reloads and signs out',async t=>{
   await t.card(name).waitFor();await t.pick(name,uid);await t.inside(name).waitFor();await t.page.getByText('人員 7').waitFor();
   await t.page.reload();await t.inside(name).waitFor();
   assert.doesNotMatch(await t.fx(()=>JSON.stringify({...localStorage})),/private\.test|pin|googleUid/);
   await t.page.getByRole('button',{name:'登出'}).click();await t.heading().waitFor();await t.page.reload();await t.heading().waitFor();
  });
  await scenario('reopening a session goes straight in without showing the login screen',async t=>{
   const seen=[];while(await t.inside('測試主管').count()===0){seen.push(await t.page.locator('body').innerText());await t.page.waitForTimeout(15);}assert(seen.length>0&&seen.every(x=>!x.includes('誰正在使用系統')),'login screen flashed');
  },{session:'sup'});
  await scenario('choosing the wrong Google account is rejected and can be retried',async t=>{
   await t.card('測試主管').waitFor();await t.pick('測試主管','intern');await t.page.getByText('目前選擇的 Google 帳號不是「測試主管」已綁定的帳號，請重新選擇。').waitFor();
   assert.equal(await t.fx(()=>window.__fx.session),null);assert.equal(await t.page.getByRole('heading',{name:/平台：/}).count(),0);
   await t.fx(()=>{window.__fx.nextAccount='sup';});await t.page.getByRole('button',{name:/使用 Google 帳號/}).click();await t.inside('測試主管').waitFor();
  });
  await scenario('closing the Google window leaves the login dialog usable',async t=>{
   await t.card('測試工讀').waitFor();await t.pick('測試工讀',null);await t.page.getByText('Google 登入視窗已關閉，請重新操作。').waitFor();assert(await t.page.getByRole('button',{name:/使用 Google 帳號/}).isEnabled());
  });
  await scenario('a shared computer switches from one person to another',async t=>{
   await t.inside('測試工讀').waitFor();await t.page.getByRole('button',{name:'登出'}).click();await t.card('測試主管').waitFor();await t.pick('測試主管','sup');await t.inside('測試主管').waitFor();
  },{session:'intern'});
  await scenario('a new person applies, waits and enters once approved',async t=>{
   await t.card('測試新人').waitFor();await t.pick('測試新人','newbie');await t.page.getByText('綁定申請已送出，主管確認後會自動完成登入。').waitFor();assert.equal(await t.fx(()=>window.__fx.userReads),0);
   await t.fx(()=>window.__fx.change(u=>{u.n9.googleUid='newbie';}));await t.inside('測試新人').waitFor();
  });
  await scenario('approval while the page was closed and reopened also signs in',async t=>{
   await t.heading().waitFor();await t.fx(()=>window.__fx.change(u=>{u.n9.googleUid='newbie';}));await t.inside('測試新人').waitFor();
  },{session:'newbie'});
  await scenario('a Gmail already used by someone else is rejected',async t=>{
   await t.card('測試新人').waitFor();await t.pick('測試新人','intern');await t.page.getByText('這個 Gmail 已綁定其他人員，請聯絡主管。').waitFor();assert.equal(await t.page.getByRole('heading',{name:/平台：/}).count(),0);
  });
  await scenario('disabling an account signs it out and hides it',async t=>{
   await t.inside('測試工讀').waitFor();await t.fx(()=>window.__fx.change(u=>{u.u2.isActive=false;}));await t.heading().waitFor();await t.page.waitForFunction(()=>window.__fx.session===null&&!document.body.innerText.includes('測試工讀'));
  },{session:'intern'});
  await scenario('a disabled account cannot restore its session',async t=>{
   await t.heading().waitFor();await t.page.waitForTimeout(300);assert.equal(await t.page.getByRole('heading',{name:/平台：/}).count(),0);
  },{session:'gone'});
  await scenario('signing out elsewhere leaves the platform',async t=>{
   await t.inside('測試主管').waitFor();await t.fx(()=>window.__fx.setSession(null));await t.heading().waitFor();
  },{session:'sup'});
  await scenario('losing the connection does not sign anyone out',async t=>{
   await t.inside('測試主管').waitFor();await t.fx(()=>window.__fx.loseConnection());await t.page.waitForTimeout(300);await t.inside('測試主管').waitFor();assert.equal(await t.fx(()=>window.__fx.session),'sup');
  },{session:'sup'});
  await scenario('signing in still works if the own-profile rule is not deployed yet',async t=>{
   await t.card('測試主管').waitFor();await t.pick('測試主管','sup');await t.inside('測試主管').waitFor();await t.page.getByText('人員 7').waitFor();
  },{query:'?rulesMissing'});
  console.log(passed+' login flow scenarios passed');
 }finally{await browser?.close();server.close();fs.rmSync(out,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
