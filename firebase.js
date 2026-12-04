// Firebase Auth credentials stay in memory for this tab.
async function firebaseSession(url, key, email, password) {
  const options = {method:'POST', signal:AbortSignal.timeout(15000)};
  const signIn = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(key), {
    ...options, headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password,returnSecureToken:true})
  });
  const auth = await signIn.json();
  if (!signIn.ok) throw Error(auth.error?.message || 'เข้าสู่ระบบไม่ได้');
  let token = auth.idToken, refreshToken = auth.refreshToken, expires = Date.now()+Number(auth.expiresIn)*1000;
  let renewing;
  async function renew() {
    const res = await fetch('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(key),{
      method:'POST',signal:AbortSignal.timeout(15000),body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refreshToken})
    });
    const data = await res.json();
    if(!res.ok) throw Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');
    token=data.id_token;refreshToken=data.refresh_token;expires=Date.now()+Number(data.expires_in)*1000;
  }
  return async function request(path,method='GET',value,headers={}) {
    if(Date.now()+60000>=expires) {
      renewing ||= renew().finally(()=>{renewing=null;});
      await renewing;
    }
    const res=await fetch(url+'/teams/2/'+path+'.json?auth='+encodeURIComponent(token),{
      method,headers,body:JSON.stringify(value),signal:AbortSignal.timeout(15000),cache:'no-store'
    });
    if(res.status===412) throw Error('สถานะเครื่องเปลี่ยนแล้ว กรุณาตรวจอีกครั้ง');
    if(!res.ok) throw Error('Firebase '+res.status+' · ตรวจสิทธิ์บัญชีและ Database URL');
    return {value:await res.json(),etag:res.headers.get('ETag')};
  };
}
const defaults = {
  Strawberry:[2,1,2,1], Tomato:[2,2,1,1], Lettuce:[1,1,2,1], Chilli:[2,1,2,1],
  Kale:[1,1,2,1], Melon:[2,2,2,1], 'Sweet basil':[2,1,1,1], Sunflower:[3,1,1,1]
};
async function api(action,data={},database=connection){
  const recipePath='recipes/'+encodeURIComponent(data.plant||'');
  if(action==='plants')return {plants:(await database('plants')).value||{}};
  if(action==='addPlant'){
    const key='custom-'+crypto.randomUUID();
    await database('plants/'+key,'PUT',data.name);
    return {key};
  }
  if(action==='recipe'){
    const recipe=(await database(recipePath)).value;
    return {time:recipe?.time||defaults[data.plant]||[2,1,2,1],weight:recipe?.weight||[20,10,20,10]};
  }
  if(action==='save'){
    await database(recipePath+'/'+data.mode,'PUT',JSON.parse(data.values));
    return;
  }
  if(action==='state'){
    const [job,reading]=await Promise.all([database('current'),database('live')]);
    const current=job.value||{status:'IDLE'}, live=reading.value;
    return {...current,live,gate:live?.gate,taring:current.status==='TARE',
      tareNote:current.status==='TARE'?'รอเครื่องอ่านถังเปล่า':current.tareNote};
  }
  const {value:job,etag}=await database('current','GET',undefined,{'X-Firebase-ETag':'true'});
  if(!etag)throw Error('อ่านเวอร์ชันของงานไม่ได้');
  let next;
  if(action==='stop'){
    if(job?.id!==data.id || !['WAIT','RUN','TARE'].includes(job.status))throw Error('รอบงานเปลี่ยนแล้ว');
    next={...job,status:job.status==='RUN'?'STOPPING':'CANCELLED'};
  } else {
    if(!['order','tare'].includes(action))throw Error('คำสั่งไม่ถูกต้อง');
    if(['RUN','WAIT','STOPPING','TARE'].includes(job?.status))throw Error('เครื่องมีงานอยู่แล้ว');
    // Archive the preceding job before allowing its current slot to be reused.
    if(job?.status==='CANCELLED' && job.plant && job.id)await database('jobs/'+encodeURIComponent(job.id),'PUT',job);
    next={id:crypto.randomUUID(),time:{'.sv':'timestamp'},status:action==='tare'?'TARE':'WAIT'};
    if(action==='order')Object.assign(next,{plant:data.plant,mode:data.mode,targets:JSON.parse(data.values)});
  }
  await database('current','PUT',next,{'if-match':etag});
  if(next.status==='CANCELLED' && next.plant) await database('jobs/'+encodeURIComponent(next.id),'PUT',next);
  return next;
}
