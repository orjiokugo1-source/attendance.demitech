const $=s=>document.querySelector(s), sleep=ms=>new Promise(r=>setTimeout(r,ms));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ld=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const sv=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){toast('Storage full or blocked')}};
let people=ld('dt_people',[]), recs=ld('dt_recs',[]);
const cfg=Object.assign({th:.5,live:false,snd:true,fr:3,size:320,sess:'Session 1'},ld('dt_cfg',{}));
const vid=$('#vid'), cv=$('#cv'), ctx=cv.getContext('2d');
let matcher=null, ready=false, running=false, looping=false, facing='user', stream=null, tab='scan', cap=null, ac=null;
const trk={}, HINTS=['Look straight at the camera','Turn your head slightly LEFT','Turn your head slightly RIGHT','Look straight again','Look straight, relax your face'], POSE=['c','l','r','c','c'];
const byUid=u=>people.find(p=>p.uid===u), present=u=>recs.some(r=>r.u===u);
const chip=t=>$('#chip').textContent=t;
let tt; function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),2200)}
function beep(){try{const o=ac.createOscillator(),g=ac.createGain();o.connect(g);g.connect(ac.destination);o.frequency.value=880;g.gain.value=.08;o.start();o.stop(ac.currentTime+.12)}catch(e){}}

/* ---------- load library + models ---------- */
const SRC=['https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/dist/face-api.js','https://unpkg.com/@vladmandic/face-api@1.7.12/dist/face-api.js'];
async function loadLib(){
  for(const u of SRC){
    try{
      await new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=no;document.head.appendChild(s)});
      if(window.faceapi) return u.replace('dist/face-api.js','model/');
    }catch(e){}
  }
  throw new Error('lib');
}
async function init(){
  try{
    const base=await loadLib(); chip('Loading models…');
    try{await faceapi.tf.setBackend('webgl')}catch(e){}
    await faceapi.tf.ready();
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(base),faceapi.nets.faceLandmark68Net.loadFromUri(base),faceapi.nets.faceRecognitionNet.loadFromUri(base)]);
    ready=true; mk(); chip('Ready'); $('#go').disabled=false; $('#go').textContent='Start camera';
  }catch(e){chip('Load failed – check internet, reload'); $('#go').textContent='Reload'; $('#go').disabled=false; $('#go').onclick=()=>location.reload()}
}
function mk(){
  matcher=people.length?new faceapi.FaceMatcher(people.map(p=>new faceapi.LabeledFaceDescriptors(p.uid,p.d.map(a=>new Float32Array(a)))),cfg.th):null;
}

/* ---------- camera ---------- */
async function cam(){
  try{
    if(stream) stream.getTracks().forEach(t=>t.stop());
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:640},height:{ideal:480}},audio:false});
    vid.srcObject=stream; vid.classList.toggle('mirror',facing==='user');
    await vid.play(); $('#go').style.display='none'; running=true; chip('Scanning…'); loop();
  }catch(e){chip('Camera blocked – allow it (needs HTTPS)')}
}
$('#go').onclick=()=>{try{ac=new (window.AudioContext||window.webkitAudioContext)()}catch(e){} cam()};
$('#flip').onclick=()=>{facing=facing==='user'?'environment':'user'; if(running) cam()};

/* ---------- main loop ---------- */
async function loop(){
  if(looping) return; looping=true;
  while(running&&(tab==='scan'||tab==='enroll')&&!document.hidden){
    if(vid.readyState<2){await sleep(100);continue}
    const t=performance.now();
    try{await frame()}catch(e){}
    const d=performance.now()-t; if(d<90) await sleep(90-d);
  }
  looping=false;
}
document.addEventListener('visibilitychange',loop);

function box(b,text,col){
  const x=facing==='user'?cv.width-b.x-b.width:b.x;
  ctx.lineWidth=Math.max(3,cv.width/200); ctx.strokeStyle=col; ctx.strokeRect(x,b.y,b.width,b.height);
  const fs=Math.max(14,cv.width/28); ctx.font='bold '+fs+'px Arial';
  const w=ctx.measureText(text).width+16; let ty=b.y-fs-10; if(ty<0) ty=b.y+b.height+4;
  const tx=Math.min(Math.max(0,x),cv.width-w);
  ctx.fillStyle=col; ctx.fillRect(tx,ty,w,fs+8); ctx.fillStyle='#04120a'; ctx.fillText(text,tx+8,ty+fs);
}

