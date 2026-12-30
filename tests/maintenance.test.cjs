/* Run with node --test tests/maintenance.test.cjs. Services stay in memory. */
const test=require('node:test');
const assert=require('node:assert/strict');
const {createGoogleFixture}=require('./google-fixture.cjs');

const now=1800000000000;
function fixture(){
  let clock=now;
  const f=createGoogleFixture({now:()=>clock,logger:{log(){},warn(){}}}),c=f.context;
  const admin={role:'administrador'};
  c.write_('Versions','v1',{questions:[
    {id:'a',type:'choice',correct:1,points:12},{id:'b',type:'text',points:8}
  ]});
  function attempt(id,overrides={}){
    c.write_('Attempts',id,{id,deadlineAt:now-1,status:'running',versionKey:'v1',...overrides});
    c.write_('Answers',id,{answers:{a:1,b:'Respuesta de prueba'}});
  }
  function image(id,status='ready',expiresAt=now){
    const file=c.DriveApp.getFolderById().createFile('image');
    c.write_('Evidence','old:'+id,{id,attemptId:'old',fileId:file.getId(),status,expiresAt});
    return file;
  }
  return {...f,c,attempt,image,advance:ms=>{clock+=ms;},status:()=>c.maintenanceStatus_(admin)};
}

test('setup installs one daily job and only the administrator can read the report',()=>{
  const {c,setupOwner,triggers}=fixture();
  c.setupExamIA_();
  assert.deepEqual(triggers.map(t=>t.getHandlerFunction()),['runMaintenance_']);
  const read=token=>c.rpc({action:'maintenanceStatus',token});
  assert.equal(read('').ok,false);
  for(const role of ['estudiante','docente','administrador']){
    const u={email:setupOwner,sub:'test',role,active:true,revision:1};
    c.write_('Users',u.email,u);
    const token=c.session_(u),response=read(token);
    assert.equal(response.ok,role==='administrador');
    assert.equal(c.rpc({action:'runMaintenance_',token}).ok,false);
    if(response.ok){
      assert.equal(response.data.status,'never');
      assert.equal(response.data.lastRunAt,null);
      assert.equal(response.data.triggerActive,true);
    }
  }
});

test('expires due attempts once, preserves grades, queued sends and permanent history',()=>{
  const {c,attempt,image,props,status,outbox,table}=fixture();
  attempt('old');attempt('live',{deadlineAt:now+1});
  attempt('graded',{status:'submitted',score:{total:19,max:20,pending:0},receipt:'verified'});
  const graded=c.read_('Attempts','graded');
  c.write_('Invitations','queue',{status:'pending'});
  c.write_('CodeHistory','otp:proof',{});
  props.CODE_HISTORY_STARTED='1';
  const fixed=['Answers','Invitations','CodeHistory'].map(n=>table(n).rows);
  const before=JSON.stringify(fixed);
  const expired=image('expired'),future=image('future','ready',now+1),upload=image('upload','pending');
  c.runMaintenance_();
  const r=status(),old=c.read_('Attempts','old');
  assert.equal(r.status,'ok');assert.equal(r.tablesOk,10);assert.equal(r.tablesTotal,10);
  assert.equal(r.lastRunAt,now);assert.equal(r.quota,1000);
  assert.equal(r.expired,1);assert.equal(r.pendingAttempts,0);
  assert.equal(old.status,'expired');assert.ok(old.receipt);assert.equal(old.submittedAt,now-1);
  assert.deepEqual(old.score,{total:12,max:20,pending:1});
  assert.equal(r.trashed,1);assert.equal(r.pending,0);assert.equal(r.failed,0);
  assert.equal(expired.trashed,true);assert.equal(future.trashed,false);assert.equal(upload.trashed,false);
  c.runMaintenance_();
  assert.equal(status().expired,0);assert.equal(status().trashed,0);
  assert.deepEqual(c.read_('Attempts','old'),old);
  assert.deepEqual(c.read_('Attempts','graded'),graded);
  assert.equal(c.read_('Attempts','live').status,'running');
  assert.equal(JSON.stringify(fixed),before);assert.equal(outbox.length,0);
});

