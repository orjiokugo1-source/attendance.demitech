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
let tt; function toast(t, isErr){ const e=$('#toast'); e.textContent=t; e.className='on'+(isErr?' err':''); clearTimeout(tt); tt=setTimeout(()=>e.className='',2200); }

const MATRIC = /^MOUAU\/[A-Z]{2,5}\/\d{2}\/\d{4,7}$/;

function loadReg(){
  const name = localStorage.getItem('qr_name'), mat = localStorage.getItem('qr_mat');
  if(name && mat){
    $('#regCard').style.display = 'none';
    $('#scanCard').style.display = '';
    $('#camCard').style.display = '';
    $('#whoami').textContent = name + ' (' + mat + ')';
  }
}
loadReg();

$('#saveReg').onclick = () => {
  const name = $('#sname').value.trim(), mat = $('#smat').value.trim().toUpperCase().replace(/\s+/g,'');
  if(!name) return toast('Enter your name', true);
  if(!MATRIC.test(mat)) return toast('Use the format MOUAU/CME/22/117550', true);
  localStorage.setItem('qr_name', name);
  localStorage.setItem('qr_mat', mat);
  loadReg();
};
$('#editReg').onclick = () => {
  localStorage.removeItem('qr_name'); localStorage.removeItem('qr_mat');
  $('#regCard').style.display=''; $('#scanCard').style.display='none'; $('#camCard').style.display='none';
  stopScanning();
};

let scanning = false, stream = null, loopId = null;
const vid = $('#vid'), cv = $('#cv'), ctx = cv.getContext('2d');

$('#scanBtn').onclick = async () => {
  try{
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    vid.srcObject = stream;
    await vid.play();
    scanning = true;
    $('#scanBtn').style.display = 'none';
    $('#stopScan').style.display = '';
    $('#chip').textContent = 'Point at the lecturer\'s QR';
    scanLoop();
  }catch(e){
    toast('Camera blocked — allow it to scan', true);
  }
};
$('#stopScan').onclick = stopScanning;
function stopScanning(){
  scanning = false;
  if(loopId) cancelAnimationFrame(loopId);
  if(stream) stream.getTracks().forEach(t=>t.stop());
  $('#scanBtn').style.display = '';
  $('#stopScan').style.display = 'none';
}

function scanLoop(){
  if(!scanning) return;
  if(vid.readyState === vid.HAVE_ENOUGH_DATA){
    cv.width = vid.videoWidth; cv.height = vid.videoHeight;
    ctx.drawImage(vid, 0, 0, cv.width, cv.height);
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const code = jsQR(img.data, img.width, img.height);
    if(code){
      handleScan(code.data);
      return; // pause loop until handled
    }
  }
  loopId = requestAnimationFrame(scanLoop);
}

async function handleScan(text){
  let data;
  try{ data = JSON.parse(text); }catch(e){ toast('That is not an attendance QR code', true); return resumeScan(); }
  if(!data.s || !data.t || !data.exp) { toast('Not a valid attendance code', true); return resumeScan(); }
  if(Date.now() > data.exp){
    toast('Code expired — ask your lecturer to refresh', true);
    return resumeScan();
  }
  const name = localStorage.getItem('qr_name'), mat = localStorage.getItem('qr_mat');
  $('#chip').textContent = 'Checking…';
  try{
    const sessRef = db.collection('sessions').doc(data.s);
    const sessDoc = await sessRef.get();
    if(!sessDoc.exists){ toast('Session not found', true); return resumeScan(); }
    if(sessDoc.data().currentToken !== data.t){
      toast('Code already changed — scan the latest one', true);
      return resumeScan();
    }
    const ciRef = sessRef.collection('checkins').doc(mat);
    const ciDoc = await ciRef.get();
    if(ciDoc.exists){
      toast('You are already marked present ✓');
    }else{
      await ciRef.set({ name, matric: mat, time: Date.now(), token: data.t });
      toast('✓ Marked present for '+sessDoc.data().course);
    }
    stopScanning();
  }catch(e){
    toast('Could not reach the server — check internet', true);
    resumeScan();
  }
}
function resumeScan(){ if(scanning){ $('#chip').textContent='Point at the lecturer\'s QR'; loopId = requestAnimationFrame(scanLoop); } }
