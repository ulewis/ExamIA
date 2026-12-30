/** Profesor → un único destinatario por mensaje. Los enlaces nunca van en la API del docente. */
function invitationExam_(u,p){
  teacher_(u);
  const exam=read_('Exams',uuid_(p.examId));
  owns_(u,exam);
  return exam;
}
// Attempts are append-only. Load the attempt index once for each batch, then
// check only new rows under the same lock used by start_ before reserving a send.
function invitationUsage_(examId){
  const sheet=sheet_('Attempts'),started=new Map();
  let cursor=1;
  return ()=>{
    const last=sheet.getLastRow();
    if(last>cursor){
      for(const [json] of sheet.getRange(cursor+1,2,last-cursor,1).getValues()){
        if(!json)continue;
        const a=JSON.parse(json);
        if(a.examId===examId&&!a.preview)started.set(a.student,a.startedAt);
      }
      cursor=last;
    }
    return started;
  };
}
function revokeInvites_(old,exam){
  if(!old)return;
  for(const email of old.students.filter(x=>!exam.students.includes(x))){
    const id=old.id+':'+email,previous=read_('Invitations',id);
    if(previous&&previous.status!=='used')write_('Invitations',id,{examId:old.id,email,status:'pending'});
  }
}
// Called inside start_'s lock *after* the attempt has been written. Replacing
// the row removes both the token proof and any outstanding delivery reservation.
function consumeInvite_(u,e,a){
  if(a.preview)return;
  assert_(a.student===u.email&&a.examId===e.id,'El intento no corresponde a esta invitación.');
  const id=e.id+':'+u.email,previous=read_('Invitations',id);
  write_('Invitations',id,{examId:e.id,email:u.email,status:'used',
    sentAt:previous?.sentAt??null,usedAt:a.startedAt});
}
function inviteSummary_(email,x,startedAt){
  const usedAt=startedAt??x?.usedAt??null;
  const used=usedAt!==null||x?.status==='used';
  const state=x?.status==='sending'&&Date.now()-x.startedAt>360000?'unknown':x?.status;
  return {email,status:used?'used':state||'pending',sentAt:x?.sentAt??null,
    usedAt,reason:used?'':x?.reason||''};
}
function inviteList_(u,p){
  const e=invitationExam_(u,p);
  const byEmail=new Map(list_('Invitations').filter(x=>x.examId===e.id).map(x=>[x.email,x]));
  const started=invitationUsage_(e.id)();
  return {items:e.students.map(email=>inviteSummary_(email,byEmail.get(email),started.get(email))),
    remaining:MailApp.getRemainingDailyQuota()};
}
function verifyInviteToken_(u,p,e){
  const msg='Abre la invitación personal más reciente con el mismo correo al que se envió.';
  const key=p.inviteToken;
  assert_(e.published&&e.students.includes(u.email)&&typeof key==='string'&&key.length===101&&
    key.startsWith(e.id+'.')&&/^[a-f0-9]{64}$/.test(key.slice(37)),msg);
  const x=read_('Invitations',e.id+':'+u.email);
  assert_(x?.status!=='used'&&x?.usedAt==null,'La invitación ya se utilizó. Revisa tu intento en Mis exámenes.');
  // A concurrent resend temporarily suspends the prior token. A failed send
  // cannot replace the last confirmed proof with a new one.
  assert_(x&&x.status!=='sending'&&x.sentAt&&equal_(x.proof,hash_(key)),msg);
  return true;
}
function requireInvite_(u,p,e){
  return manages_(u,e)||verifyInviteToken_(u,p,e);
}
function resolveInvite_(u,p){
  const key=text_(p.inviteToken,110),examId=uuid_(key.split('.')[0]);
  return lock_(()=>{
    const e=read_('Exams',examId);
    assert_(e&&e.published&&e.students.includes(u.email),'La invitación no está disponible para esta cuenta.');
    checkInvitable_(e);
    verifyInviteToken_(u,p,e);
    // Covers legacy rows and a partial write if the attempt persisted but
    // its used marker did not. Preview attempts never consume a student link.
    assert_(!invitationUsage_(examId)().has(u.email),'La invitación ya se utilizó. Revisa tu intento en Mis exámenes.');
    return {examId};
  });
}
// Must run inside the script lock. Never reset INVITE_SERIAL when upgrading.
// The fixed-width prefix makes issued links distinct even if random values
// repeat. The remaining 192 bits bind each link to its recipient and exam.
function newInvitation_(id,email){
  const props=PropertiesService.getScriptProperties(),settings=config_();
  const raw=settings.INVITE_SERIAL??'0',serial=Number(raw)+1;
  assert_(/^(0|[1-9][0-9]*)$/.test(raw)&&Number.isSafeInteger(serial)&&serial>0&&
    !(settings.INVITE_SERIAL_STARTED&&raw==='0'),
    'No se pudo generar la invitación. Inténtalo más tarde.');
  props.setProperty('INVITE_SERIAL',String(serial));
  if(!settings.INVITE_SERIAL_STARTED)props.setProperty('INVITE_SERIAL_STARTED','1');
  const material=['examia-invite-v1',id,email,serial,random_()].join(':');
  const mac=Utilities.computeHmacSha256Signature(material,settings.SESSION_SECRET);
  const suffix=mac.slice(0,24).map(b=>(b&255).toString(16).padStart(2,'0')).join('');
  // Position 12 is reserved to distinguish new links from legacy UUIDv4 pairs.
  const counter=serial.toString(16).padStart(14,'0');
  const prefix=counter.slice(0,12)+'00'+counter.slice(12);
  return {job:String(serial),token:id+'.'+prefix+suffix};
}
function inviteMessage_(e,email,link){
  const date=ms=>Utilities.formatDate(new Date(ms),'America/Lima','dd/MM/yyyy HH:mm');
  const details=[e.course,e.minutes+' minutos · un intento',e.opensAt?'Inicio '+date(e.opensAt)+' (Lima)':'',e.closesAt?'Cierre '+date(e.closesAt)+' (Lima)':''].filter(Boolean);
  const intro='Tu docente te ha invitado a rendir una evaluación en ExamIA UPCH.';
  const help='Este enlace es personal y de un solo uso. Usa Chrome o Edge en una computadora con una sola pantalla. Inicia sesión en Google y verifica el correo al que llegó la invitación. Recibirás un código de ocho dígitos. Al iniciar el intento se consume el enlace y empieza a correr el tiempo. Si necesitas reanudar, entra a Mis exámenes. Si no reconoces la invitación, ignora este mensaje.';
  return {to:email,name:'ExamIA UPCH',subject:'ExamIA UPCH · '+e.title.replace(/[\r\n\t]+/g,' ').slice(0,150),
    body:[intro,e.title,...details,'',link,'',help].join('\n'),
    htmlBody:'<div style="font:16px/1.6 Arial,sans-serif;color:#211f35;max-width:560px;margin:16px auto;padding:28px;border:1px solid #e2e1ed;border-radius:18px;border-top:5px solid #5041c9"><strong style="color:#5041c9">ExamIA UPCH</strong><p>'+intro+'</p><h2>'+escape_(e.title)+'</h2><p>'+details.map(escape_).join('<br>')+'</p><p><a style="display:inline-block;background:#5041c9;color:white;text-decoration:none;border-radius:8px;padding:12px 18px" href="'+escape_(link)+'">Abrir mi evaluación</a></p><p>'+help+'</p><p style="font-size:13px;word-break:break-all">Si el botón no abre, copia esta dirección en tu navegador.<br>'+escape_(link)+'</p></div>'};
}
function checkInvitable_(e){
  assert_(e.published,'Publica el examen antes del envío.');
  assert_(e.closesAt==null||Date.now()<e.closesAt,'La evaluación ya cerró.');
}
function sendInvites_(u,p){
  const e=invitationExam_(u,p);checkInvitable_(e);
  assert_(Array.isArray(p.emails)&&p.emails.length>0&&p.emails.length<=6,'Usa lotes de hasta seis destinatarios.');
  const emails=[...new Set(p.emails.map(email_))];
  assert_(emails.every(email=>e.students.includes(email)),'Hay destinatarios fuera de la lista del examen.');
  const items=[],usage=invitationUsage_(e.id);
  for(const email of emails){
    const key=e.id+':'+email;
    // Reserve before sending to avoid duplicates on concurrent clicks. Never retry an ambiguous result automatically.
    const r=lock_(()=>{
      const actor=read_('Users',u.email);
      assert_(actor&&actor.active&&actor.revision===u.revision,'AUTH: vuelve a ingresar.');
      const current=invitationExam_(actor,p);checkInvitable_(current);
      assert_(current.revision===e.revision&&current.students.includes(email),'La lista cambió. Actualiza las invitaciones.');
      const old=read_('Invitations',key)||{email,examId:e.id,status:'pending'};
      const summary=inviteSummary_(email,old,usage().get(email));
      if(summary.status==='used')return {skip:summary};
      if(summary.status==='sending'||(['sent','unknown'].includes(summary.status)&&p.resend!==true))return {skip:summary};
      if(old.startedAt&&Date.now()-old.startedAt<60000)return {skip:{...summary,reason:'Espera un minuto para volver a enviar.'}};
      if(MailApp.getRemainingDailyQuota()<1)return {skip:{...summary,reason:'Se agotó la cuota de correo.'}};
      const reservation=newInvitation_(e.id,email);
      write_('Invitations',key,{...old,startedAt:Date.now(),job:reservation.job,status:'sending',reason:''});
      return reservation;
    });
    if(r.skip){items.push(r.skip);continue;}
    const proof=hash_(r.token);
    const message=inviteMessage_(e,email,config_().APP_URL+'#invitacion='+r.token);
    let sent=false;
    try{MailApp.sendEmail(message);sent=true;}catch(_){/* Do not return provider errors or addresses. */}
    items.push(lock_(()=>{
      const row=read_('Invitations',key);
      const summary=inviteSummary_(email,row,usage().get(email));
      if(!row||row.job!==r.job||row.status!=='sending'||summary.status==='used')return summary;
      if(sent){row.proof=proof;row.sentAt=Date.now();row.status='sent';}
      else{row.status='failed';row.reason='El servicio de correo no confirmó el envío.';}
      delete row.job;write_('Invitations',key,row);
      return inviteSummary_(email,row);
    }));
  }
  lock_(()=>audit_(u,'invitations.batch',e.id+':'+items.length));
  return {items,remaining:MailApp.getRemainingDailyQuota()};
}