function blink(t,lm){
  const q=lm.positions, d=(a,b)=>Math.hypot(q[a].x-q[b].x,q[a].y-q[b].y);
  const e=a=>(d(a+1,a+5)+d(a+2,a+4))/(2*d(a,a+3));
  const ear=(e(36)+e(42))/2; t.ear.push(ear); if(t.ear.length>30) t.ear.shift();
  const open=Math.max(...t.ear);
  if(ear<open*.78&&ear<.25) t.closed=true; else if(t.closed) t.blink=true;
}

async function frame(){
  const res=await faceapi.detectAllFaces(vid,new faceapi.TinyFaceDetectorOptions({inputSize:+cfg.size,scoreThreshold:.5})).withFaceLandmarks().withFaceDescriptors();
  const W=vid.videoWidth,H=vid.videoHeight; if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
  ctx.clearRect(0,0,W,H);
  if(tab==='enroll'){
    res.forEach(r=>box(r.detection.box,res.length>1?'One face only':'Face detected',res.length>1?'#e0a030':'#19c3a1'));
    enrollStep(res,W); return;
  }
  const now=Date.now();
  if(!res.length) chip('No face');
  for(const r of res){
    const m=matcher?matcher.findBestMatch(r.descriptor):null;
    if(!m||m.label==='unknown'){box(r.detection.box,'Unknown','#e5484d');chip('Unknown face – enroll first');continue}
    const p=byUid(m.label); if(!p) continue;
    let t=trk[p.uid]; if(!t||now-t.last>1200) t=trk[p.uid]={n:0,ear:[],closed:false,blink:false};
    t.last=now; t.n++;
    if(cfg.live) blink(t,r.landmarks);
    if(present(p.uid)){box(r.detection.box,p.name+' ✓','#19c3a1');chip('Already marked')}
    else if(t.n>=cfg.fr&&(!cfg.live||t.blink)){log(p,m.distance);box(r.detection.box,p.name+' ✓','#19c3a1')}
    else{box(r.detection.box,p.name+(cfg.live&&!t.blink?' – blink once':' …'),'#e0a030');chip(cfg.live&&!t.blink?'Blink once to verify':'Verifying…')}
  }
}

/* ---------- attendance ---------- */
function log(p,d){
  recs.push({u:p.uid,n:p.name,s:p.sid,t:Date.now(),c:Math.max(0,Math.round((1-d)*100)),ss:cfg.sess});
  sv('dt_recs',recs); renderRecs(); toast('✓ '+p.name+' marked present'); chip(p.name+' ✓');
  $('#latest').innerHTML='<b>'+esc(p.name)+'</b><br><small>'+new Date().toLocaleTimeString()+'</small>';
  if(cfg.snd) beep();
}
function renderRecs(){
  document.querySelectorAll('.cnt').forEach(e=>e.textContent=recs.length+' / '+people.length);
  $('#rlist').innerHTML=recs.slice().reverse().map(r=>'<div class="row"><div><b>'+esc(r.n)+'</b><br><small>'+esc(r.s||'—')+' · '+new Date(r.t).toLocaleTimeString()+'</small></div><span class="tag">'+r.c+'%</span></div>').join('')||'<small>No attendance yet</small>';
}
function renderPeople(){
  $('#pc').textContent=people.length;
  $('#plist').innerHTML=people.map(p=>'<div class="row"><div><b>'+esc(p.name)+'</b><br><small>'+esc(p.sid||'—')+'</small></div><button class="sm" data-del="'+p.uid+'">Delete</button></div>').join('')||'<small>No one enrolled yet</small>';
  renderRecs();
}
$('#plist').onclick=e=>{
  const u=e.target.dataset.del; if(!u) return; const p=byUid(u);
  if(!confirm('Delete '+p.name+'?')) return;
  people=people.filter(x=>x.uid!==u); recs=recs.filter(r=>r.u!==u); sv('dt_people',people); sv('dt_recs',recs); if(ready) mk(); renderPeople();
};

