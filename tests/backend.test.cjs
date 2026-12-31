/* Unit tests with in-memory Apps Script doubles. No Google account is contacted. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const { createGoogleFixture } = require('./google-fixture.cjs');
let clock=Date.now(), tests=0;
const { context, mail, outbox, triggers, setupOwner, props, tables, table, files, cache }
  = createGoogleFixture({now:()=>clock});
function put(table,id,value){context.write_(table,id,value);}
function user(email,role){const u={email,sub:'google-'+email,name:email,role,active:true,revision:1};put('Users',email,u);return {u,token:context.session_(u)};}
const prof=user('prof@upch.pe','docente'),other=user('other@upch.pe','docente'),student=user('student@upch.pe','estudiante'),stranger=user('stranger@upch.pe','estudiante');
function call(who,action,payload={}){return context.rpc({token:who.token,action,payload});}
function ok(who,action,payload={}){const r=call(who,action,payload);assert.equal(r.ok,true,r.error);return r.data;}
function denied(who,action,payload={}){assert.equal(call(who,action,payload).ok,false);}
function test(name,fn){fn();tests++;console.log('PASS '+name);}
const guest={token:''};
function codeFor(email){
  const sent=outbox.length;
  const response=ok(guest,'requestCode',{email});
  assert.equal(outbox.length,sent+1);
  const message=outbox.at(-1);
  assert.equal(message.to,email.trim().toLowerCase());
  const code=message.body.match(/\b\d{8}\b/)[0];
  assert.deepEqual(Object.keys(response).sort(),['challengeId','expiresAt']);
  assert.equal(response.expiresAt,clock+600000);
  return {email,challengeId:response.challengeId,code};
}
function tokenFrom(message){
  return message.body.match(/#invitacion=([0-9a-f.-]+)/i)[1];
}
function invite(saved,who=student,teacher=prof){
  const email=who.u.email;
  const response=ok(teacher,'sendInvites',{examId:saved.id,emails:[email],resend:false});
  assert.equal(response.items[0].status,'sent');
  const message=outbox.at(-1);
  assert.equal(message.to,email);
  return tokenFrom(message);
}
let admin;
test('fresh setup assigns only the installer as administrator and verifies access by mail',()=>{
  assert.equal(props.DB_ID,'test-db');assert.equal(props.EVIDENCE_FOLDER_ID,'private-folder');
  assert.ok(props.SESSION_SECRET.length>=64);assert.equal(triggers.length,1);
  const admins=context.list_('Users').filter(x=>x.role==='administrador');
  assert.equal(admins.length,1);assert.ok(admins[0].email===setupOwner);
  assert.equal(admins[0].sub,null);
  const info=ok(guest,'verifyCode',codeFor(setupOwner));
  assert.equal(info.user.role,'administrador');
  admin={u:info.user,token:info.token};
});
test('setup creates missing invitations table without altering data or roles',()=>{
  assert.equal(tables.has('Invitations'),true);
  tables.delete('Invitations');context.setupExamIA_();
  assert.equal(tables.has('Invitations'),true);assert.equal(triggers.length,1);
  assert.equal(ok(prof,'me').user.role,'docente');
  assert.equal(ok(admin,'me').user.role,'administrador');
});
test('requestCode rejects external domains and malformed emails before sending',()=>{
  const before=outbox.length;
  for(const email of ['abc@mail.upch.pe','student@upch.pe.example','a@upch.pe,b@upch.pe','..@upch.pe','bad\nx@upch.pe','test@gmail.com']){
    denied(guest,'requestCode',{email});
  }
  assert.equal(outbox.length,before);
});
test('verification authenticates the inbox, ignores requested role and prevents code replay',()=>{
  const payload=codeFor('  Nueva@Upch.pe   ');
  assert.equal(context.read_('Users','nueva@upch.pe'),null);
  denied(guest,'verifyCode',{...payload,email:'otra@upch.pe'});
  denied(guest,'verifyCode',{...payload,challengeId:crypto.randomUUID()});
  const result=ok(guest,'verifyCode',{...payload,role:'administrador'});
  assert.equal(result.user.email,'nueva@upch.pe');assert.equal(result.user.role,'estudiante');
  assert.equal(result.serverNow,clock);assert.equal(ok(result,'me').user.role,'estudiante');
  denied(guest,'verifyCode',payload);ok(result,'logout');denied(result,'me');
});
test('POST transport accepts a code, retains assigned roles and returns a signed session',()=>{
  const payload=codeFor(prof.u.email);
  const result=JSON.parse(context.doPost({postData:{contents:JSON.stringify({action:'verifyCode',payload})}}).text);
  assert.equal(result.ok,true);assert.equal(ok(result.data,'me').user.role,'docente');
});
test('five failed attempts consume even an otherwise valid challenge',()=>{
  const payload=codeFor('guess@upch.pe');
  const wrong=payload.code==='00000000'?'11111111':'00000000';
  for(let i=0;i<5;i++)denied(guest,'verifyCode',{...payload,code:wrong});
  denied(guest,'verifyCode',payload);
});
test('resends invalidate old codes, enforce cooldown and limit delivery per mailbox',()=>{
  const payload=codeFor('repeat@upch.pe');
  denied(guest,'requestCode',{email:payload.email});
  denied(guest,'requestCode',{email:'repeat+alias@upch.pe'});
  for(let i=0;i<4;i++){clock+=60000;codeFor(payload.email);}
  denied(guest,'verifyCode',payload);clock+=60000;
  denied(guest,'requestCode',{email:payload.email});
});
test('codes expire at ten minutes even when cache retains the entry',()=>{
  const payload=codeFor('expired@upch.pe');clock+=600000;denied(guest,'verifyCode',payload);
});
test('disabling an account invalidates a pending code and blocks further delivery',()=>{
  const payload=codeFor('disabled@upch.pe'),before=outbox.length;
  ok(admin,'setUser',{email:payload.email,role:'estudiante',active:false});
  denied(guest,'verifyCode',payload);clock+=60000;
  ok(guest,'requestCode',{email:payload.email});assert.equal(outbox.length,before);
});
test('quota and mail failures never create accounts or return a code',()=>{
  const before=outbox.length,saveQuota=mail.quota;mail.quota=0;
  denied(guest,'requestCode',{email:'quota@upch.pe'});
  mail.quota=saveQuota;mail.error=true;
  const result=call(guest,'requestCode',{email:'mailer@upch.pe'});mail.error=false;
  assert.equal(result.ok,false);assert.doesNotMatch(result.error,/simulated/);
  assert.equal(outbox.length,before);
  assert.equal(context.read_('Users','mailer@upch.pe'),null);
  assert.equal(cache.has('login:'+context.hash_('mailer@upch.pe')),false);
});
const q1=crypto.randomUUID(),q2=crypto.randomUUID(),exam={id:crypto.randomUUID(),revision:0,title:'Prueba',course:'Curso',minutes:10,published:true,resultsReleased:false,students:['student@upch.pe'],settings:{camera:true,images:true,interval:30},questions:[{id:q1,type:'choice',text:'A o B',options:['A','B'],correct:1,points:5},{id:q2,type:'text',text:'Explique',points:5}]};
let e,a,inviteToken;
test('reject unauthenticated request',()=>denied({token:''},'me'));
test('reject tampered HMAC session',()=>denied({token:student.token.slice(0,-1)+'!'},'me'));
test('student cannot promote themselves',()=>denied(student,'setUser',{email:student.u.email,role:'administrador',active:true}));
test('student cannot create exams',()=>denied(student,'saveExam',{exam}));
test('teacher creates a versioned exam',()=>{e=ok(prof,'saveExam',{exam});assert.equal(e.owner,prof.u.email);assert.equal(e.revision,1);});
test('roster isolates exams from outsiders',()=>assert.equal(ok(stranger,'exams').length,0));
test('student listing returns only exam metadata, without questions, keys or roster',()=>{
  const x=ok(student,'exams')[0];assert.equal(x.questions.length,0);assert.equal(x.questionCount,2);
  assert.equal(x.totalPoints,10);assert.equal(x.students,undefined);
  assert.equal(JSON.stringify(x).includes(q1),false);
});
test('prepare and start require the personal link until the attempt exists',()=>{
  const payload={examId:e.id,revision:e.revision,consent:true,displayCount:1,deviceClass:'desktop'};
  denied(student,'prepare',payload);denied(student,'start',payload);
  inviteToken=invite(e);
  const x=ok(student,'prepare',{...payload,inviteToken}).exam;
  assert.equal(x.questions.length,0);assert.equal(x.questionCount,2);assert.equal(x.students,undefined);
  denied(stranger,'prepare',{...payload,inviteToken});
  denied(student,'start',{...payload,inviteToken:crypto.randomUUID()});
});
test('other teacher cannot overwrite the exam',()=>denied(other,'saveExam',{exam:e}));
test('stale revisions cannot overwrite changes',()=>denied(prof,'saveExam',{exam}));
test('student cannot start another course exam',()=>denied(stranger,'start',{examId:e.id,revision:e.revision,consent:true,displayCount:1,deviceClass:'desktop'}));
test('start requires explicit notice acceptance',()=>denied(student,'start',{examId:e.id,revision:e.revision,consent:false,displayCount:1,deviceClass:'desktop'}));
test('start rejects a changed consent revision',()=>denied(student,'start',{examId:e.id,revision:0,consent:true,displayCount:1,deviceClass:'desktop'}));
test('new attempts require a numeric single-display report before any questions are released',()=>{
  const p={examId:e.id,revision:e.revision,consent:true,inviteToken,deviceClass:'desktop'};
  assert.equal(ok(student,'prepare',p).exam.questions.length,0);
  denied(student,'start',p);
  for(const displayCount of [0,2,3,'1',null,true,[1]]){
    const result=call(student,'start',{...p,displayCount});
    assert.equal(result.ok,false);assert.match(result.error,/una sola pantalla/);
  }
  assert.equal(ok(student,'attempts').length,0);
});
test('new attempts require a desktop report independently of the display count',()=>{
  const p={examId:e.id,revision:e.revision,consent:true,inviteToken,displayCount:1};
  denied(student,'start',p);
  for(const deviceClass of ['tablet','mobile','unknown','Desktop',true,null]){
    const result=call(student,'start',{...p,deviceClass});
    assert.equal(result.ok,false);assert.match(result.error,/computadora/);
  }
  assert.equal(ok(student,'attempts').length,0);
});
test('server creates the deadline and redacts keys',()=>{a=ok(student,'start',{examId:e.id,revision:e.revision,consent:true,displayCount:1,deviceClass:'desktop',inviteToken});assert.equal(a.deadlineAt,clock+600000);assert.equal(a.exam.questions[0].correct,undefined);});
test('resuming requires a fresh display report without restarting the clock or affecting submission',()=>{
  const first=context.read_('Attempts',a.id);
  assert.equal(first.deviceClassAtStart,'desktop');
  assert.equal(first.displayCountAtStart,1);assert.equal(first.displayReportedAt,clock);
  clock+=1000;
  denied(student,'start',{examId:e.id});
  denied(student,'start',{examId:e.id,displayCount:2,deviceClass:'desktop'});
  denied(student,'start',{examId:e.id,displayCount:1});
  denied(student,'start',{examId:e.id,displayCount:1,deviceClass:'mobile'});
  assert.equal(context.read_('Attempts',a.id).displayReportedAt,first.displayReportedAt);
  const resumed=ok(student,'start',{examId:e.id,displayCount:1,deviceClass:'desktop'});
  assert.equal(resumed.displayReportedAt,clock);assert.equal(resumed.displayCountAtStart,1);
  assert.equal(resumed.deadlineAt,a.deadlineAt);assert.equal(resumed.startedAt,a.startedAt);
  assert.equal(ok(student,'sync',{attemptId:a.id,seq:0,displayCount:2,answers:{[q1]:0}}).acceptedSeq,0);
});
test('repeated start is idempotent',()=>assert.equal(ok(student,'start',{examId:e.id,consent:true,displayCount:1,deviceClass:'desktop'}).id,a.id));
test('only the attempt owner may sync',()=>denied(other,'sync',{attemptId:a.id,seq:1,answers:{},events:[]}));
const ev={id:crypto.randomUUID(),type:'paste',label:'Acción pegar',at:clock,detail:'Solo longitud',characters:20};
test('sync stores responses and event receipt',()=>{ok(student,'sync',{attemptId:a.id,seq:1,answers:{[q1]:1,[q2]:'Texto'},events:[ev]});assert.equal(context.read_('Attempts',a.id).eventCount,1);});
test('retried sequence does not overwrite newer answers',()=>{ok(student,'sync',{attemptId:a.id,seq:1,answers:{[q1]:0},events:[ev]});assert.equal(context.read_('Answers',a.id).answers[q1],1);assert.equal(context.read_('Attempts',a.id).eventCount,1);});
test('stale syncs are marked and an outdated tab cannot submit over a newer answer',()=>{
  assert.equal(ok(student,'sync',{attemptId:a.id,seq:0,answers:{},events:[]}).stale,true);
  denied(student,'submit',{attemptId:a.id,seq:0,answers:{}});
  denied(student,'submit',{attemptId:a.id,seq:1,answers:{}});
  assert.equal(context.read_('Attempts',a.id).status,'running');
});
test('whole batch validates before any writes',()=>{denied(student,'sync',{attemptId:a.id,seq:2,answers:{[q1]:0},events:[{...ev,at:'bad'}]});assert.equal(context.read_('Answers',a.id).answers[q1],1);});
test('invalid alternatives are rejected',()=>denied(student,'sync',{attemptId:a.id,seq:2,answers:{[q1]:50},events:[]}));
test('repeated batches retain original event times, accept completed durations and grow past sheet capacity',()=>{
  const first=clock;
  const many=Array.from({length:30},()=>({...ev,id:crypto.randomUUID(),type:'outside'}));
  const payload={attemptId:a.id,seq:2,answers:{[q1]:1,[q2]:'Texto'},events:many};
  ok(student,'sync',payload);
  assert.ok(table('Events').getMaxRows()>=32);
  clock+=1500;
  ok(student,'sync',{...payload,events:many.map(item=>({...item,label:'Nuevo',durationMs:1500}))});
  const reviewed=ok(prof,'review',{attemptId:a.id});
  assert.equal(reviewed.events.length,31);assert.equal(reviewed.eventCount,31);
  const event=reviewed.events.find(item=>item.id===many[0].id);
  assert.equal(event.receivedAt,first);assert.equal(event.durationMs,1500);assert.equal(event.label,ev.label);
});
test('student cannot read teacher review',()=>denied(student,'review',{attemptId:a.id}));
test('unrelated teacher cannot read evidence',()=>denied(other,'review',{attemptId:a.id}));
let evidenceId=crypto.randomUUID();const image={attemptId:a.id,id:evidenceId,eventId:ev.id,kind:'camera',at:clock,data:Buffer.from([255,216,255,0,0,255,217]).toString('base64')};
test('JPEG upload stores a private file once',()=>{ok(student,'upload',image);ok(student,'upload',image);assert.equal(files.size,1);assert.equal(context.read_('Attempts',a.id).imageCount,1);});
test('non-JPEG payload rejected',()=>denied(student,'upload',{...image,id:crypto.randomUUID(),data:Buffer.from('<script>').toString('base64')}));
test('unconfigured screen image rejected',()=>denied(student,'upload',{...image,id:crypto.randomUUID(),kind:'screen'}));
test('malformed image timestamps do not consume the image allowance',()=>{
  denied(student,'upload',{...image,id:crypto.randomUUID(),at:'bad'});
  assert.equal(context.read_('Attempts',a.id).imageCount,1);
});
test('student cannot download evidence',()=>denied(student,'image',{attemptId:a.id,id:evidenceId}));
test('unrelated teacher cannot download evidence',()=>denied(other,'image',{attemptId:a.id,id:evidenceId}));
test('authorized teacher can retrieve image',()=>assert.equal(ok(prof,'image',{attemptId:a.id,id:evidenceId}).data,image.data));
test('editing exam does not change an existing attempt key',()=>{e=ok(prof,'saveExam',{exam:{...e,questions:[{...e.questions[0],correct:0},e.questions[1]]}});assert.equal(ok(student,'prepare',{examId:e.id}).exam.revision,1);});
test('late responses are rejected, saved responses graded',()=>{clock=a.deadlineAt+1;const result=ok(student,'submit',{attemptId:a.id,seq:3,answers:{[q1]:0,[q2]:'Late'},events:[]});assert.equal(result.status,'expired');assert.equal(result.score,undefined);const stored=context.read_('Attempts',a.id);assert.equal(stored.score.total,5);assert.equal(context.read_('Answers',a.id).answers[q2],'Texto');});
test('submission retry preserves receipt',()=>{const r1=ok(student,'submit',{attemptId:a.id,seq:4,answers:{},events:[]});const r2=ok(student,'submit',{attemptId:a.id,seq:5,answers:{},events:[]});assert.equal(r1.receipt,r2.receipt);});
test('student cannot write a grade',()=>denied(student,'grade',{attemptId:a.id,manual:{[q2]:5},state:'Pendiente',note:''}));
test('manual marks are bounded',()=>denied(prof,'grade',{attemptId:a.id,manual:{[q2]:6},state:'Pendiente',note:''}));
test('publication with a pending written answer cannot expose a partial mark or private review',()=>{
  e=ok(prof,'saveExam',{exam:{...e,resultsReleased:true}});
  ok(prof,'grade',{attemptId:a.id,manual:{},state:'Pendiente',note:'Privado',feedback:'Todavía incompleto'});
  const list=ok(student,'attempts')[0],receipt=ok(student,'submit',{attemptId:a.id});
  for(const data of [list,receipt]){
    for(const key of ['score','feedback','review','manual','reviewState'])assert.equal(key in data,false);
  }
  assert.equal(ok(prof,'attempts')[0].reviewState,'Pendiente');
  e=ok(prof,'saveExam',{exam:{...e,resultsReleased:false}});
});
test('teacher grading combines automatic and manual points',()=>{const score=ok(prof,'grade',{attemptId:a.id,manual:{[q2]:4},state:'Justificada',note:'Revisado',feedback:'Revisa tus unidades.'});assert.equal(score.total,9);assert.equal(score.pending,0);});
test('student results remain hidden until published',()=>assert.equal(ok(student,'attempts')[0].score,undefined));
test('published results visible to owner only',()=>{e=ok(prof,'saveExam',{exam:{...e,resultsReleased:true}});assert.equal(ok(student,'attempts')[0].score.total,9);assert.equal(ok(stranger,'attempts').length,0);});
test('published feedback is separate from review notes and can be unpublished',()=>{
  const list=ok(student,'attempts')[0],receipt=ok(student,'start',{examId:e.id});
  for(const data of [list,receipt]){
    assert.equal(data.feedback,'Revisa tus unidades.');assert.equal(data.examId,e.id);
    assert.equal(data.score.total,9);assert.ok(data.submittedAt);
    for(const key of ['review','manual','reviewState'])assert.equal(key in data,false);
  }
  const reviewed=ok(prof,'review',{attemptId:a.id});
  assert.equal(reviewed.review.note,'Revisado');assert.equal(reviewed.feedback,'Revisa tus unidades.');
  assert.equal(ok(prof,'attempts')[0].reviewState,'Justificada');
  e=ok(prof,'saveExam',{exam:{...e,resultsReleased:false}});
  assert.equal(ok(student,'attempts')[0].feedback,undefined);
  assert.equal(ok(student,'submit',{attemptId:a.id}).score,undefined);
});
test('reject invalid exam dates, points, alternatives, intervals and excessive instructions',()=>{
  for(const invalid of [
    {opensAt:-1},{opensAt:clock,closesAt:clock},{opensAt:'10:00'},{closesAt:1.25},
    {minutes:2.3},{instructions:'x'.repeat(3001)},{settings:{interval:0}},{settings:{camera:'false'}},
    {questions:[{...exam.questions[0],points:0.05}]},{questions:[{...exam.questions[0],options:['A',' A ']}]},
    {questions:[{...exam.questions[0],type:'boolean',options:['A','B','C']}]}
  ])denied(prof,'saveExam',{exam:{...e,...invalid}});
  assert.equal(context.read_('Exams',e.id).revision,e.revision);
});
const roster=[student.u.email,stranger.u.email,other.u.email];
let scheduled,links,opening,closing;
test('a draft, another teacher, an unlisted email and an oversized batch cannot send invitations',()=>{
  const before=outbox.length;
  const draft=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID(),students:roster,published:false}});
  denied(prof,'sendInvites',{examId:draft.id,emails:roster});
  denied(other,'sendInvites',{examId:e.id,emails:[student.u.email]});
  denied(other,'invitations',{examId:e.id});denied(student,'invitations',{examId:e.id});
  denied(prof,'sendInvites',{examId:e.id,emails:[student.u.email,stranger.u.email]});
  denied(prof,'sendInvites',{examId:e.id,emails:Array(7).fill(student.u.email)});
  assert.equal(outbox.length,before);
});
test('an empty mail quota and a failed delivery never report success or generate a usable link',()=>{
  opening=clock+180000;closing=opening+90000;
  scheduled=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID(),students:roster,title:'Prueba <ficticia>',
    instructions:'Responde en unidades del SI.',opensAt:opening,closesAt:closing}});
  const before=outbox.length,saved=mail.quota,payload={examId:scheduled.id,emails:[student.u.email]};
  mail.quota=0;const empty=ok(prof,'sendInvites',payload);mail.quota=saved;
  assert.equal(empty.remaining,0);assert.notEqual(empty.items[0].status,'sent');
  mail.error=true;const failed=ok(prof,'sendInvites',payload);mail.error=false;
  assert.equal(failed.items[0].status,'failed');assert.equal(outbox.length,before);
  assert.equal(context.read_('Invitations',scheduled.id+':'+student.u.email).proof,undefined);
  clock+=60000;
});
test('bulk send delivers one private link per address and returns no tokens or proofs',()=>{
  const before=outbox.length,items=ok(prof,'sendInvites',{examId:scheduled.id,emails:[...roster,student.u.email]});
  const batch=outbox.slice(before);assert.equal(batch.length,3);assert.equal(items.items.length,3);
  links=batch.map(tokenFrom);assert.equal(new Set(links).size,3);
  const listing=ok(prof,'invitations',{examId:scheduled.id});
  for(const [i,m] of batch.entries()){
    assert.equal(m.to,roster[i]);assert.equal(m.cc,undefined);assert.equal(m.bcc,undefined);
    assert.ok(m.htmlBody.includes(links[i]));assert.doesNotMatch(m.htmlBody,/<ficticia>/);
    const row=context.read_('Invitations',scheduled.id+':'+roster[i]);
    assert.ok(row.proof);assert.equal(JSON.stringify(row).includes(links[i]),false);
    for(const response of [listing,items]){
      assert.equal(response.items[i].status,'sent');
      assert.equal(JSON.stringify(response).includes(links[i]),false);
      assert.equal(JSON.stringify(response).includes(row.proof),false);
    }
    for(const [j,token] of links.entries())if(i!==j){
      assert.equal(m.body.includes(token),false);assert.equal(m.htmlBody.includes(token),false);
    }
  }
});
test('only the intended recipient can resolve a link before starting the exam',()=>{
  assert.equal(ok(student,'resolveInvite',{inviteToken:links[0]}).examId,scheduled.id);
  denied(student,'resolveInvite',{inviteToken:links[1]});
  denied(stranger,'resolveInvite',{inviteToken:links[0]});
  denied(student,'resolveInvite',{inviteToken:links[0].slice(0,-1)+'!'});
  const p={examId:scheduled.id,revision:scheduled.revision,consent:true,displayCount:1,deviceClass:'desktop',inviteToken:links[0]};
  denied(student,'prepare',p);denied(student,'start',p);
  const preview=ok(prof,'start',{examId:scheduled.id,revision:scheduled.revision,consent:true});
  assert.equal(preview.preview,true);assert.equal(preview.deadlineAt,clock+600000);
});
test('teacher and administrator previews can start and resume without a display report',()=>{
  for(const actor of [prof,admin]){
    const p={examId:scheduled.id,revision:scheduled.revision,consent:true};
    const preview=ok(actor,'start',p);assert.equal(preview.preview,true);
    assert.equal(preview.deviceClassAtStart,undefined);
    assert.equal(preview.displayCountAtStart,undefined);assert.equal(preview.displayReportedAt,undefined);
    assert.equal(ok(actor,'start',{...p,displayCount:2}).id,preview.id);
  }
});
test('batch retries and rapid resends are idempotent, explicit resend replaces the old link',()=>{
  const before=outbox.length,p={examId:scheduled.id,emails:roster};
  ok(prof,'sendInvites',p);ok(prof,'sendInvites',{...p,resend:true});
  assert.equal(outbox.length,before);
  clock+=60000;ok(prof,'sendInvites',p);assert.equal(outbox.length,before);
  ok(prof,'sendInvites',{...p,resend:true,emails:[student.u.email]});assert.equal(outbox.length,before+1);
  denied(student,'resolveInvite',{inviteToken:links[0]});links[0]=tokenFrom(outbox.at(-1));
  assert.equal(ok(student,'resolveInvite',{inviteToken:links[0]}).examId,scheduled.id);
});
test('removal invalidates the original link even when the student is added back',()=>{
  scheduled=ok(prof,'saveExam',{exam:{...scheduled,students:roster.filter(x=>x!==stranger.u.email)}});
  denied(stranger,'resolveInvite',{inviteToken:links[1]});
  scheduled=ok(prof,'saveExam',{exam:{...scheduled,students:roster}});
  denied(stranger,'resolveInvite',{inviteToken:links[1]});
  assert.equal(ok(prof,'invitations',{examId:scheduled.id}).items[1].status,'pending');
  links[1]=invite(scheduled,stranger);
});
let active;
test('opening is inclusive and closing clips the server deadline, including for enrolled teachers',()=>{
  clock=opening;
  const p={examId:scheduled.id,revision:scheduled.revision,consent:true,displayCount:1,deviceClass:'desktop'};
  denied(student,'start',{...p,inviteToken:links[1]});denied(student,'start',{...p,inviteToken});
  denied(other,'start',p);denied(other,'prepare',p);
  assert.equal(ok(other,'prepare',{...p,inviteToken:links[2]}).exam.questions.length,0);
  const metadata=ok(student,'prepare',{...p,inviteToken:links[0]}).exam;
  assert.equal(metadata.instructions,scheduled.instructions);assert.equal(metadata.questions.length,0);
  active=ok(student,'start',{...p,inviteToken:links[0]});
  assert.equal(active.deadlineAt,closing);assert.equal(active.exam.questions.length,2);
  assert.equal(active.exam.questions[0].correct,undefined);
});
test('unpublishing preserves in-progress attempts and consent settings but blocks new starts',()=>{
  scheduled=ok(prof,'saveExam',{exam:{...scheduled,published:false,settings:{camera:false}}});
  const current=ok(student,'exams').find(x=>x.id===scheduled.id);
  assert.equal(current.revision,active.exam.revision);assert.equal(current.settings.camera,true);
  assert.equal(current.questions.length,0);
  assert.equal(ok(student,'prepare',{examId:scheduled.id}).priorStatus,'running');
  assert.equal(ok(student,'start',{examId:scheduled.id,displayCount:1,deviceClass:'desktop'}).id,active.id);
  denied(stranger,'start',{examId:scheduled.id,revision:scheduled.revision,inviteToken:links[1],consent:true,displayCount:1,deviceClass:'desktop'});
  scheduled=ok(prof,'saveExam',{exam:{...scheduled,published:true}});
});
test('an on-time submission returns a receipt and retries cannot change its answers',()=>{
  denied(other,'start',{examId:scheduled.id,revision:scheduled.revision,inviteToken:links[2],consent:true,displayCount:2,deviceClass:'desktop'});
  const b=ok(other,'start',{examId:scheduled.id,revision:scheduled.revision,inviteToken:links[2],consent:true,displayCount:1,deviceClass:'desktop'});
  assert.equal(b.preview,false);assert.equal(b.deadlineAt,closing);
  const sent=ok(other,'submit',{attemptId:b.id,seq:0,answers:{[q1]:1},displayCount:2});
  assert.equal(sent.status,'submitted');assert.ok(sent.receipt);assert.equal(sent.score,undefined);
  const retry=ok(other,'submit',{attemptId:b.id,seq:1,answers:{[q1]:0}});
  assert.equal(retry.receipt,sent.receipt);assert.equal(retry.answers[q1],1);
  const listed=ok(other,'attempts').find(x=>x.id===b.id);
  assert.equal(listed.score,undefined);assert.equal(listed.reviewState,undefined);
});
test('closed windows reject new links, starts and submissions at the exact deadline',()=>{
  clock=closing;
  const p={examId:scheduled.id,revision:scheduled.revision,inviteToken:links[1],consent:true,displayCount:1,deviceClass:'desktop'};
  denied(stranger,'prepare',p);denied(stranger,'start',p);denied(stranger,'resolveInvite',p);
  denied(prof,'sendInvites',{examId:scheduled.id,emails:[stranger.u.email],resend:true});
  const expired=ok(student,'submit',{attemptId:active.id,seq:9,answers:{[q1]:1}});
  assert.equal(expired.status,'expired');assert.equal(expired.answers[q1],undefined);
});
test('closed attempts return their receipts without a new display report',()=>{
  const previous=ok(student,'start',{examId:scheduled.id});
  assert.equal(previous.status,'expired');assert.ok(previous.receipt);
  assert.equal(ok(other,'start',{examId:scheduled.id,displayCount:2}).status,'submitted');
});
test('the authenticated start consumes its link, while preparation or a failed start does not',()=>{
  const draft=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID()}});
  const token=invite(draft),query={examId:draft.id,revision:draft.revision,inviteToken:token,consent:true,deviceClass:'desktop',displayCount:1};
  const key=draft.id+':'+student.u.email;
  assert.equal(ok(student,'prepare',query).priorStatus,null);
  denied(student,'start',{...query,displayCount:2});
  assert.equal(ok(student,'resolveInvite',query).examId,draft.id);
  assert.equal(context.read_('Invitations',key).status,'sent');
  const started=ok(student,'start',query);
  const used=context.read_('Invitations',key);
  assert.equal(used.status,'used');assert.equal(used.usedAt,started.startedAt);
  assert.equal(used.proof,undefined);assert.equal(used.job,undefined);
  denied(student,'resolveInvite',query);denied(student,'prepare',query);denied(student,'start',query);
  const resume={...query,inviteToken:''};
  assert.equal(ok(student,'prepare',resume).priorStatus,'running');
  assert.equal(ok(student,'start',resume).id,started.id);
  const before=outbox.length;
  clock+=60000;
  const send={examId:draft.id,emails:[student.u.email],resend:true};
  assert.equal(ok(prof,'sendInvites',send).items[0].status,'used');
  const info=ok(prof,'invitations',send).items[0];
  assert.equal(info.status,'used');assert.equal(info.usedAt,started.startedAt);
  assert.equal(outbox.length,before);
  const finished=ok(student,'submit',{attemptId:started.id,seq:1,answers:{[q1]:1}});
  assert.equal(finished.status,'submitted');assert.ok(finished.receipt);
  denied(student,'resolveInvite',query);denied(student,'start',query);
  const removed=ok(prof,'saveExam',{exam:{...draft,students:[stranger.u.email]}});
  ok(prof,'saveExam',{exam:{...removed,students:[student.u.email]}});
  assert.equal(ok(prof,'sendInvites',send).items[0].status,'used');
  assert.equal(outbox.length,before);
  assert.equal(context.read_('Invitations',key).status,'used');
  assert.equal(ok(student,'start',resume).receipt,finished.receipt);
});
test('a persisted attempt overrides stale or incomplete invitation records from earlier deployments',()=>{
  const saved=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID()}});
  const token=invite(saved),key=saved.id+':'+student.u.email;
  const old=context.read_('Invitations',key);
  const previous=ok(student,'start',{examId:saved.id,inviteToken:token,revision:saved.revision,consent:true,deviceClass:'desktop',displayCount:1});
  const before=outbox.length;
  clock+=60000;
  for(const row of [old,{examId:saved.id,email:student.u.email,status:'pending'}]){
    put('Invitations',key,row);
    denied(student,'resolveInvite',{inviteToken:token});
    const request={examId:saved.id,emails:[student.u.email],resend:true};
    assert.equal(ok(prof,'invitations',request).items[0].usedAt,previous.startedAt);
    assert.equal(ok(prof,'sendInvites',request).items[0].status,'used');
    assert.equal(outbox.length,before);
  }
});
test('different recipients and resends receive distinct links even under repeated UUID output',()=>{
  const saved=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID(),students:[student.u.email,stranger.u.email]}});
  const original=context.Utilities.getUuid;
  const before=outbox.length,serial=Number(props.INVITE_SERIAL||0);
  try{
    context.Utilities.getUuid=()=> '11111111-1111-4111-8111-111111111111';
    ok(prof,'sendInvites',{examId:saved.id,emails:saved.students});
    clock+=60000;
    ok(prof,'sendInvites',{examId:saved.id,emails:saved.students,resend:true});
  }finally{context.Utilities.getUuid=original;}
  const messages=outbox.slice(before),tokens=messages.map(tokenFrom);
  assert.equal(messages.length,4);assert.equal(new Set(tokens).size,4);
  assert.equal(Number(props.INVITE_SERIAL),serial+4);
  for(const [i,token] of tokens.entries()){
    assert.match(token,/^[a-f0-9-]{36}\.[a-f0-9]{64}$/);
    assert.ok(token.startsWith(saved.id+'.'));assert.ok(messages[i].body.includes('ocho dígitos'));
    assert.equal(JSON.stringify(table('Invitations').rows).includes(token),false);
    assert.equal(JSON.stringify(props).includes(token),false);
  }
  denied(student,'resolveInvite',{inviteToken:tokens[0]});
  assert.equal(ok(student,'resolveInvite',{inviteToken:tokens[2]}).examId,saved.id);
});
test('missing, corrupt or exhausted invitation counters stop delivery without resetting history',()=>{
  const saved=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID()}});
  const before=outbox.length,serial=props.INVITE_SERIAL;
  try{
    for(const invalid of [undefined,'0','bad','-1',String(Number.MAX_SAFE_INTEGER)]){
      props.INVITE_SERIAL=invalid;
      denied(prof,'sendInvites',{examId:saved.id,emails:saved.students});
      assert.equal(outbox.length,before);
    }
  }finally{props.INVITE_SERIAL=serial;}
});
test('an in-flight resend cannot accept a previous link or replace a concurrent used marker',()=>{
  const saved=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID()}});
  const token=invite(saved),key=saved.id+':'+student.u.email;
  const query={examId:saved.id,inviteToken:token,revision:saved.revision,consent:true,deviceClass:'desktop',displayCount:1};
  const original=context.MailApp.sendEmail;
  let response,mark,sending;
  clock+=60000;
  try{
    context.MailApp.sendEmail=message=>{
      sending=context.read_('Invitations',key);
      response=call(student,'start',query);
      // Mimic a concurrent, authoritative consumption after a send reservation.
      mark={student:student.u.email,examId:saved.id,startedAt:clock,preview:false};
      context.consumeInvite_(student.u,saved,mark);
      original(message);
    };
    const items=ok(prof,'sendInvites',{examId:saved.id,emails:saved.students,resend:true}).items;
    assert.equal(items[0].status,'used');assert.equal(items[0].usedAt,mark.startedAt);
  }finally{context.MailApp.sendEmail=original;}
  assert.equal(sending.status,'sending');assert.equal(response.ok,false);
  assert.equal(context.read_('Invitations',key).proof,undefined);
  denied(student,'resolveInvite',{inviteToken:token});
  denied(student,'resolveInvite',{inviteToken:tokenFrom(outbox.at(-1))});
});
test('a demoted teacher loses access to gradebooks, answer keys and students',()=>{
  ok(admin,'setUser',{email:prof.u.email,role:'estudiante',active:true});
  const demoted=ok(guest,'verifyCode',codeFor(prof.u.email));
  assert.equal(ok(demoted,'exams').length,0);
  assert.ok(ok(demoted,'attempts').every(item=>item.student===prof.u.email));
  denied(demoted,'review',{attemptId:a.id});denied(demoted,'invitations',{examId:e.id});
  denied(prof,'me');ok(admin,'setUser',{email:prof.u.email,role:'docente',active:true});
  prof.u=context.read_('Users',prof.u.email);prof.token=context.session_(prof.u);
});
test('admin authorizes teacher; old sessions revoked',()=>{ok(admin,'setUser',{email:other.u.email,role:'docente',active:false});denied(other,'me');});
test('admin cannot lock themselves out',()=>denied(admin,'setUser',{email:admin.u.email,role:'estudiante',active:false}));
test('prototype keys are not accepted as question IDs',()=>denied(prof,'saveExam',{exam:{...e,questions:[{...e.questions[0],id:'__proto__'}]}}));
test('spreadsheet formula-like emails rejected',()=>denied(admin,'setUser',{email:'=bad@upch.pe',role:'estudiante',active:true}));
test('invalid requests or provider failures never echo private details',()=>{
  const result=JSON.parse(context.doPost({postData:{contents:'private-input'}}).text);
  assert.equal(result.ok,false);assert.doesNotMatch(result.error,/private-input/);
  const failure=context.publicError_(new Error('folder ID XYZ'));
  assert.doesNotMatch(failure,/XYZ/);
  assert.match(call(student,'users').error,/administrador/);
});
test('archive and restore are limited to drafts without recipients',()=>{
  const draft=ok(prof,'saveExam',{exam:{...exam,id:crypto.randomUUID(),students:[],published:false}});
  const archived=ok(prof,'saveExam',{exam:{...draft,archived:true}});
  assert.equal(archived.archived,true);
  assert.equal(ok(prof,'saveExam',{exam:{...archived,archived:false}}).archived,false);
  denied(prof,'saveExam',{exam:{...e,archived:true}});
  denied(prof,'saveExam',{exam:{...e,archived:true,published:false,students:[]}});
});
test('the Google service returns JSON without rendering a second front end',()=>{
  for(const mode of ['','sesion','staff']){
    const result=JSON.parse(context.doGet({parameter:{mode}}).text);
    assert.deepEqual(Object.keys(result).sort(),['appUrl','ok','version']);
    assert.equal(result.ok,true);
    assert.equal(result.appUrl,'https://ulewis.github.io/ExamIA/');
  }
  for(const mode of ['bridge','popup']){
    assert.equal(JSON.parse(context.doGet({parameter:{mode,nonce:'bad'}}).text).ok,false);
  }
});
test('only an explicit popup may suggest an active UPCH address, never the owner or another domain',()=>{
  const {context:ctx,outbox}=createGoogleFixture({logger:{log(){}}});
  let reads=0;
  ctx.HtmlService.XFrameOptionsMode={ALLOWALL:1};
  ctx.HtmlService.createTemplateFromFile=name=>({
    evaluate(){return this;},setTitle(){return this;},setXFrameOptionsMode(){return this;},
    addMetaTag(key,val){assert.equal(key,'viewport');assert.match(val,/width=device-width/);return this;}
  });
  const open=(mode,intent)=>JSON.parse(ctx.doGet({parameter:{mode,intent,nonce:'a'.repeat(64)}}).selected);
  ctx.Session.getActiveUser=()=>{reads++;return {getEmail:()=>'  Cuenta.Elegida@upch.pe '};};
  assert.equal(open('bridge','code'),'');
  assert.equal(open('popup',''),'');
  assert.equal(reads,0);
  assert.equal(open('popup','code'),'cuenta.elegida@upch.pe');
  assert.equal(reads,1);
  for(const email of ['','otro@ejemplo.org','dos..puntos@upch.pe','x@upch.pe.ejemplo.org']){
    ctx.Session.getActiveUser=()=>({getEmail:()=>email});
    assert.equal(open('popup','code'),'');
  }
  ctx.Session.getActiveUser=()=>{throw new Error('Hidden by Google');};
  assert.equal(open('popup','code'),'');
  assert.equal(outbox.length,0);
});
test('unknown route rejected',()=>denied(student,'__proto__'));
test('expired images inaccessible and moved to trash',()=>{clock+=8*86400000;prof.token=context.session_(prof.u);denied(prof,'image',{attemptId:a.id,id:evidenceId});assert.equal(context.purgeEvidence_().trashed,1);assert.equal([...files.values()][0].trashed,true);});
test('expired session rejected',()=>denied(student,'me'));
console.log(`\n${tests} backend checks passed. The Google runtime, live mail delivery and device permissions are not exercised.`);
