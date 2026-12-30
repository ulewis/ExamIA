/* Unit tests with in-memory Apps Script doubles. No Google account is contacted. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

/** One isolated spreadsheet, invitation outbox and file store per process/test.
 * Pass a simulated clock for deterministic unit tests, leave it unset for the
 * loopback integration server. Google services are never contacted.
 */
function createGoogleFixture({ now = Date.now, logger = console } = {}) {
  const mail = { quota: 1000, error: false };
  const outbox=[],triggers=[];
  const setupOwner=(process.env.EXAMIA_TEST_ADMIN||'admin@upch.pe').trim().toLowerCase();
  const props={};
  const tables=new Map(),files=new Map(),cache=new Map();
  class Range {
   constructor(sh,r,c,n=1,m=1){Object.assign(this,{sh,r,c,n,m});}
   getRow(){return this.r;}
   getValue(){return this.getValues()[0][0];}
   getValues(){return Array.from({length:this.n},(_,i)=>Array.from({length:this.m},(_,j)=>this.sh.rows[this.r+i-1]?.[this.c+j-1]??''));}
   setValues(values){values.forEach((row,i)=>{this.sh.rows[this.r+i-1]??=[];row.forEach((v,j)=>this.sh.rows[this.r+i-1][this.c+j-1]=v);});return this;}
   createTextFinder(query){const range=this;return {query,regex:false,exact:false,matchEntireCell(x){this.exact=x;return this;},useRegularExpression(x){this.regex=x;return this;},findAll(){const matches=[];range.getValues().forEach((r,i)=>{const value=String(r[0]);if(this.regex?new RegExp(this.query).test(value):this.exact?value===this.query:value.includes(this.query))matches.push(new Range(range.sh,range.r+i,range.c));});return matches;},findNext(){return this.findAll()[0]||null;}};}
  }
  class Sheet {constructor(name){this.name=name;this.rows=[['id','json']];this.maxRows=2;}getLastRow(){return this.rows.length;}
   setName(name){tables.delete(this.name);this.name=name;tables.set(name,this);return this;}
   getMaxRows(){return this.maxRows;}
   insertRowsAfter(at,count){assert.equal(at,this.maxRows);this.maxRows+=count;}
   setFrozenRows(n){assert.equal(n,1);}getRange(...args){return new Range(this,...args);}}
  function table(name){if(!tables.has(name))tables.set(name,new Sheet(name));return tables.get(name);}
  function blob(bytes,mime,name){const b=Buffer.isBuffer(bytes)?bytes:typeof bytes==='string'?Buffer.from(bytes):Buffer.from(bytes.map(v=>v&255));return {getBytes:()=>[...b],getDataAsString:()=>b.toString(),mime,name};}
  const spreadsheet={
    getId:()=>'test-db',getSheetByName:name=>tables.get(name)||null,
    getSheets:()=>[...tables.values()],insertSheet:table
  };
  const context={console:logger,Date:class extends Date{static now(){return now();}},Set,Map,JSON,Object,Array,Number,String,Math,RegExp,Error,
   PropertiesService:{getScriptProperties:()=>({getProperties:()=>({...props}),getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
   SpreadsheetApp:{
    create(){assert.equal(tables.size,0);table('first');return spreadsheet;},
    openById:id=>{assert.equal(id,props.DB_ID);return spreadsheet;},flush(){}
   },
   Session:{getEffectiveUser:()=>({getEmail:()=>setupOwner})},
   ScriptApp:{getProjectTriggers:()=>triggers,newTrigger(handler){
    return {timeBased(){return this;},everyDays(v){assert.equal(v,1);return this;},
      atHour(v){assert.equal(v,3);return this;},create(){triggers.push({getHandlerFunction:()=>handler});}};
   }},
   MailApp:{getRemainingDailyQuota:()=>mail.quota,sendEmail:msg=>{
     if(mail.error)throw new Error('simulated transport error');
     assert.ok(msg.to&&msg.body&&msg.subject);outbox.push(msg);mail.quota--;
   }},
   ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})},
   LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
   Utilities:{formatDate:(d,zone,format)=>{
     assert.equal(zone,'America/Lima');assert.equal(format,'dd/MM/yyyy HH:mm');
     return d.toLocaleString('es-PE',{timeZone:zone});},getUuid:()=>crypto.randomUUID(),base64EncodeWebSafe:x=>Buffer.from(typeof x==='string'?x:x.map(v=>v&255)).toString('base64url'),base64Encode:x=>Buffer.from(x.map(v=>v&255)).toString('base64'),base64Decode:x=>[...Buffer.from(x,'base64')],base64DecodeWebSafe:x=>[...Buffer.from(x,'base64url')],newBlob:blob,computeHmacSha256Signature:(s,k)=>[...crypto.createHmac('sha256',k).update(s).digest()],computeDigest:(_,s)=>[...crypto.createHash('sha256').update(s).digest()],DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},
   DriveApp:{Access:{PRIVATE:'private'},Permission:{VIEW:'view'},
   createFolder:()=>({getId:()=>'private-folder',setSharing(access,permission){assert.equal(access,'private');assert.equal(permission,'view');}}),
   getFolderById:()=>({createFile:b=>{const key=crypto.randomUUID();const f={blob:b,trashed:false,getId:()=>key,getBlob:()=>b,setTrashed(v){this.trashed=v;}};files.set(key,f);return f;}}),getFileById:key=>files.get(key)},
   CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
   HtmlService:{createHtmlOutput:html=>({html,setTitle(){return this;},addMetaTag(){return this;}})}
  };
  vm.createContext(context);
  for(const script of ['Code.gs','Invitations.gs','Maintenance.gs']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../apps-script',script),'utf8'),context,{filename:script});
  }
  context.setupExamIA_();
  return { context, mail, outbox, triggers, setupOwner, props, tables, table, files, cache };
}
module.exports = { createGoogleFixture };