/* ---------- enrolment ---------- */
function resetEnroll(){cap=null;$('#estart').style.display='';$('#ecancel').style.display='none';$('#nm').value='';$('#sid').value='';$('#prog').textContent='Face the camera in good light. It takes 5 quick shots.'}
$('#estart').onclick=()=>{
  if(!running) return toast('Start the camera first (Scan tab)');
  if(!$('#nm').value.trim()) return toast('Type the name first');
  cap={d:[],last:0}; $('#estart').style.display='none'; $('#ecancel').style.display=''; $('#prog').textContent='Capturing 0/5 – '+HINTS[0];
};
$('#ecancel').onclick=()=>{cap=null;$('#estart').style.display='';$('#ecancel').style.display='none';$('#prog').textContent='Cancelled.'};
function yaw(lm){const q=lm.positions,a=q[0].x,b=q[16].x;return (q[30].x-(a+b)/2)/(b-a)}
function enrollStep(res,W){
  if(!cap){chip(res.length===1?'Face ready':res.length?'One face only':'No face');return}
  cap.hold=cap.hold||0;
  if(res.length!==1){cap.hold=0;chip(res.length?'One face only':'No face found');return}
  const r=res[0],now=Date.now(),i=cap.d.length,y=yaw(r.landmarks);
  if(r.detection.box.width<W*.22){cap.hold=0;chip('Come closer');return}
  if(r.detection.score<.6){cap.hold=0;chip('Hold still');return}
  const w=POSE[i];
  const ok=w==='c'?Math.abs(y)<.1:w==='l'?(y>.14&&y<.45):(y<-.14&&y>-.45);
  if(!ok){cap.hold=0;chip(HINTS[i]);return}
  cap.hold++; chip('Hold still…');
  if(cap.hold>=3&&now-cap.last>800){
    cap.d.push(Array.from(r.descriptor,v=>+v.toFixed(4))); cap.last=now; cap.hold=0;
    $('#prog').textContent='Captured '+cap.d.length+'/5'+(cap.d.length<5?' – '+HINTS[cap.d.length]:'');
    if(cap.d.length>=5) finishEnroll();
  }
}
function finishEnroll(){
  const c=cap, name=$('#nm').value.trim(), sid=$('#sid').value.trim(); cap=null;
  if(matcher){
    const hits=c.d.filter(a=>matcher.findBestMatch(new Float32Array(a)).label!=='unknown');
    if(hits.length>=3){
      const p=byUid(matcher.findBestMatch(new Float32Array(hits[0])).label);
      if(p&&!confirm('This face already looks enrolled as '+p.name+'. Save anyway?')){resetEnroll();return}
    }
  }
  people.push({uid:'p'+Date.now(),name,sid,d:c.d}); sv('dt_people',people); mk(); renderPeople(); resetEnroll(); toast(name+' enrolled ✓');
}

/* ---------- export ---------- */
const csv=rows=>'\uFEFF'+rows.map(r=>r.map(v=>{v=String(v==null?'':v);if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');
function dl(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
const stamp=()=>new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');
$('#ex1').onclick=()=>{if(!recs.length) return toast('No attendance yet'); dl('attendance_'+stamp()+'.csv',csv([['Session','Name','ID','Time','Match %']].concat(recs.map(r=>[r.ss,r.n,r.s,new Date(r.t).toLocaleString(),r.c]))),'text/csv')};
$('#ex2').onclick=()=>{if(!people.length) return toast('No one enrolled'); dl('full_roll_'+stamp()+'.csv',csv([['Session','Name','ID','Status','Time']].concat(people.map(p=>{const r=recs.find(x=>x.u===p.uid);return [cfg.sess,p.name,p.sid,r?'Present':'Absent',r?new Date(r.t).toLocaleString():'']}))),'text/csv')};
$('#ns').onclick=()=>{if(confirm('Start a new session? Export first – this clears the current list.')){recs=[];sv('dt_recs',recs);for(const k in trk)delete trk[k];renderRecs();$('#latest').innerHTML='<small>Nobody yet</small>'}};

/* ---------- settings & backup ---------- */
function save(){sv('dt_cfg',cfg)}
$('#sess').value=cfg.sess; $('#sess').oninput=e=>{cfg.sess=e.target.value.trim()||'Session';save()};
$('#th').value=cfg.th; $('#thv').textContent=(+cfg.th).toFixed(2);
$('#th').oninput=e=>{cfg.th=+e.target.value;$('#thv').textContent=cfg.th.toFixed(2);save();if(ready)mk()};
$('#fr').value=cfg.fr; $('#frv').textContent=cfg.fr;
$('#fr').oninput=e=>{cfg.fr=+e.target.value;$('#frv').textContent=cfg.fr;save()};
$('#size').value=cfg.size; $('#size').onchange=e=>{cfg.size=+e.target.value;save()};
$('#live').checked=cfg.live; $('#live').onchange=e=>{cfg.live=e.target.checked;save()};
$('#snd').checked=cfg.snd; $('#snd').onchange=e=>{cfg.snd=e.target.checked;save()};
$('#bk').onclick=()=>dl('enrolled_faces_'+stamp()+'.json',JSON.stringify(people),'application/json');
$('#imp').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{
  try{
    const a=JSON.parse(await e.target.files[0].text()); let n=0;
    if(!Array.isArray(a)) throw 0;
    for(const p of a){
      if(p&&p.uid&&p.name&&Array.isArray(p.d)&&p.d.length&&p.d.every(v=>Array.isArray(v)&&v.length===128)&&!byUid(p.uid)){people.push({uid:String(p.uid),name:String(p.name),sid:String(p.sid||''),d:p.d});n++}
    }
    sv('dt_people',people); if(ready) mk(); renderPeople(); toast(n+' people imported');
  }catch(err){toast('Invalid backup file')}
  e.target.value='';
};
$('#wipe').onclick=()=>{if(confirm('Erase ALL enrolled faces and attendance on this device?')){people=[];recs=[];sv('dt_people',people);sv('dt_recs',recs);if(ready)mk();renderPeople()}};

/* ---------- tabs ---------- */
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));
  tab=b.dataset.t;
  document.querySelectorAll('.p').forEach(p=>p.classList.toggle('on',p.id==='p-'+tab));
  $('#stage').style.display=(tab==='scan'||tab==='enroll')?'':'none';
  if(tab!=='enroll'&&cap) $('#ecancel').onclick();
  if(running) loop();
});

