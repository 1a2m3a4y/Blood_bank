#!/usr/bin/env node
// Demo-only seed data. Never use real patient or donor information.
const GATEWAY=process.env.GATEWAY_URL||'http://localhost:3010';
const BOOTSTRAP_KEY=process.env.BOOTSTRAP_ADMIN_KEY||'bloodlink-local-bootstrap-key';
const PASSWORDS={admin:'AdminPass123!',hospital:'HospPass123!',bank:'BankPass123!',donor:'DonorPass123!'};
async function call(path,{method='GET',token,body,headers={}}={}){
 const res=await fetch(`${GATEWAY}${path}`,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{ }),...headers},...(body?{body:JSON.stringify(body)}:{})});
 const data=await res.json().catch(()=>({}));if(!res.ok){const error=new Error(data?.error?.message||`${method} ${path} failed (${res.status})`);error.status=res.status;throw error;}return data;
}
async function signIn(email,password){return call('/api/auth/login',{method:'POST',body:{email,password}});}
async function makePasswordPermanent(email,temp,password){const login=await signIn(email,temp);if(!login.user.must_change_password)return login;const changed=await call('/api/auth/change-password',{method:'POST',token:login.accessToken,body:{current_password:temp,new_password:password}});return changed;}
async function ensureAdmin(){
 try{const b=await call('/api/auth/bootstrap-admin',{method:'POST',headers:{'x-bootstrap-key':BOOTSTRAP_KEY},body:{email:'admin@bloodlink.local',full_name:'BloodLink Administrator',phone:'9000000000'}});return makePasswordPermanent(b.user.email,b.temporary_password,PASSWORDS.admin);}
 catch(e){if(e.status!==409)throw e;return signIn('admin@bloodlink.local',PASSWORDS.admin);}
}
async function ensureUser(admin,definition,password){
 const existing=await call(`/api/admin/users?q=${encodeURIComponent(definition.email)}&limit=20`,{token:admin.accessToken});
 const found=(existing.data||[]).find(u=>u.email.toLowerCase()===definition.email.toLowerCase());
 if(found){try{return await signIn(definition.email,password);}catch(_){const reset=await call(`/api/admin/users/${found.id}/reset-password`,{method:'POST',token:admin.accessToken});return makePasswordPermanent(definition.email,reset.temporary_password,password);}}
 const created=await call('/api/admin/users',{method:'POST',token:admin.accessToken,body:definition});
 return makePasswordPermanent(definition.email,created.temporary_password,password);
}
async function seed(){
 console.log(`Seeding demo BloodLink data at ${GATEWAY}`);
 const admin=await ensureAdmin();
 const hospitals=[];
 for(const [i,name] of ['City Care Hospital','Riverbend Hospital'].entries()) hospitals.push(await ensureUser(admin,{email:`hospital${i+1}@bloodlink.local`,full_name:name,phone:`900000001${i}`,role:'HOSPITAL',organisation:{name,licence_number:`HOSP-DEMO-${i+1}`,city:'Bengaluru',address:`${i+1} Demo Road`,phone:`900000001${i}`}},PASSWORDS.hospital));
 const banks=[];
 for(const [i,name] of ['Central Red Bank','Northside Blood Bank'].entries()) banks.push(await ensureUser(admin,{email:`bank${i+1}@bloodlink.local`,full_name:`${name} Staff`,phone:`900000002${i}`,role:'BLOOD_BANK',organisation:{name,licence_number:`BANK-DEMO-${i+1}`,city:'Bengaluru',address:`${i+1} Donation Avenue`,phone:`900000002${i}`}},PASSWORDS.bank));
 const donors=[];const groups=['O-','O+','A-','A+','B-','B+','AB-','AB+','O-','A+'];
 for(let i=0;i<groups.length;i++) donors.push(await ensureUser(admin,{email:`donor${i+1}@bloodlink.local`,full_name:`Demo Donor ${i+1}`,phone:`90000001${String(i).padStart(2,'0')}`,role:'DONOR',donor:{blood_group:groups[i],dob:`199${i%10}-05-12`,city:'Bengaluru'}},PASSWORDS.donor));
 const facilities=await call('/api/auth/facilities?type=BLOOD_BANK&limit=100',{token:admin.accessToken});
 for(const f of facilities.data||[]) if(!f.verified) await call(`/api/auth/facilities/${f.id}/verify`,{method:'PATCH',token:admin.accessToken,body:{verified:true}});
 const future=new Date(Date.now()+5*86400000).toISOString();
 for(let i=0;i<hospitals.length;i++){
   const key=`bloodlink-demo-request-${i+1}`;
   await call('/api/requests',{method:'POST',token:hospitals[i].accessToken,headers:{'Idempotency-Key':key},body:{blood_group:i?'A+':'O-',units_requested:i?2:3,component:'WHOLE_BLOOD',urgency:i?'ROUTINE':'URGENT',needed_by:future,city:'Bengaluru',blood_bank_id:banks[i].user?.id||banks[i].id,bank_name:i?'Northside Blood Bank':'Central Red Bank',bank_city:'Bengaluru',patient_ref:`DEMO-${i+1}`}});
 }
 console.log('Seed complete. Demo users use these passwords until reset:');
 console.log('  Admin: admin@bloodlink.local / AdminPass123!');
 console.log('  Hospitals: hospital1@bloodlink.local or hospital2@bloodlink.local / HospPass123!');
 console.log('  Banks: bank1@bloodlink.local or bank2@bloodlink.local / BankPass123!');
 console.log('  Donors: donor1@bloodlink.local through donor10@bloodlink.local / DonorPass123!');
}
seed().catch(err=>{console.error('Seed failed:',err.message);process.exit(1);});