test('rechecks a concurrent submission under lock and leaves incomplete records alone',()=>{
  const {c,attempt,status}=fixture();
  attempt('submitted');attempt('missing',{versionKey:'gone'});attempt('ok');
  const list=c.list_;
  c.list_=name=>{
    const rows=list(name);
    if(name==='Attempts')attempt('submitted',{status:'submitted',receipt:'original'});
    return rows;
  };
  let held=false;
  c.LockService.getScriptLock=()=>({tryLock(){held=true;return true;},releaseLock(){held=false;}});
  const finalize=c.finalize_;
  c.finalize_=(...args)=>{assert.equal(held,true);return finalize(...args);};
  c.runMaintenance_();
  assert.equal(status().status,'warning');assert.equal(status().pendingAttempts,1);
  assert.equal(status().expired,1);assert.equal(c.read_('Attempts','missing').status,'running');
  assert.equal(c.read_('Attempts','submitted').receipt,'original');
});

test('reports table and code history errors without recreating missing data',()=>{
  const {c,attempt,image,table,tables,props,status}=fixture();
  attempt('old');const file=image('expired');
  table('Answers').rows[0][1]='incorrect';
  tables.delete('Users');props.CODE_HISTORY_STARTED='1';
  c.runMaintenance_();
  assert.equal(status().status,'error');assert.equal(status().tablesOk,8);
  assert.equal(status().pendingAttempts,null);assert.equal(c.read_('Attempts','old').status,'running');
  assert.equal(file.trashed,true);assert.equal(tables.has('Users'),false);
  assert.equal(table('CodeHistory').rows.length,1);
  assert.ok(status().issues.some(x=>x.includes('historial')));
});

test('low quota, failed images and provider errors are safe and retryable',()=>{
  const {c,image,status,mail,props}=fixture();
  mail.quota=0;
  const file=image('retry'),trash=file.setTrashed;
  const fail=()=>{throw new Error('SECRET_VALUE');};
  file.setTrashed=fail;
  c.runMaintenance_();
  assert.equal(status().status,'warning');assert.equal(status().quota,0);
  assert.equal(status().pending,1);assert.equal(status().failed,1);
  assert.equal(c.read_('Evidence','old:retry').status,'ready');
  file.setTrashed=trash;c.MailApp.getRemainingDailyQuota=fail;
  c.runMaintenance_();
  assert.equal(status().trashed,1);assert.equal(status().quota,null);
  c.purgeEvidence_=fail;c.runMaintenance_();
  assert.equal(status().status,'error');assert.equal(status().pending,null);
  assert.doesNotMatch(props.MAINTENANCE_REPORT,/SECRET_VALUE|@upch|retry/);
});

test('honors the work budget, avoids overlapping runs, and reports missed cycles',()=>{
  const {c,attempt,advance,status,triggers,props}=fixture();
  for(let i=0;i<51;i++)attempt('a'+i);
  props.MAINTENANCE_UNTIL=String(now+1);
  c.runMaintenance_();assert.equal(status().status,'never');
  advance(1);
  c.runMaintenance_();
  assert.equal(status().expired,50);assert.equal(status().pendingAttempts,1);
  c.runMaintenance_();
  assert.equal(status().expired,1);assert.equal(status().status,'ok');
  advance(37*3600000);
  assert.equal(status().status,'warning');
  triggers.length=0;
  assert.equal(status().triggerActive,false);
  c.MailApp.getRemainingDailyQuota=()=>{advance(240001);return 10;};
  c.runMaintenance_();
  assert.equal(status().pending,null);assert.equal(status().pendingAttempts,null);
  assert.equal(status().durationMs,240001);assert.equal(props.MAINTENANCE_UNTIL,'0');
  assert.ok(status().issues.some(x=>x.includes('tiempo')));
});
