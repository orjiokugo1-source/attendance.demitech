const firebaseConfig = {
  apiKey: "AIzaSyBnaPbqYfSnw0AhoecPedkUBcr2khebzw0",
  authDomain: "demitech--qr.firebaseapp.com",
  projectId: "demitech--qr",
  storageBucket: "demitech--qr.firebasestorage.app",
  messagingSenderId: "597837144671",
  appId: "1:597837144671:web:f8c01a5b2fc3c5e87531ea"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

const $ = s => document.querySelector(s);
const X = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
let tt; function toast(t, isErr){ const e=$('#toast'); e.textContent=t; e.className='on'+(isErr?' err':''); clearTimeout(tt); tt=setTimeout(()=>e.className='',2200); }

const ROTATE_MS = 30000;
let sessionId = null, rotateTimer = null, unsub = null, currentToken = null;

function randToken(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36); }

$('#startBtn').onclick = async () => {
  const course = $('#course').value.trim(), title = $('#title').value.trim();
  const level = $('#level').value.trim(), lect = $('#lect').value.trim();
  if(!course || !lect) return toast('Enter at least course code and lecturer name', true);
  $('#startBtn').disabled = true;
  try{
    const ref = await db.collection('sessions').add({
      course, title, level, lecturer: lect,
      date: new Date().toLocaleDateString(),
      createdAt: Date.now()
    });
    sessionId = ref.id;
    $('#liveTitle').textContent = course + (title ? ' — ' + title : '');
    $('#setupCard').style.display = 'none';
    $('#liveCard').style.display = '';
    $('#countCard').style.display = '';
    $('#exportCard').style.display = '';
    rotateQR();
    rotateTimer = setInterval(rotateQR, ROTATE_MS);
    listenCheckins();
  }catch(e){
    toast('Could not start session — check internet', true);
  }
  $('#startBtn').disabled = false;
};

function rotateQR(){
  currentToken = randToken();
  const expiresAt = Date.now() + ROTATE_MS + 4000; // small grace window
  db.collection('sessions').doc(sessionId).update({ currentToken, expiresAt }).catch(()=>{});
  const payload = JSON.stringify({ s: sessionId, t: currentToken, exp: expiresAt });
  const holder = document.createElement('div');
  new QRCode(holder, { text: payload, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
  setTimeout(()=>{
    const c = holder.querySelector('canvas') || holder.querySelector('img');
    const box = $('#qrcanvas');
    box.replaceWith(c); c.id = 'qrcanvas'; c.style.width='220px'; c.style.height='220px';
  }, 30);
  animateRing();
}

function animateRing(){
  const start = Date.now();
  const fill = $('#ringFill');
  const CIRC = 97.4;
  cancelAnimationFrame(animateRing._raf);
  (function step(){
    const el = Date.now() - start;
    const frac = Math.min(el / ROTATE_MS, 1);
    fill.setAttribute('stroke-dashoffset', CIRC * frac);
    if(frac < 1) animateRing._raf = requestAnimationFrame(step);
  })();
}

function listenCheckins(){
  unsub = db.collection('sessions').doc(sessionId).collection('checkins')
    .orderBy('time', 'desc')
    .onSnapshot(snap => {
      const rows = [];
      snap.forEach(d => rows.push(d.data()));
      $('#cnt').textContent = rows.length;
      $('#list').innerHTML = rows.map(r =>
        '<div class="row"><div><b>'+X(r.name)+'</b><br><small>'+X(r.matric)+'</small></div>'+
        '<span class="tag">'+new Date(r.time).toLocaleTimeString()+'</span></div>'
      ).join('') || '<small>Nobody yet</small>';
      window._rows = rows;
    });
}

$('#endBtn').onclick = () => {
  clearInterval(rotateTimer);
  if(unsub) unsub();
  toast('Session ended. You can still export the list below.');
  $('#liveCard').style.display = 'none';
};

const csv = rows => '\uFEFF'+rows.map(r=>r.map(v=>{v=String(v==null?'':v);if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');
function dl(name, text, type){ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),3000); }
const stamp = () => new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');

$('#exCsv').onclick = () => {
  const rows = window._rows || [];
  if(!rows.length) return toast('No one checked in yet', true);
  dl('qr_attendance_'+stamp()+'.csv', csv([['Name','Matric No','Time']].concat(rows.map(r=>[r.name,r.matric,new Date(r.time).toLocaleTimeString()]))), 'text/csv');
};

$('#exDoc').onclick = async () => {
  const rows = window._rows || [];
  if(!rows.length) return toast('No one checked in yet', true);
  const B = '<w:rPr><w:b/></w:rPr>';
  const p = (t,o) => '<w:p><w:r>'+(o||'')+'<w:t xml:space="preserve">'+X(t)+'</w:t></w:r></w:p>';
  const cell = (t,b) => '<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>'+p(t,b?B:'')+'</w:tc>';
  const row = (r,b) => '<w:tr>'+r.map(c=>cell(c,b)).join('')+'</w:tr>';
  const bd = '<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:space="0" w:color="000000"/>').join('')+'</w:tblBorders>';
  const body = p('ATTENDANCE SHEET (QR)','<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>')
    + p('Course: '+($('#course').value||''))
    + p('Lecturer: '+($('#lect').value||''))
    + p('Date: '+new Date().toLocaleDateString())
    + p('Present: '+rows.length) + '<w:p/>'
    + '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>'+bd+'</w:tblPr>'+row(['Name','Matric No','Time'],1)+rows.map(r=>row([r.name,r.matric,new Date(r.time).toLocaleTimeString()])).join('')+'</w:tbl>';
  const z = new JSZip();
  z.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>');
  const blob = await z.generateAsync({type:'blob', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='qr_attendance_'+stamp()+'.docx'; document.body.appendChild(a); a.click(); a.remove();
};
