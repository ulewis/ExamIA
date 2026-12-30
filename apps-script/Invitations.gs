/** Profesor → un único destinatario por mensaje. Los enlaces nunca van en la API del docente. */
function invitationExam_(u,p){
  teacher_(u);
  const exam=read_('Exams',uuid_(p.examId));
  owns_(u,exam);
  return exam;
}
function revokeInvites_(old,exam){
  if(!old)return;
  for(const email of old.students.filter(x=>!exam.students.includes(x))){
    const id=old.id+':'+email;
    if(read_('Invitations',id))write_('Invitations',id,{examId:old.id,email,status:'pending'});
  }
}
function inviteSummary_(email,x){
  const state=x?.status==='sending'&&Date.now()-x.startedAt>360000?'unknown':x?.status;
  return {email,status:state||'pending',sentAt:x?.sentAt||null,reason:x?.reason||''};
}
function inviteList_(u,p){
  const e=invitationExam_(u,p);
  const byEmail=new Map(list_('Invitations').filter(x=>x.examId===e.id).map(x=>[x.email,x]));
  return {items:e.students.map(email=>inviteSummary_(email,byEmail.get(email))),remaining:MailApp.getRemainingDailyQuota()};
}
function requireInvite_(u,p,e){
  if(manages_(u,e))return true;
  const msg='Abre la invitación personal más reciente con el mismo correo al que se envió.';
  const key=p.inviteToken;
  assert_(e.published&&e.students.includes(u.email)&&typeof key==='string'&&key.length===101&&key.startsWith(e.id+'.'),msg);
  const x=read_('Invitations',e.id+':'+u.email);
  assert_(x&&x.sentAt&&equal_(x.proof,hash_(key)),msg);
  return true;
}
function resolveInvite_(u,p){
  const key=text_(p.inviteToken,110),examId=uuid_(key.split('.')[0]);
  const e=read_('Exams',examId);
  assert_(e&&e.published&&e.students.includes(u.email),'La invitación no está disponible para esta cuenta.');
  checkInvitable_(e);
  const x=read_('Invitations',examId+':'+u.email);
  assert_(x&&x.sentAt&&equal_(x.proof,hash_(key)),'El enlace no corresponde a tu cuenta o se reemplazó. Abre el correo más reciente.');
  return {examId};
}
function inviteMessage_(e,email,link){
  const date=ms=>Utilities.formatDate(new Date(ms),'America/Lima','dd/MM/yyyy HH:mm');
  const details=[e.course,e.minutes+' minutos · un intento',e.opensAt?'Inicio '+date(e.opensAt)+' (Lima)':'',e.closesAt?'Cierre '+date(e.closesAt)+' (Lima)':''].filter(Boolean);
  const intro='Tu docente te ha invitado a rendir una evaluación en ExamIA UPCH.';
  const help='Este enlace es personal. Ábrelo e ingresa con este mismo correo. Recibirás un código de seis dígitos. El tiempo del intento empieza cuando confirmes el inicio. Si no reconoces la invitación, ignora este mensaje.';
  return {to:email,name:'ExamIA UPCH',subject:'ExamIA UPCH · '+e.title.replace(/[\r\n\t]+/g,' ').slice(0,150),
    body:[intro,e.title,...details,'',link,'',help].join('\n'),
    htmlBody:'<div style="font:16px/1.6 Arial,sans-serif;color:#172e3c;max-width:600px;margin:auto;padding:24px"><strong style="color:#00685f">ExamIA UPCH</strong><p>'+intro+'</p><h2>'+escape_(e.title)+'</h2><p>'+details.map(escape_).join('<br>')+'</p><p><a style="display:inline-block;background:#00685f;color:white;text-decoration:none;border-radius:8px;padding:12px 18px" href="'+escape_(link)+'">Abrir mi evaluación</a></p><p>'+help+'</p><p style="font-size:13px;word-break:break-all">Si el botón no abre, copia esta dirección en tu navegador.<br>'+escape_(link)+'</p></div>'};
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
  const items=[];
  for(const email of emails){
    const key=e.id+':'+email,token=e.id+'.'+random_(),proof=hash_(token);
    const message=inviteMessage_(e,email,config_().APP_URL+'#invitacion='+token);
    // Reserve before sending to avoid duplicates on concurrent clicks. Never retry an ambiguous result automatically.
    const r=lock_(()=>{
      const actor=read_('Users',u.email);
      assert_(actor&&actor.active&&actor.revision===u.revision,'AUTH: vuelve a ingresar.');
      const current=invitationExam_(actor,p);checkInvitable_(current);
      assert_(current.revision===e.revision&&current.students.includes(email),'La lista cambió. Actualiza las invitaciones.');
      const old=read_('Invitations',key)||{email,examId:e.id,status:'pending'};
      const summary=inviteSummary_(email,old);
      if(summary.status==='sending'||(['sent','unknown'].includes(summary.status)&&p.resend!==true))return {skip:summary};
      if(old.startedAt&&Date.now()-old.startedAt<60000)return {skip:{...summary,reason:'Espera un minuto para volver a enviar.'}};
      if(MailApp.getRemainingDailyQuota()<1)return {skip:{...summary,reason:'Se agotó la cuota de correo.'}};
      const row={...old,startedAt:Date.now(),job:Utilities.getUuid(),status:'sending',reason:''};
      write_('Invitations',key,row);
      return {row};
    });
    if(r.skip){items.push(r.skip);continue;}
    let sent=false;
    try{MailApp.sendEmail(message);sent=true;}catch(_){/* Do not return provider errors or addresses. */}
    items.push(lock_(()=>{
      const row=read_('Invitations',key);
      if(!row||row.job!==r.row.job)return inviteSummary_(email,row);
      if(sent){row.proof=proof;row.sentAt=Date.now();row.status='sent';}
      else{row.status='failed';row.reason='El servicio de correo no confirmó el envío.';}
      delete row.job;write_('Invitations',key,row);
      return inviteSummary_(email,row);
    }));
  }
  lock_(()=>audit_(u,'invitations.batch',e.id+':'+items.length));
  return {items,remaining:MailApp.getRemainingDailyQuota()};
}
