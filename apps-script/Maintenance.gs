/** Private daily task. Store only the latest aggregate report, outside the exam tables. */
function maintenanceReport_(){
  return {status:'never',lastRunAt:null,durationMs:0,tablesOk:0,tablesTotal:EXAMIA_.tables.length,
    quota:null,expired:0,pendingAttempts:null,trashed:0,failed:0,pending:null,issues:[]};
}

function maintenanceStatus_(u){
  assert_(u&&u.role==='administrador','Solo administrador.');
  let r=maintenanceReport_();
  try{
    const raw=PropertiesService.getScriptProperties().getProperty('MAINTENANCE_REPORT');
    if(raw){
      const report=JSON.parse(raw);
      assert_(Array.isArray(report?.issues)&&Number.isFinite(report.lastRunAt),'Informe inválido.');
      r=report;
    }
  }catch(err){
    r.status='error';r.issues.push('No se pudo leer el último informe.');
  }
  try{
    r.triggerActive=ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='runMaintenance_');
    if(!r.triggerActive)r.issues.push('No se detectó el mantenimiento diario.');
  }
  catch(err){r.triggerActive=false;r.issues.push('No se pudo consultar la programación.');}
  if(r.lastRunAt&&Date.now()-r.lastRunAt>36*3600000)r.issues.push('Han pasado más de 36 horas desde el último informe.');
  if(r.issues.length&&r.status==='ok')r.status='warning';
  return r;
}

function closeExpiredAttempts_(r,until){
  const due=a=>a&&a.status==='running'&&Number.isFinite(a.deadlineAt)&&a.deadlineAt<=r.lastRunAt;
  const candidates=list_('Attempts').filter(due);
  r.pendingAttempts=candidates.length;
  for(const a of candidates){
    if(r.expired>=50||Date.now()>=until)break;
    try{
      // A submission may have arrived after the scan. Read it again inside the write lock.
      const closed=lock_(()=>{
        const current=read_('Attempts',a.id);
        if(!due(current))return false;
        const version=read_('Versions',current.versionKey);
        assert_(current.id===a.id&&!current.receipt&&!current.score&&version?.questions?.length&&
          read_('Answers',a.id)?.answers,'Intento incompleto.');
        finalize_(current,version,'expired');
        return true;
      });
      if(closed)r.expired++;
      r.pendingAttempts--;
    }catch(err){/* Count as pending and continue with the next attempt. */}
  }
  if(r.pendingAttempts)r.issues.push('Quedan intentos vencidos por cerrar. Revisa los registros si persisten.');
}

function runMaintenance_(){
  const r=maintenanceReport_(),p=PropertiesService.getScriptProperties(),start=Date.now();
  // Reserve a short lease, never the global write lock, for the duration of the task.
  const lease=String(start+360000);
  if(!lock_(()=>{
    if(Number(p.getProperty('MAINTENANCE_UNTIL'))>start)return false;
    p.setProperty('MAINTENANCE_UNTIL',lease);
    return true;
  }))return;
  r.lastRunAt=start;
  const fail=message=>{r.status='error';r.issues.push(message);};
  try{
    const valid=new Set();
    for(const name of EXAMIA_.tables){
      try{
        const sh=sheet_(name),head=sh.getRange(1,1,1,2).getValues()[0];
        if(head[0]==='id'&&head[1]==='json')valid.add(name);
        if(name==='CodeHistory'&&(!p.getProperty('CODE_HISTORY_KEY')||
          (p.getProperty('CODE_HISTORY_STARTED')&&sh.getLastRow()<2)))fail('Revisa la integridad del historial de códigos.');
      }catch(err){/* Missing or inaccessible tables are reported together below. */}
    }
    r.tablesOk=valid.size;
    if(r.tablesOk!==r.tablesTotal)fail('Revisa las tablas y sus encabezados en la hoja privada.');
    try{
      r.quota=MailApp.getRemainingDailyQuota();
      if(r.quota<10)r.issues.push('Quedan menos de 10 destinatarios en la cuota de correo.');
    }catch(err){r.issues.push('No se pudo consultar la cuota de correo.');}
    if(['Attempts','Versions','Answers'].every(name=>valid.has(name))&&Date.now()<start+120000){
      try{closeExpiredAttempts_(r,start+120000);}
      catch(err){fail('No se pudieron revisar los intentos vencidos.');}
    }
    if(valid.has('Evidence')&&Date.now()<start+240000){
      try{
        const {trashed,failed,pending}=purgeEvidence_(start+240000);
        Object.assign(r,{trashed,failed,pending});
        if(pending)r.issues.push('Quedan imágenes vencidas por retirar. Revisa los permisos de Drive si persisten.');
      }catch(err){fail('No se pudieron revisar las imágenes vencidas.');}
    }
    if(Date.now()>=start+240000||(r.pendingAttempts===null&&Date.now()>=start+120000))
      r.issues.push('Se alcanzó el límite de tiempo de esta ejecución.');
    if(r.status!=='error')r.status=r.issues.length?'warning':'ok';
    r.durationMs=Date.now()-start;
    p.setProperty('MAINTENANCE_REPORT',JSON.stringify(r));
    return r;
  }finally{
    if(p.getProperty('MAINTENANCE_UNTIL')===lease)p.setProperty('MAINTENANCE_UNTIL','0');
  }
}
