const TEAM = '2';
const plants = [
  ['Strawberry','สตรอว์เบอร์รี','ไม้ผล'], ['Tomato','มะเขือเทศ','ผักกินผล'],
  ['Lettuce','ผักสลัด','ผักใบ'], ['Chilli','พริก','ผักกินผล'], ['Kale','เคล','ผักใบ'], ['Melon','เมลอน','ไม้ผล'],
  ['Sweet basil','โหระพา','สมุนไพร'], ['Sunflower','ทานตะวัน','ไม้ดอก']
];
const materials = ['ดินร่วน','ปุ๋ยหมัก','ขุยมะพร้าว','ไบโอชาร์'];
const el = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let endpoint = '', connection = null;
let busy = false;
let checking = false;
let jobId='',demoStopped=false,stopping=false,epoch=0,lastLive=null;
function weight(value, detail) {
  el('net').textContent=Number.isFinite(value)?value.toLocaleString('th-TH',{maximumFractionDigits:1}):'—';
  el('sample').textContent=detail;
}
function stopButton(available) {
  el('stop').disabled=!available || stopping;
}
function show(message, gate = 0) {
  el('state').textContent = message;
  [...el('gates').children].forEach((item, i) => item.classList.toggle('on', i+1 === gate));
}
function lock(value) {
  busy = value;
  document.querySelectorAll('.card').forEach(card => card.disabled = value);
}
function mode() {
  el('badge').textContent = endpoint ? 'LIVE MODE' : 'DEMO MODE';
  el('footMode').textContent = endpoint ? 'โหมดเครื่องจริง · ทีม 2' : 'โหมดซ้อม · ทีม 2';
  el('url').value = endpoint || localStorage.getItem('ranger-db') || '';
  el('apiKey').value = localStorage.getItem('ranger-api-key') || '';
}
async function refresh() {
  if (!endpoint || checking || sending || dialog.open) return;
  checking = true;
  try {
    const generation=epoch;
    const r = await api('state');
    if(generation!==epoch) return;
    jobId=r.id || '';
    stopButton(!!jobId && ['WAIT','RUN','TARE'].includes(r.status));
    const live=r.live;
    const stale=!live || (r.now||Date.now())-live.at>20000;
    lastLive=stale?null:live;
    weight(stale?null:live.tank, stale?'รอสัญญาณล่าสุดจาก ESP32':live.hx===false?'HX711 ไม่ตอบสนอง · ตรวจสาย DT=16 SCK=17 และไฟ 5V':live.cal===false?'ยังไม่สอบเทียบเครื่องชั่ง · ส่ง e แล้ว w ทาง Serial Monitor':live.needZero?'กดตั้งศูนย์ขณะถังว่าง':'อัปเดต '+new Date(live.at).toLocaleTimeString('th-TH'));
    el('part').textContent=r.status==='RUN' && live && !stale && Number.isFinite(live.part)
      ? materials[r.gate-1]+' '+live.part.toFixed(1)+' กรัม'+(live.unit==='g'?' / '+live.target+' กรัม':''):'';
    el('tareInfo').textContent=r.tareNote || '';
    lock(['WAIT','RUN','STOPPING','TARE'].includes(r.status) || r.taring);
    el('tare').disabled=busy || stale;
    const label = {TARE:'กำลังตั้งศูนย์ถัง',STOPPING:'ส่งคำขอหยุดแล้ว · รอเครื่องยืนยัน',STOPPED:'เครื่องหยุดแล้ว',CANCELLED:'ยกเลิกก่อนเปิดช่อง',WAIT:'รอ ESP32 รับสูตร',RUN:'กำลังปล่อยส่วนผสม',DONE:'ปิดครบ 4 ช่องแล้ว',IDLE:'พร้อมเลือกพืช',ERROR:'เครื่องหยุด · ตรวจผลใน Jobs',RESET:'เครื่องรีสตาร์ตหรืองานหมดเวลารับคำสั่ง'};
    show((label[r.status] || r.status) + (r.plant ? ' · '+r.plant : ''),r.status==='RUN'?r.gate:0);
  } catch(e) {lock(true); weight(null,'ขาดการติดต่อ');el('tare').disabled=true;show('อ่านสถานะไม่ได้ · '+e.message);}
  finally {checking=false;}
}
el('tare').onclick=async()=>{
  if(busy || sending)return;
  if(!endpoint){weight(0,'โหมดซ้อม · ค่าจำลอง');return;}
  if(!confirm('นำวัสดุออกจากถังแล้ววางถังเปล่าให้นิ่ง ต้องการตั้งศูนย์หรือไม่?'))return;
  el('tare').disabled=true;epoch++;
  try{await api('tare');el('tareInfo').textContent='ส่งคำขอแล้ว · รอเครื่องอ่านถังเปล่า';}
  catch(e){el('tareInfo').textContent=e.message;}
  await refresh();
};
el('stop').onclick=async()=>{
  if(!endpoint){demoStopped=true;stopButton(false);show('หยุดการซ้อมแล้ว');return;}
  if(!jobId || stopping)return;
  stopping=true;epoch++;stopButton(false);
  try{await api('stop',{id:jobId});show('ส่งคำขอหยุดแล้ว · รอตรวจสถานะ');}
  catch(e){show('ยังยืนยันคำขอหยุดไม่ได้ · '+e.message);stopButton(true);}
  finally{stopping=false;await refresh();}
};
const form = el('recipeForm');
const dialog = el('editor');
const modeSelect = el('controlMode');
let selectedPlant;
let recipes;
let sending = false;
function drawFields() {
  const weighted = modeSelect.value === 'weight';
  const ratio=modeSelect.value==='ratio';
  el('totalBox').hidden=!ratio; el('totalG').disabled=!ratio;
  const saved = ratio ? [4,3,2,1] : recipes[modeSelect.value];
  el('fields').replaceChildren();
  materials.forEach((name,i) => {
    const label = document.createElement('label');
    label.textContent = (i+1)+'. '+name+' ('+(ratio?'ส่วน':weighted?'กรัม':'วินาที')+')';
    const field = document.createElement('input');
    Object.assign(field,{type:'number',required:true,min:ratio?'0.001':weighted?'1':'0.2',max:ratio?'1000000':weighted?'500':'5',step:'any',value:saved[i] ?? ''});
    label.append(field); el('fields').append(label);
  });
}
function previewRatio(){
  if(modeSelect.value!=='ratio')return;
  const parts=Array.from(el('fields').querySelectorAll('input'),f=>f.valueAsNumber);
  const sum=parts.reduce((a,b)=>a+b,0), total=el('totalG').valueAsNumber;
  if(sum>0 && total>0)el('feedback').textContent='เป้ารายช่อง '+parts.map(v=>(total*v/sum).toFixed(1)).join(' / ')+' กรัม';
}
modeSelect.onchange=()=>{drawFields();if(modeSelect.value==='ratio')previewRatio();else el('feedback').textContent='';};
el('fields').oninput=previewRatio;
el('totalG').oninput=previewRatio;
async function start(index) {
  if (busy || sending) return;
  selectedPlant = plants[index][0];
  const key = 'soil-recipes-'+TEAM+'-'+selectedPlant;
  sending=true;
  try {
    recipes = endpoint ? await api('recipe',{plant:selectedPlant}) :
      JSON.parse(localStorage.getItem(key) || 'null') || {time:[2,1,2,1],weight:[20,10,20,10]};
    modeSelect.value='time'; drawFields();
    el('plantTitle').textContent=plants[index][1];
    el('feedback').textContent=endpoint?'สูตรใน Firebase ของทีม':'สูตรซ้อมเก็บในเครื่องนี้';
    dialog.showModal();
  } catch(e){el('catalogNote').textContent='เปิดสูตรไม่ได้ · '+e.message;}
  finally {sending=false;}
}
form.onsubmit=async event=>{
  event.preventDefault();
  if(sending)return;
  const save = event.submitter?.id === 'saveRecipe';
  const ratio=modeSelect.value==="ratio";
  const mode = ratio?"weight":modeSelect.value;
  let values = Array.from(el('fields').querySelectorAll('input'),f=>f.valueAsNumber);
  if(ratio){
    const total=el('totalG').valueAsNumber;
    const parts=values.reduce((a,b)=>a+b,0);
    values=values.map(v=>Number((total*v/parts).toFixed(2)));
    if(values.some(v=>!Number.isFinite(v)||v<1||v>500)){
      el('feedback').textContent='น้ำหนักแต่ละช่องต้องอยู่ระหว่าง 1 ถึง 500 กรัม';return;
    }
  }
  if(!save && endpoint && mode==='weight' && lastLive && (lastLive.hx===false||lastLive.cal===false)){el('feedback').textContent='สั่งตามน้ำหนักไม่ได้ · '+(lastLive.hx===false?'HX711 ไม่ตอบสนอง':'เครื่องชั่งยังไม่สอบเทียบ');return;}
  const data={plant:selectedPlant,mode,values:JSON.stringify(values)};
  sending=true;
  try {
    if(save){
      if(endpoint) await api('save',data);
      recipes[mode]=values;
      if(!endpoint)localStorage.setItem('soil-recipes-'+TEAM+'-'+selectedPlant,JSON.stringify(recipes));
      el('feedback').textContent=endpoint?'บันทึกสูตรใน Firebase แล้ว':'บันทึกสูตรซ้อมในเครื่องนี้แล้ว';
      return;
    }
    if(endpoint){const job=await api('order',data);jobId=job.id;stopButton(true);weight(null,'รอข้อมูลเครื่องชั่ง');}
    dialog.close();location.hash='machine';lock(true);
    if(endpoint){show('ส่งสูตรแล้ว · รอ ESP32');return;}
    demoStopped=false;stopButton(true);
    let simulated=0;
    weight(mode==='weight'?0:null,'โหมดซ้อม · ค่าจำลอง');
    for(let i=0;i<4 && !demoStopped;i++){
      show('จำลองช่อง '+(i+1)+' · '+materials[i],i+1);
      const duration=mode==='time'?values[i]*1000:1000;
      for(let t=0;t<duration && !demoStopped;t+=100){
        if(mode==='weight')weight(simulated+values[i]*Math.min(1,(t+100)/duration),'โหมดซ้อม · ค่าจำลอง');
        await pause(100);
      }
      if(demoStopped)break;
      simulated+=values[i];show('ปิดช่อง '+(i+1),i+1);await pause(350);
    }
    show(demoStopped?'หยุดการซ้อมแล้ว':'ซ้อมเสร็จ · '+selectedPlant);stopButton(false);lock(false);
  } catch(e){el('feedback').textContent='ทำรายการไม่ได้ · '+e.message;}
  finally{sending=false;if(endpoint && !dialog.open)await refresh();}
};
dialog.oncancel=e=>{if(sending)e.preventDefault();};
el('cancelRecipe').onclick=()=>{if(!sending)dialog.close();};
const originals = plants.length;
const photos = ['strawberry','tomato','lettuce','chilli','kale'];
const localPlantsKey = 'wild-plants-'+TEAM;
function drawPlants(){
  const grid=el('plants'), query=el('search').value.trim().toLowerCase();
  grid.replaceChildren();
  plants.forEach(([id,name],index)=>{
    const group=el('group').value;
    if(group==='custom' && index<originals || group==='standard' && index>=5 || !(id+' '+name).toLowerCase().includes(query)) return;
    const card=document.createElement('button');
    card.className='card';card.disabled=busy;
    const img=document.createElement('img');
    img.src='assets/'+(photos[index]?photos[index]+'.jpg':'logo.png');img.alt='';
    const label=document.createElement('b');label.textContent=name;
    const action=document.createElement('span');action.textContent='▸ เริ่มดูแลพืช';
    card.append(img,label,action);card.onclick=()=>start(index);grid.append(card);
  });
  el('empty').hidden=grid.childElementCount>0;
  const add=document.createElement('button');add.className='add';
  add.innerHTML='<strong>＋</strong>เพิ่มพืชชนิดใหม่';add.onclick=addPlant;grid.append(add);
}
async function addPlant(){
  if(sending || checking)return;
  const name=prompt('ชื่อพืชชนิดใหม่')?.trim();
  if(!name || name.length>60){if(name)el('catalogNote').textContent='กรอกชื่อไม่เกิน 60 ตัวอักษร';return;}
  sending=true;
  try{
    const id=endpoint?(await api('addPlant',{name})).key:'custom-'+crypto.randomUUID();
    if(!endpoint){
      const saved=JSON.parse(localStorage.getItem(localPlantsKey)||'{}');
      saved[id]=name;localStorage.setItem(localPlantsKey,JSON.stringify(saved));
    }
    plants.push([id,name]);el('group').value='custom';el('search').value='';drawPlants();
  } catch(e){el('catalogNote').textContent=e.message;} finally{sending=false;}
}
async function loadPlants(){
  const target=endpoint;
  plants.splice(originals);drawPlants();
  try{
    const data=target?(await api('plants')).plants:JSON.parse(localStorage.getItem(localPlantsKey)||'{}');
    if(endpoint!==target)return;
    plants.splice(originals,Infinity,...Object.entries(data));drawPlants();
  } catch(e){el('catalogNote').textContent=e.message;}
}
el('search').oninput=drawPlants;el('group').onchange=drawPlants;
function navigate(){
  const page=['machine','settings'].includes(location.hash.slice(1))?location.hash.slice(1):'home';
  for(const id of ['home','machine','settings'])el(id).hidden=id!==page;
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+page));
}
window.addEventListener('hashchange',navigate);navigate();
materials.forEach((m,i)=>{const li=document.createElement('li');li.textContent=(i+1)+' '+m;el('gates').append(li);});
el('connect').onclick=async()=>{
  if(checking || sending || stopping || (busy && !endpoint))return;
  const address=el('url').value.trim().replace(/\/+$/,'');
  if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebasedatabase\.app|firebaseio\.com)$/.test(address)){
    el('note').textContent='กรอก Database URL จาก Firebase Console';return;
  }
  if(endpoint && endpoint!==address && busy){el('note').textContent='รอให้งานปัจจุบันจบก่อนเปลี่ยนฐานข้อมูล';return;}
  checking=true;
  try{
    const key=el('apiKey').value.trim();
    const next=await firebaseSession(address,key,el('email').value.trim(),el('password').value);
    await api('state',{},next);
    connection=next;endpoint=address;epoch++;el('password').value='';
    localStorage.setItem('ranger-db',address);localStorage.setItem('ranger-api-key',key);
    mode();await loadPlants();el('note').textContent='เชื่อมต่อ Firebase ของทีมแล้ว';
  }
  catch(e){el('note').textContent='เชื่อมต่อไม่ได้ · '+e.message;}
  finally{checking=false;await refresh();}
};
el('demo').onclick=()=>{if(checking || sending || stopping || (busy && jobId))return;jobId='';stopButton(false);weight(null,'โหมดซ้อม');endpoint='';connection=null;lastLive=null;el('tare').disabled=false;el('part').textContent='';el('tareInfo').textContent='';mode();loadPlants();lock(false);show('พร้อมทดลอง');el('note').textContent='โหมดซ้อมทำงานบนหน้าจอเท่านั้น';};
mode();loadPlants();refresh();setInterval(refresh,2000);