let dupe='';
const _enrollStep=enrollStep;
enrollStep=function(res,W){
  dupe='';
  if(res.length===1&&matcher){
    const m=matcher.findBestMatch(res[0].descriptor);
    if(m.label!=='unknown'){
      const p=byUid(m.label); dupe=p?p.name:'someone';
      box(res[0].detection.box,'Already enrolled','#e5484d');
      chip('Blocked: already enrolled as '+dupe);
      $('#prog').textContent='This face is already enrolled as '+dupe;
      if(cap){cap=null;$('#estart').style.display='';$('#ecancel').style.display='none'}
      return;
    }
  }
  _enrollStep(res,W);
};
const _est=$('#estart').onclick;
$('#estart').onclick=()=>{
  if(dupe) return toast('Blocked: this face is already enrolled as '+dupe);
  _est();
};
renderPeople();
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}
init();
const MATRIC=/^MOUAU\/[A-Z]{2,5}\/\d{2}\/\d{4,7}$/;
$('#sid').placeholder='Matric no. e.g. MOUAU/CME/22/117850';
$('#estart').onclick=()=>{
  if(!running) return toast('Start the camera first (Scan tab)');
  const n=$('#nm').value.trim(), m=$('#sid').value.trim().toUpperCase().replace(/\s+/g,'');
  if(!n) return toast('Type the name first');
  if(!MATRIC.test(m)) return toast('Use the format MOUAU/CME/22/117550');
  if(people.some(p=>(p.sid||'').toUpperCase()===m)) return toast('This matric number is already enrolled');
  $('#sid').value=m;
  cap={d:[],last:0,hold:0}; $('#estart').style.display='none'; $('#ecancel').style.display=''; $('#prog').textContent='Hold still and face the camera';
};
function finishEnroll(){
  const c=cap, name=$('#nm').value.trim(), sid=$('#sid').value.trim().toUpperCase(); cap=null;
  if(matcher){
    const hit=c.d.map(a=>matcher.findBestMatch(new Float32Array(a))).find(m=>m.label!=='unknown');
    if(hit){const p=byUid(hit.label); toast('Blocked: face already enrolled as '+(p?p.name:'someone')); resetEnroll(); return}
  }
  people.push({uid:'p'+Date.now(),name,sid,d:c.d}); sv('dt_people',people); mk(); renderPeople(); resetEnroll(); toast(name+' enrolled ✓');
           }
