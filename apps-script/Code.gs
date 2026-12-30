/**
 * ExamIA UPCH · backend 1.2.2 · Google Apps Script (V8)
 * Setup: see docs/INSTALACION.md for the temporary editor-only function.
 * All helpers end in '_' so google.script.run cannot call them.
 * No student images, answer keys, or authentication secrets belong in GitHub.
 */
const EXAMIA_ = {version:'1.2.2', domain:'upch.pe', sessionHours:8,
  maxEvents:2500, maxImages:120, imageBytes:184320, retentionDays:7,
  tables:['Users','Exams','Versions','Attempts','Answers','Events','Evidence','Audit','Invitations','CodeHistory']};
let dbMemo_;

function setupExamIA_() {
  const p=PropertiesService.getScriptProperties();
  const owner=email_(Session.getEffectiveUser().getEmail());
  if(!p.getProperty('APP_URL')) p.setProperty('APP_URL','https://ulewis.github.io/ExamIA/');
  if(!p.getProperty('SESSION_SECRET')) p.setProperty('SESSION_SECRET',random_()+random_());
  const existing=p.getProperty('DB_ID');
  const ss=existing?SpreadsheetApp.openById(existing):SpreadsheetApp.create('ExamIA UPCH · Base de datos');
  if(!existing)p.setProperty('DB_ID',ss.getId());
  dbMemo_=ss;
  // Keep this key separate from session rotation. Never silently reset a populated history.
  const history=ss.getSheetByName('CodeHistory');
  if(!p.getProperty('CODE_HISTORY_KEY')){
    assert_(!history||history.getLastRow()<2,'Falta la clave de historial. Restaura la clave privada antes de continuar.');
    p.setProperty('CODE_HISTORY_KEY',random_()+random_());
  }
  assert_(history||!p.getProperty('CODE_HISTORY_STARTED'),'Restaura el historial de códigos antes de continuar.');
  // Upgrades provision missing sheets without touching existing rows.
  EXAMIA_.tables.forEach((n,i)=>{
    if(ss.getSheetByName(n))return;
    const sh=!existing&&i===0?ss.getSheets()[0].setName(n):ss.insertSheet(n);
    sh.getRange(1,1,1,2).setValues([['id','json']]);sh.setFrozenRows(1);
  });
  if(!p.getProperty('EVIDENCE_FOLDER_ID')) {
    const folder=DriveApp.createFolder('ExamIA UPCH · Evidencias privadas');
    folder.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.VIEW);
    p.setProperty('EVIDENCE_FOLDER_ID',folder.getId());
  }
  lock_(()=>{if(!read_('Users',owner)) write_('Users',owner,{email:owner,sub:null,
    name:owner,role:'administrador',active:true,revision:1});});
  ensureSchedule_();
  console.log('Configuración creada. DB_ID y carpeta están en Propiedades del script.');

}
function ensureSchedule_(){
  const existing=ScriptApp.getProjectTriggers();
  if(!existing.some(t=>t.getHandlerFunction()==='runMaintenance_'))
    ScriptApp.newTrigger('runMaintenance_').timeBased().everyDays(1).atHour(3).create();
  existing.filter(t=>t.getHandlerFunction()==='purgeEvidence_').forEach(t=>ScriptApp.deleteTrigger(t));
}
function config_(){
  const p=PropertiesService.getScriptProperties().getProperties();
  assert_(p.DB_ID&&p.SESSION_SECRET&&p.EVIDENCE_FOLDER_ID,'No se pudo abrir ExamIA. Inténtalo más tarde.');
  assert_(/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/(?:[A-Za-z0-9_.~-]+\/)*$/.test(p.APP_URL||''),'No se pudo abrir ExamIA. Inténtalo más tarde.');
  p.origin=p.APP_URL.match(/^https:\/\/[^/]+/)[0]; return p;
}
function assert_(ok,message){
  if(!ok){const error=new Error(message);error.examIA=true;throw error;}
}
// Provider errors may contain private resource IDs. Return only intentional messages.
function publicError_(err){
  return err?.examIA===true?err.message:'No se pudo completar la operación. Inténtalo de nuevo o consulta al administrador.';
}
function random_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function uuid_(v){assert_(typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),'Identificador inválido.');return v;}
function text_(v,max=2000){assert_(typeof v==='string'&&v.length<=max,'Texto inválido o demasiado largo.');return v;}
function number_(v,min,max){assert_(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max,'Número fuera de rango.');return v;}
function clone_(v){return JSON.parse(JSON.stringify(v));}
function lock_(fn){
  const l=LockService.getScriptLock();
  assert_(l.tryLock(5000),'BUSY: reintente la operación.');
  try{return fn();}
  finally{
    // Commit any buffered sheet writes before the next request takes the lock.
    try{if(dbMemo_)SpreadsheetApp.flush();}finally{l.releaseLock();}
  }
}
function sheet_(name){assert_(EXAMIA_.tables.includes(name),'Tabla no permitida.');if(!dbMemo_)dbMemo_=SpreadsheetApp.openById(config_().DB_ID);return dbMemo_.getSheetByName(name);}
function row_(sh,id){const n=sh.getLastRow();if(n<2)return null;return sh.getRange(2,1,n-1,1).createTextFinder(id).matchEntireCell(true).useRegularExpression(false).findNext();}
function read_(table,id){const sh=sheet_(table),r=row_(sh,id);return r?JSON.parse(sh.getRange(r.getRow(),2).getValue()):null;}
function putRows_(sh,first,rows){
  if(!rows.length)return;
  const max=sh.getMaxRows(),last=first+rows.length-1;
  if(last>max)sh.insertRowsAfter(max,Math.max(last-max,500));
  sh.getRange(first,1,rows.length,2).setValues(rows);
}
function write_(table,id,obj){
  const s=JSON.stringify(obj);assert_(s.length<=45000,'Registro demasiado grande.');
  const sh=sheet_(table),r=row_(sh,id);
  putRows_(sh,r?r.getRow():sh.getLastRow()+1,[[id,s]]);
  return obj;
}
function list_(table){const sh=sheet_(table),n=sh.getLastRow();return n<2?[]:sh.getRange(2,2,n-1,1).getValues().filter(r=>r[0]).map(r=>JSON.parse(r[0]));}
function prefix_(table,prefix){const sh=sheet_(table),n=sh.getLastRow();if(n<2)return [];return sh.getRange(2,1,n-1,1).createTextFinder('^'+prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).useRegularExpression(true).findAll().map(r=>JSON.parse(sh.getRange(r.getRow(),2).getValue()));}
function audit_(actor,action,id){write_('Audit',Utilities.getUuid(),{actor:actor.email,action,id,at:Date.now()});}
function email_(v){const e=text_(v,200).trim().toLowerCase();assert_(/^[a-z0-9][a-z0-9._+-]{0,63}@upch\.pe$/.test(e)&&!e.includes('..')&&!e.includes('.@'),'Solo se admiten correos @upch.pe.');return e;}
function teacher_(u){assert_(['docente','administrador'].includes(u.role),'Solo docentes o administradores.');}
function manages_(u,e){return !!e&&(u.role==='administrador'||(u.role==='docente'&&e.owner===u.email));}
function owns_(u,e){assert_(manages_(u,e),'No tiene permiso para este examen.');}
function assigned_(u,e){return manages_(u,e)||(e.published&&e.students.includes(u.email));}
function b64_(x){return Utilities.base64EncodeWebSafe(x).replace(/=+$/,'');}
function hash_(s){return b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));}
function sign_(s){return b64_(Utilities.computeHmacSha256Signature(s,config_().SESSION_SECRET));}
function equal_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function session_(u){const body=b64_(JSON.stringify({email:u.email,sub:u.sub,revision:u.revision,exp:Date.now()+EXAMIA_.sessionHours*3600000,nonce:random_()}));return body+'.'+sign_(body);}
function decodeSession_(token){
  assert_(typeof token==='string'&&token.length<3000,'AUTH: inicie sesión.');const parts=token.split('.');
  assert_(parts.length===2&&equal_(sign_(parts[0]),parts[1]),'AUTH: sesión inválida.');
  const padded=parts[0].padEnd(Math.ceil(parts[0].length/4)*4,'=');
  const data=JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString());
  return data;
}
function account_(data){
  assert_(Number.isFinite(data.exp)&&data.exp>Date.now(),'AUTH: sesión vencida.');
  const u=read_('Users',email_(data.email));
  assert_(u&&u.active&&u.sub&&u.sub===data.sub&&u.revision===data.revision,'AUTH: acceso revocado.');return u;
}
function auth_(token){return account_(decodeSession_(token));}
function escape_(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function page_(title,message){
  return HtmlService.createHtmlOutput('<!doctype html><html lang="es"><head><meta name="referrer" content="no-referrer"><style>body{font:17px/1.6 system-ui;padding:18px;background:#f5f5fc;color:#211f35}main{background:white;border:1px solid #e2e1ed;box-shadow:0 12px 45px #2b245011;border-radius:24px;max-width:530px;margin:13vh auto;padding:clamp(24px,5vw,48px)}h1{font-size:clamp(26px,5vw,34px);line-height:1.2;letter-spacing:-.045em}b{color:#5041c9}p{color:#56516d;margin-bottom:0}</style></head><body><main><b>ExamIA · UPCH</b><h1>'+escape_(title)+'</h1><p>'+escape_(message)+'</p></main></body></html>').setTitle(title).addMetaTag('viewport','width=device-width, initial-scale=1');
}
// Only the private code proof is cached. An evicted challenge fails closed.
function consumeMailBudget_(cache,key,limit,windowMs,gapMs){
  const now=Date.now(),times=JSON.parse(cache.get(key)||'[]').filter(t=>t>now-windowMs);
  assert_(times.length<limit,'Se alcanzó el límite de códigos. Inténtalo más tarde.');
  assert_(!times.length||now-times[times.length-1]>=gapMs,'Espera 60 segundos antes de pedir otro código.');
  times.push(now);
  cache.put(key,JSON.stringify(times),Math.ceil(windowMs/1000));
}
// Called under the script lock. Reserve permanently before sending, including failed deliveries.
// The ledger holds keyed fingerprints only, without codes, email addresses or links.
function newCode_(settings){
  const ledger=sheet_('CodeHistory');
  assert_(settings.CODE_HISTORY_KEY&&ledger&&(!settings.CODE_HISTORY_STARTED||ledger.getLastRow()>1),
    'No se pudo generar el código. Inténtalo más tarde.');
  for(let trial=0;trial<16;trial++){
    const bytes=Utilities.computeHmacSha256Signature('generate:'+random_(),settings.SESSION_SECRET);
    const n=bytes.slice(0,4).reduce((v,b)=>v*256+(b&255),0);
    if(n>=4200000000)continue;
    const code=String(n%100000000).padStart(8,'0');
    const fingerprint='otp:'+b64_(Utilities.computeHmacSha256Signature(code,settings.CODE_HISTORY_KEY));
    if(row_(ledger,fingerprint))continue;
    putRows_(ledger,ledger.getLastRow()+1,[[fingerprint,'{}']]);
    SpreadsheetApp.flush();
    if(!settings.CODE_HISTORY_STARTED)PropertiesService.getScriptProperties().setProperty('CODE_HISTORY_STARTED','1');
    return code;
  }
  assert_(false,'No se pudo reservar un código nuevo. Inténtalo más tarde.');
}
function requestCode_(p){
  const email=email_(p.email),challengeId=Utilities.getUuid(),cache=CacheService.getScriptCache();
  const key='login:'+hash_(email),expiresAt=Date.now()+600000;
  const challenge=lock_(()=>{
    const c=config_();
    const mailbox=email.split('+')[0].split('@')[0];
    consumeMailBudget_(cache,'budget:'+hash_(mailbox),5,3600000,60000);
    consumeMailBudget_(cache,'budget:global',150,600000,0);
    const user=read_('Users',email);
    // Return the same public response to avoid disclosing disabled accounts.
    if(user&&!user.active){cache.remove(key);return null;}
    assert_(MailApp.getRemainingDailyQuota()>0,'No hay envíos de correo disponibles. Consulta al administrador.');
    const code=newCode_(c);
    const proof=sign_('otp:'+email+':'+challengeId+':'+code);
    cache.put(key,JSON.stringify({challengeId,expiresAt,proof,remaining:5,revision:user?.revision||0}),600);
    return code;
  });
  if(challenge){
    try{
      MailApp.sendEmail({
        to:email,subject:'Código de acceso a ExamIA UPCH',name:'ExamIA UPCH',
        htmlBody:'<div style="font:16px/1.6 Arial,sans-serif;color:#211f35;max-width:490px;margin:16px auto;padding:26px;border:1px solid #e2e1ed;border-radius:18px;border-top:5px solid #5041c9"><b style="color:#5041c9">ExamIA UPCH</b><h2 style="margin-bottom:10px">Tu código de ingreso</h2><p style="padding:14px;font-size:28px;font-weight:bold;text-align:center;letter-spacing:4px;color:#403599;border-radius:12px;background:#f1efff">'+challenge+'</p><p>Ingresa este código en los próximos <b>10 minutos</b>. Solo puedes usarlo una vez.</p><p style="color:#605e78;font-size:14px">No lo compartas. Si no solicitaste el acceso, ignora este mensaje.</p></div>',
        body:'Tu código de acceso a ExamIA UPCH es '+challenge+'.\n\nEs válido por 10 minutos y solo se puede usar una vez. No lo compartas. Si no solicitaste el acceso, ignora este correo.'
      });
    }catch(err){
      lock_(()=>{if(JSON.parse(cache.get(key)||'{}').challengeId===challengeId)cache.remove(key);});
      assert_(false,'No se pudo enviar el código. Espera un minuto y vuelve a intentarlo.');
    }
  }
  return {challengeId,expiresAt};
}
function verifyCode_(p){
  const email=email_(p.email),key='login:'+hash_(email),cache=CacheService.getScriptCache();
  const invalid='Código no válido o vencido. Comprueba tu correo o solicita un código nuevo.';
  return lock_(()=>{
    const c=JSON.parse(cache.get(key)||'null');
    assert_(c&&c.challengeId===p.challengeId&&c.expiresAt>Date.now()&&c.remaining>0,invalid);
    if(typeof p.code!=='string'||!/^\d{8}$/.test(p.code)||
       !equal_(c.proof,sign_('otp:'+email+':'+c.challengeId+':'+p.code))){
      if(--c.remaining===0)cache.remove(key);
      else cache.put(key,JSON.stringify(c),Math.max(1,Math.ceil((c.expiresAt-Date.now())/1000)));
      assert_(false,invalid);
    }
    // Consume before issuing a session. The server alone selects the role.
    cache.remove(key);
    const u=read_('Users',email)||{email,name:email,role:'estudiante',active:true,revision:0};
    assert_(u.active&&c.revision===u.revision,invalid);
    if(!u.sub){
      u.sub=Utilities.getUuid();
      u.revision=Math.max(u.revision,1);
      write_('Users',email,u);
    }
    return {token:session_(u),user:{email,name:u.name,role:u.role},serverNow:Date.now()};
  });
}
function doGet(e){
  try{const q=e&&e.parameter||{};
    if(q.mode==='bridge'){
      const c=config_();assert_(/^[a-f0-9]{64}$/.test(q.nonce||''),'Canal inválido.');
      const t=HtmlService.createTemplateFromFile('Bridge');t.origin=JSON.stringify(c.origin);t.nonce=JSON.stringify(q.nonce);
      return t.evaluate().setTitle('ExamIA · Canal de datos').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    if(q.mode==='sesion')return page_('Sesión de Google confirmada','Puedes cerrar esta pestaña. Vuelve a la pestaña donde abriste ExamIA y pulsa «Comprobar sesión» para continuar con tu correo UPCH.');
    config_();
    return HtmlService.createHtmlOutputFromFile('Staff').setTitle('ExamIA UPCH · Panel docente')
      .addMetaTag('viewport','width=device-width, initial-scale=1');
  }catch(err){return page_('No se completó la solicitud',publicError_(err));}
}
function doPost(e){
  let result;try{assert_(e&&e.postData&&e.postData.contents.length<=360000,'Solicitud demasiado grande.');result=rpc(JSON.parse(e.postData.contents));}
  catch(err){result={ok:false,error:err?.examIA===true?err.message:'Solicitud inválida.'};}
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
/** The only remote callable business endpoint. Only the two access-code actions precede the UPCH session. Google login is enforced by deployment. */
function rpc(request){
  try{
    assert_(request&&typeof request==='object'&&JSON.stringify(request).length<=360000,'Solicitud inválida.');
    const p=request.payload||{},action=request.action;
    assert_(typeof action==='string'&&typeof p==='object'&&!Array.isArray(p),'Solicitud inválida.');
    if(action==='requestCode'||action==='verifyCode'){
      const data=action==='requestCode'?requestCode_(p):verifyCode_(p);
      return {ok:true,data,serverNow:Date.now()};
    }
    const claims=decodeSession_(request.token);
    let u;
    const routes={
      me:()=>({user:{email:u.email,name:u.name,role:u.role},version:EXAMIA_.version,serverNow:Date.now()}),
      logout:()=>{u.revision++;write_('Users',u.email,u);return true;},
      users:()=>{assert_(u.role==='administrador','Solo administrador.');return list_('Users').map(({email,name,role,active})=>({email,name,role,active}));},
      setUser:()=>setUser_(u,p),
      maintenanceStatus:()=>maintenanceStatus_(u),
      exams:()=>exams_(u),
      saveExam:()=>saveExam_(u,p),
      invitations:()=>inviteList_(u,p),
      sendInvites:()=>sendInvites_(u,p),
      resolveInvite:()=>resolveInvite_(u,p),
      prepare:()=>prepare_(u,p),
      start:()=>start_(u,p),
      sync:()=>sync_(u,p),
      submit:()=>submit_(u,p),
      attempts:()=>attempts_(u),
      review:()=>review_(u,p),
      grade:()=>manualGrade_(u,p),
      upload:()=>upload_(u,p),
      image:()=>image_(u,p)
    };
    assert_(Object.prototype.hasOwnProperty.call(routes,action),'Operación no permitida.');
    // Verify the signature before locking. Check the current role, expiration
    // and revocation once under the same lock that guards the actual write.
    const mutates=['logout','setUser','saveExam','start','sync','submit','grade'].includes(action);
    const execute=()=>{u=account_(claims);return routes[action]();};
    const data=mutates?lock_(execute):execute();
    return {ok:true,data,serverNow:Date.now()};
  }catch(err){return {ok:false,error:publicError_(err),serverNow:Date.now()};}
}
function setUser_(actor,p){
  assert_(actor.role==='administrador','Solo administrador.');const email=email_(p.email);
  assert_(['administrador','docente','estudiante'].includes(p.role)&&typeof p.active==='boolean','Rol o estado inválido.');
  assert_(email!==actor.email||p.role==='administrador'&&p.active,'No puede quitarse su propio acceso de administrador.');
  const u=read_('Users',email)||{email,sub:null,name:email,revision:0};
  u.role=p.role;u.active=p.active;u.revision++;write_('Users',email,u);audit_(actor,'user.updated',email);return {email,role:u.role,active:u.active};
}
function publicExam_(e,u,view='catalog'){
  const x=clone_(e);
  x.questionCount=x.questions.length;
  x.totalPoints=Math.round(x.questions.reduce((sum,q)=>sum+q.points,0)*100)/100;
  x.opensAt=x.opensAt??null;x.closesAt=x.closesAt??null;x.instructions=x.instructions||'';
  if(view!=='catalog'||!manages_(u,e)){
    delete x.students;
    // Only a timed attempt receives the question text, never its answer keys.
    x.questions=view==='attempt'?x.questions.map(({correct,...q})=>q):[];
  }
  return x;
}
function exams_(u){
  const active=new Map();
  if(u.role!=='administrador'){
    for(const a of list_('Attempts')){
      if(a.student===u.email&&!a.preview&&a.status==='running'&&a.deadlineAt>Date.now())active.set(a.examId,a);
    }
  }
  const exams=[];
  for(const current of list_('Exams')){
    const a=active.get(current.id);
    if(!a&&!assigned_(u,current))continue;
    // Preserve the exact rules accepted when an in-progress attempt started.
    const e=a&&!manages_(u,current)?read_('Versions',a.versionKey):current;
    if(e)exams.push(publicExam_(e,u));
  }
  return exams;
}
function timestamp_(value){
  if(value==null)return null;
  assert_(Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000,'La fecha del examen no es válida.');
  return value;
}
function saveExam_(u,p){
  teacher_(u);const raw=p.exam;assert_(raw&&typeof raw==='object','Examen requerido.');
  const id=raw.id?uuid_(raw.id):Utilities.getUuid(),old=read_('Exams',id);
  if(old){owns_(u,old);assert_(raw.revision===old.revision,'El examen cambió. Recargue antes de editar.');}
  const opensAt=timestamp_(raw.opensAt),closesAt=timestamp_(raw.closesAt);
  assert_(opensAt===null||closesAt===null||opensAt<closesAt,'La apertura debe ser anterior al cierre.');
  assert_(Number.isInteger(raw.minutes),'Use minutos enteros.');
  for(const field of ['published','resultsReleased','archived']){
    assert_(raw[field]===undefined||typeof raw[field]==='boolean','Estado de publicación no válido.');
  }
  assert_(Array.isArray(raw.questions)&&raw.questions.length>=1&&raw.questions.length<=50,'Use de 1 a 50 preguntas.');
  const seen=new Set();const questions=raw.questions.map(q=>{
    const qid=uuid_(q.id);assert_(!seen.has(qid),'Preguntas duplicadas.');seen.add(qid);
    assert_(['text','choice','boolean'].includes(q.type),'Tipo de pregunta inválido.');
    const out={id:qid,type:q.type,text:text_(q.text,3000),points:number_(q.points,.1,100)};assert_(out.text.trim(),'Escribe el enunciado de cada pregunta.');
    out.options=q.type==='text'?[]:(assert_(Array.isArray(q.options)&&q.options.length>=2&&q.options.length<=8,'Alternativas inválidas.'),q.options.map(o=>text_(o,1000)));
    assert_(Number.isInteger(q.points*10),'Use como máximo un decimal para el puntaje.');
    if(q.type!=='text'){
      assert_(Number.isInteger(q.correct)&&q.correct>=0&&q.correct<out.options.length&&out.options.every(o=>o.trim()),'Clave o alternativas inválidas.');
      assert_(q.type!=='boolean'||out.options.length===2,'Verdadero o falso requiere dos alternativas.');
      assert_(new Set(out.options.map(o=>o.trim().toLowerCase())).size===out.options.length,'Hay alternativas repetidas.');
      out.correct=q.correct;
    }
    return out;
  });
  const s=raw.settings||{},settings={};
  for(const key of ['camera','images','screen','tabs','clipboard','blockPaste','fullscreen']){
    assert_(s[key]===undefined||typeof s[key]==='boolean','Opción de supervisión no válida.');
    settings[key]=s[key]===true;
  }
  settings.ai=settings.camera;settings.images=settings.camera&&settings.images;settings.interval=number_(s.interval??30,15,120);
  assert_(Number.isInteger(settings.interval),'Use segundos enteros para las capturas.');
  assert_(Array.isArray(raw.students)&&raw.students.length<=300,'Incluya la lista de estudiantes (máximo 300).');
  const students=[...new Set(raw.students.map(email_))];assert_(!raw.published||students.length>0,'Asigne estudiantes antes de publicar.');
  if(raw.archived)assert_(old&&!old.published&&!raw.published&&!students.length&&!old.students.length,
    'Solo puedes archivar borradores sin destinatarios.');
  const e={id,archived:raw.archived===true,owner:old?old.owner:u.email,title:text_(raw.title,200),course:text_(raw.course??'',200),opensAt,closesAt,
    instructions:text_(raw.instructions??'',3000),minutes:number_(raw.minutes,1,360),published:raw.published===true,
    resultsReleased:raw.resultsReleased===true,students,settings,questions,revision:(old?old.revision:0)+1,updatedAt:Date.now()};
  assert_(e.title.trim()&&JSON.stringify(e).length<=30000,'Título vacío o examen demasiado grande (30 000 caracteres).');
  if(old&&old.students.some(email=>!students.includes(email)))revokeInvites_(old,e);
  write_('Versions',id+':'+e.revision,e);write_('Exams',id,e);audit_(u,'exam.saved',id);return publicExam_(e,u);
}
function attempt_(u,id,teacherOnly=false){const a=read_('Attempts',uuid_(id));assert_(a,'Intento no encontrado.');
  const e=read_('Versions',a.versionKey);assert_(e,'No se encontró la versión del examen.');
  if(teacherOnly){teacher_(u);owns_(u,e);}else assert_(u.email===a.student||manages_(u,e),'No tiene acceso al intento.');return {a,e};}
function canSeeGrade_(a,current){
  return !!(current?.resultsReleased&&a.status!=='running'&&a.score?.pending===0);
}
function safeAttempt_(u,a,e){
  const x=clone_(a),answers=read_('Answers',a.id)||{answers:{}};
  x.exam=publicExam_(e,u,'attempt');x.answers=answers.answers;x.serverNow=Date.now();
  delete x.review;delete x.manual;
  if(!manages_(u,e)&&!canSeeGrade_(a,read_('Exams',e.id))){
    delete x.score;delete x.feedback;
  }
  return x;
}
function previous_(u,e){
  const preview=manages_(u,e);
  return list_('Attempts').find(a=>a.examId===e.id&&a.student===u.email&&
    !!a.preview===preview&&(!preview||a.versionKey===e.id+':'+e.revision));
}
function checkWindow_(e,now){
  assert_(e.opensAt==null||now>=e.opensAt,'El examen aún no está abierto.');
  assert_(e.closesAt==null||now<e.closesAt,'El plazo del examen ha terminado.');
}
function prepare_(u,p){
  const e=read_('Exams',uuid_(p.examId));assert_(e,'Examen no disponible.');
  const a=previous_(u,e);
  assert_(a||assigned_(u,e),'Examen no disponible.');
  assert_(!a||a.preview||!p.inviteToken,'Este enlace ya fue utilizado. Consulta el intento desde Mis exámenes.');
  if(!a&&!manages_(u,e)){checkWindow_(e,Date.now());requireInvite_(u,p,e);}
  const priorStatus=a?.status==='running'&&Date.now()>=a.deadlineAt?'expired':a?.status||null;
  return {exam:publicExam_(a?read_('Versions',a.versionKey):e,u,'prepare'),priorStatus};
}
// The browser reports its device class and logical display count. This is not independent
// hardware verification and must never prevent saving or submitting answers.
function requireStudentDevice_(p){
  assert_(p.deviceClass==='desktop','Para iniciar o reanudar, usa una computadora de escritorio o una laptop.');
  assert_(p.displayCount===1,'Para iniciar o reanudar, verifica que haya una sola pantalla activa.');
}
function start_(u,p){
  const e=read_('Exams',uuid_(p.examId));assert_(e,'Examen no disponible para esta cuenta.');
  const prior=previous_(u,e);
  if(prior){
    assert_(prior.preview||!p.inviteToken,'Este enlace ya fue utilizado. Consulta el intento desde Mis exámenes.');
    const version=read_('Versions',prior.versionKey);
    if(prior.status==='running'&&Date.now()>=prior.deadlineAt)finalize_(prior,version,'expired');
    if(prior.status==='running'&&!prior.preview){
      requireStudentDevice_(p);
      prior.displayReportedAt=Date.now();
      write_('Attempts',prior.id,prior);
    }
    return safeAttempt_(u,prior,version);
  }
  assert_(assigned_(u,e),'Examen no disponible para esta cuenta.');
  assert_(p.consent===true,'Debe aceptar el aviso de supervisión.');
  assert_(p.revision===e.revision,'El examen cambió. Vuelva a prepararlo antes de iniciar.');
  const now=Date.now(),preview=manages_(u,e);
  if(!preview){checkWindow_(e,now);requireInvite_(u,p,e);requireStudentDevice_(p);}
  const limit=now+e.minutes*60000;
  const a={id:Utilities.getUuid(),examId:e.id,versionKey:e.id+':'+e.revision,title:e.title,owner:e.owner,student:u.email,startedAt:now,
    deadlineAt:!preview&&e.closesAt!=null?Math.min(limit,e.closesAt):limit,
    status:'running',lastSeq:-1,eventCount:0,imageCount:0,consentAt:now,consentVersion:EXAMIA_.version,manual:{},review:{state:'Pendiente',note:''},preview};
  if(!preview){
    a.deviceClassAtStart=p.deviceClass;
    a.displayCountAtStart=p.displayCount;
    a.displayReportedAt=now;
  }
  write_('Attempts',a.id,a);write_('Answers',a.id,{answers:{}});
  if(!preview)consumeInvite_(u,e,a);
  return safeAttempt_(u,a,e);
}
function answers_(input,e){
  assert_(input&&typeof input==='object'&&!Array.isArray(input)&&JSON.stringify(input).length<=28000,'Respuestas demasiado grandes (28 000 caracteres).');const out={};
  for(const q of e.questions){if(!Object.prototype.hasOwnProperty.call(input,q.id))continue;const v=input[q.id];
    if(q.type==='text')out[q.id]=text_(v,8000);else{assert_(Number.isInteger(v)&&v>=0&&v<q.options.length,'Alternativa inválida.');out[q.id]=v;}}
  return out;
}
function event_(raw){
  const out={id:uuid_(raw.id),type:text_(raw.type,60),label:text_(raw.label||raw.type,140),detail:text_(raw.detail||'',600),level:raw.level==='attention'?'attention':'info',
    at:number_(raw.at,0,1e15),receivedAt:Date.now(),clientReported:true};
  for(const k of ['durationMs','question','characters'])if(raw[k]!==undefined&&raw[k]!==null)out[k]=number_(raw[k],0,1e12);
  return out;
}
// Called under the same script lock as sync. Do one lookup and one append
// per packet, even if a reconnect flushes thirty events in one request.
function storeEvents_(a,events){
  if(!events.length)return;
  const entries=new Map(events.map(event=>[a.id+':'+event.id,event]));
  const sh=sheet_('Events'),last=sh.getLastRow();
  if(last>1){
    // Both pieces of the keys are validated UUIDs, not arbitrary regex input.
    const pattern='^('+[...entries.keys()].join('|')+')$';
    const existing=sh.getRange(2,1,last-1,1).createTextFinder(pattern).useRegularExpression(true).findAll();
    for(const match of existing){
      const [key,json]=sh.getRange(match.getRow(),1,1,2).getValues()[0];
      const update=entries.get(key);if(!update)continue;
      entries.delete(key);
      // A return-to-focus can complete the duration of a previously recorded
      // absence. A retry must not rewrite the original label or receipt time.
      const old=JSON.parse(json);
      if(old.type==='outside'&&old.durationMs==null&&update.durationMs!=null){
        old.durationMs=update.durationMs;
        sh.getRange(match.getRow(),2).setValues([[JSON.stringify(old)]]);
      }
    }
  }
  const rows=[...entries].slice(0,Math.max(0,EXAMIA_.maxEvents-a.eventCount))
    .map(([key,event])=>[key,JSON.stringify(event)]);
  putRows_(sh,last+1,rows);
  a.eventCount+=rows.length;
}
function sync_(u,p){
  const {a,e}=attempt_(u,p.attemptId);assert_(a.student===u.email,'Solo el estudiante puede guardar sus respuestas.');
  assert_(Number.isSafeInteger(p.seq)&&p.seq>=0,'Secuencia inválida.');const now=Date.now(),late=now>=a.deadlineAt,stale=p.seq<=a.lastSeq;
  // Validate the entire batch before applying any writes. Retries use the same seq and event IDs.
  const newAnswers=answers_(p.answers||{},e),events=p.events||[];assert_(Array.isArray(events)&&events.length<=30,'Máximo 30 eventos por lote.');
  const clean=events.map(event_);
  if(a.status==='running'&&!late&&p.seq>a.lastSeq){write_('Answers',a.id,{answers:newAnswers});a.lastSeq=p.seq;a.lastSavedAt=now;}
  if(now<=a.deadlineAt+600000)storeEvents_(a,clean);
  if(a.status==='running'&&late)finalize_(a,e,'expired');else write_('Attempts',a.id,a);
  return {status:a.status,stale,acceptedSeq:a.lastSeq,lastSavedAt:a.lastSavedAt||null,deadlineAt:a.deadlineAt,lateAnswersRejected:late,serverNow:now};
}
function score_(a,e){
  const answers=read_('Answers',a.id)?.answers||{};let total=0,max=0,pending=0;
  for(const q of e.questions){max+=q.points;if(q.type==='text'){if(Object.prototype.hasOwnProperty.call(a.manual||{},q.id))total+=a.manual[q.id];else pending++;}
    else if(answers[q.id]===q.correct)total+=q.points;}
  return {total:Math.round(total*100)/100,max:Math.round(max*100)/100,pending};
}
function finalize_(a,e,status){
  a.status=status;a.submittedAt=status==='expired'?a.deadlineAt:Date.now();a.score=score_(a,e);a.receipt=a.receipt||Utilities.getUuid();write_('Attempts',a.id,a);return a;
}
function submit_(u,p){
  const {a,e}=attempt_(u,p.attemptId);assert_(a.student===u.email,'Solo el titular puede entregar.');
  if(a.status==='running'){
    if(Date.now()<a.deadlineAt){
      assert_(p.seq>=a.lastSeq,'Ya existe un guardado más reciente. Vuelve a abrir el examen antes de entregar.');
      if(p.seq===a.lastSeq){
        const stored=read_('Answers',a.id)?.answers||{};
        assert_(JSON.stringify(answers_(p.answers||{},e))===JSON.stringify(stored),'Hay respuestas más recientes. Vuelve a abrir el examen.');
      }
    }
    sync_(u,p);
    const latest=read_('Attempts',a.id);
    if(latest.status==='running')finalize_(latest,e,'submitted');
  }
  return safeAttempt_(u,read_('Attempts',a.id),e);
}
function attempts_(u){
  const currentExams=new Map();
  const visible=list_('Attempts').filter(a=>a.student===u.email||manages_(u,a));
  return visible.map(a=>{
    if(a.status==='running'&&Date.now()>=a.deadlineAt){
      a=lock_(()=>{
        const current=read_('Attempts',a.id);
        return current.status==='running'?finalize_(current,read_('Versions',current.versionKey),'expired'):current;
      });
    }
    const out={id:a.id,examId:a.examId,title:a.title,student:a.student,status:a.status,
      startedAt:a.startedAt,deadlineAt:a.deadlineAt,submittedAt:a.submittedAt??null,
      preview:a.preview,eventCount:a.eventCount,imageCount:a.imageCount,receipt:a.receipt||null};
    const canManage=manages_(u,a);
    if(canManage)out.reviewState=a.review?.state||'Pendiente';
    else if(!currentExams.has(a.examId))currentExams.set(a.examId,read_('Exams',a.examId));
    if(canManage||canSeeGrade_(a,currentExams.get(a.examId))){
      if(a.score)out.score=a.score;
      out.feedback=a.feedback||'';
    }
    return out;
  });
}
function review_(u,p){const {a,e}=attempt_(u,p.attemptId,true);return {...a,exam:e,answers:read_('Answers',a.id)?.answers||{},events:prefix_('Events',a.id+':').sort((x,y)=>x.at-y.at),
  media:prefix_('Evidence',a.id+':').filter(m=>m.status==='ready'&&m.expiresAt>Date.now()).map(({fileId,...m})=>m),serverNow:Date.now()};}
function manualGrade_(u,p){
  const {a,e}=attempt_(u,p.attemptId,true);assert_(a.status!=='running','Finalice el intento antes de calificar.');
  const manual={};for(const q of e.questions)if(q.type==='text'&&Object.prototype.hasOwnProperty.call(p.manual||{},q.id))manual[q.id]=number_(p.manual[q.id],0,q.points);
  assert_(['Pendiente','Justificada','Requiere revisión'].includes(p.state),'Estado de revisión inválido.');
  if(p.feedback!==undefined)a.feedback=text_(p.feedback,4000);
  a.manual=manual;a.review={state:p.state,note:text_(p.note||'',4000),reviewer:u.email,at:Date.now()};a.score=score_(a,e);
  write_('Attempts',a.id,a);audit_(u,'attempt.graded',a.id);return a.score;
}
function upload_(u,p){
  const {a,e}=attempt_(u,p.attemptId);assert_(a.student===u.email,'Solo el titular puede enviar evidencia.');
  assert_(Date.now()<=a.deadlineAt+600000,'Plazo de recepción de evidencias terminado.');
  assert_(['camera','screen'].includes(p.kind)&&(p.kind==='camera'?e.settings.camera&&e.settings.images:e.settings.screen),'Fuente de evidencia no autorizada.');
  const id=uuid_(p.id),key=a.id+':'+id,eventId=uuid_(p.eventId),at=number_(p.at,0,1e15);text_(p.data,250000);
  assert_(/^[A-Za-z0-9+/]+={0,2}$/.test(p.data),'Base64 inválido.');const bytes=Utilities.base64Decode(p.data);
  assert_(bytes.length>3&&bytes.length<=EXAMIA_.imageBytes&&(bytes[0]&255)===255&&(bytes[1]&255)===216&&(bytes[2]&255)===255,'Solo JPEG hasta 180 KiB.');
  const existing=lock_(()=>{
    const old=read_('Evidence',key);if(old?.status==='ready')return old;
    assert_(!old||old.reservedAt<Date.now()-120000,'BUSY: imagen en proceso.');
    const current=read_('Attempts',a.id);assert_(current.imageCount<EXAMIA_.maxImages||old,'Límite de 120 imágenes alcanzado.');
    if(!old){current.imageCount++;write_('Attempts',a.id,current);}
    write_('Evidence',key,{id,attemptId:a.id,eventId,kind:p.kind,at,receivedAt:Date.now(),expiresAt:Date.now()+EXAMIA_.retentionDays*86400000,status:'pending',reservedAt:Date.now()});return null;
  });
  if(existing)return {id:existing.id,stored:true};
  let file;
  try{
    file=DriveApp.getFolderById(config_().EVIDENCE_FOLDER_ID).createFile(Utilities.newBlob(bytes,'image/jpeg',a.id+'_'+id+'.jpg'));
    const meta=lock_(()=>{const m=read_('Evidence',key);m.status='ready';m.fileId=file.getId();m.bytes=bytes.length;write_('Evidence',key,m);return m;});
    return {id:meta.id,stored:true,expiresAt:meta.expiresAt};
  }catch(err){if(file)file.setTrashed(true);throw err;}
}
function image_(u,p){
  const {a}=attempt_(u,p.attemptId,true),m=read_('Evidence',a.id+':'+uuid_(p.id));
  assert_(m&&m.status==='ready'&&m.expiresAt>Date.now(),'Imagen no disponible o caducada.');
  return {id:m.id,kind:m.kind,data:Utilities.base64Encode(DriveApp.getFileById(m.fileId).getBlob().getBytes())};
}
/** Daily retention: move expired images to Drive trash; downloaded copies are unaffected. */
function purgeEvidence_(until=Infinity){
  const now=Date.now();let trashed=0,failed=0;
  const expired=list_('Evidence').filter(m=>m.status==='ready'&&m.expiresAt<=now);
  for(const m of expired){
    if(trashed>=200||Date.now()>=until)break;
    try{
      DriveApp.getFileById(m.fileId).setTrashed(true);
      lock_(()=>{m.status='expired';delete m.fileId;write_('Evidence',m.attemptId+':'+m.id,m);});
      trashed++;
    }catch(err){failed++;console.warn('No se pudo retirar una evidencia vencida.');}
  }
  return {trashed,failed,pending:expired.length-trashed};
}