function wordDoc(title,head,rows){
  const t='<html><head><meta charset="utf-8"></head><body><h2>'+esc(title)+'</h2><p>'+new Date().toLocaleDateString()+'</p><table border="1" cellpadding="6" style="border-collapse:collapse"><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c==null?'':c)+'</td>').join('')+'</tr>').join('')+'</table></body></html>';
  dl('attendance_'+stamp()+'.doc',t,'application/msword');
}
const wb=document.createElement('button'); wb.className='g'; wb.textContent='Download Word'; $('#ex2').after(wb);
wb.onclick=()=>{
  if(!people.length) return toast('No one enrolled');
  wordDoc(cfg.sess+' – Attendance',['S/N','Name','Matric No','Status','Time'],people.map((p,i)=>{const r=recs.find(x=>x.u===p.uid);return [i+1,p.name,p.sid,r?'Present':'Absent',r?new Date(r.t).toLocaleTimeString():'']}));
};
async function jz(){ if(window.JSZip) return; await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)}); }
const X=s=>String(s==null?'':s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
async function docx(title,head,rows){
  try{await jz()}catch(e){return toast('Need internet once to make the Word file')}
  const cell=(t,b)=>'<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:r>'+(b?'<w:rPr><w:b/></w:rPr>':'')+'<w:t xml:space="preserve">'+X(t)+'</w:t></w:r></w:p></w:tc>';
  const row=(r,b)=>'<w:tr>'+r.map(c=>cell(c,b)).join('')+'</w:tr>';
  const bd='<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:space="0" w:color="000000"/>').join('')+'</w:tblBorders>';
  const body='<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>'+X(title)+'</w:t></w:r></w:p><w:p><w:r><w:t>'+new Date().toLocaleDateString()+'</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>'+bd+'</w:tblPr>'+row(head,1)+rows.map(r=>row(r)).join('')+'</w:tbl><w:p/>';
  const z=new JSZip();
  z.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>');
  const blob=await z.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='attendance_'+stamp()+'.docx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
wb.onclick=()=>{
  if(!people.length) return toast('No one enrolled');
  docx(cfg.sess+' – Attendance',['S/N','Name','Matric No','Status','Time'],people.map((p,i)=>{const r=recs.find(x=>x.u===p.uid);return [i+1,p.name,p.sid,r?'Present':'Absent',r?new Date(r.t).toLocaleTimeString():'']}));
};

if('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').catch(()=>{});

let hist=ld('dt_hist',[]);
function rollover(){
  const today=new Date().toDateString();
  const old=recs.filter(r=>new Date(r.t).toDateString()!==today);
  if(!old.length) return;
  hist=hist.concat(old); sv('dt_hist',hist);
  recs=recs.filter(r=>new Date(r.t).toDateString()===today);
  sv('dt_recs',recs); renderRecs();
  for(const k in trk) delete trk[k];
}
rollover();
setInterval(rollover,30000);
document.addEventListener('visibilitychange',rollover);
const hb=document.createElement('button');
hb.className='g'; hb.textContent='Download history'; $('#ns').after(hb);
hb.onclick=()=>{
  const all=hist.concat(recs); if(!all.length) return toast('No history yet');
  dl('attendance_history_'+stamp()+'.csv',csv([['Session','Name','ID','Date','Time','Match %']].concat(all.map(r=>[r.ss,r.n,r.s,new Date(r.t).toLocaleDateString(),new Date(r.t).toLocaleTimeString(),r.c]))),'text/csv');
};
[['lvl','Level (e.g. 500 Level)'],['crs','Course code (e.g. GET511)'],['lec','Lecturer name (e.g. Mr Igbokwe)']].forEach(([k,ph])=>{
  const i=document.createElement('input'); i.type='text'; i.placeholder=ph; i.value=cfg[k]||''; i.autocomplete='off';
  i.oninput=()=>{cfg[k]=i.value.trim();save()};
  $('#sess').after(i);
});
async function docx(title,head,rows){
  try{await jz()}catch(e){return toast('Need internet once to make the Word file')}
  const B='<w:rPr><w:b/></w:rPr>';
  const p=(t,o)=>'<w:p><w:r>'+(o||'')+'<w:t xml:space="preserve">'+X(t)+'</w:t></w:r></w:p>';
  const cell=(t,b)=>'<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>'+p(t,b?B:'')+'</w:tc>';
  const row=(r,b)=>'<w:tr>'+r.map(c=>cell(c,b)).join('')+'</w:tr>';
  const bd='<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:space="0" w:color="000000"/>').join('')+'</w:tblBorders>';
  const info=[['Course',cfg.crs],['Lecturer',cfg.lec],['Level',cfg.lvl],['Date',new Date().toLocaleDateString()]].filter(x=>x[1]);
  const present=rows.filter(r=>r[3]==='Present').length;
  const body=p('ATTENDANCE SHEET','<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>')
    +info.map(x=>'<w:p><w:r>'+B+'<w:t xml:space="preserve">'+x[0]+': </w:t></w:r><w:r><w:t xml:space="preserve">'+X(x[1])+'</w:t></w:r></w:p>').join('')
    +p('Present: '+present+' of '+rows.length)+'<w:p/>'
    +'<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>'+bd+'</w:tblPr>'+row(head,1)+rows.map(r=>row(r)).join('')+'</w:tbl><w:p/><w:p/>'
    +p('Signature: ______________________');
  const z=new JSZip();
  z.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>');
  const blob=await z.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='attendance_'+(cfg.crs?cfg.crs.replace(/\W+/g,'')+'_':'')+stamp()+'.docx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
