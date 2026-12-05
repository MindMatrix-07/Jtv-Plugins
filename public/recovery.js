const $=s=>document.querySelector(s);
const kind=new URLSearchParams(location.search).get('mode')==='id'?'id':'password';
let challengeId='',resetTicket='',publicId='';
$('#recovery-title').textContent=kind==='id'?'Find your account ID':'Reset your password';
document.title='JTV · '+(kind==='id'?'Find account ID':'Reset password');
async function post(action,body){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
 try{const r=await fetch('/api/account/recovery/'+action,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});const d=await r.json();if(!r.ok)throw new Error(d.error||'Recovery failed. Please retry.');return d;}finally{clearTimeout(timer);}
}
async function submit(form,action){
 $('#recovery-error').textContent='';const button=form.querySelector('button[type=submit]');button.disabled=true;
 try{await action();}catch(e){$('#recovery-error').textContent=e.name==='AbortError'?'The request timed out. Please retry.':e.message;}finally{button.disabled=false;}
}
$('#recovery-phone-form').addEventListener('submit',e=>{e.preventDefault();submit(e.currentTarget,async()=>{
 const d=await post('send',{phone:$('#recovery-phone').value,kind});challengeId=d.challengeId;
 $('#recovery-sent').textContent='Enter the code sent to the number ending in '+$('#recovery-phone').value.replace(/\D/g,'').slice(-4)+'.';
 $('#recovery-phone-form').hidden=true;$('#recovery-code-form').hidden=false;$('#recovery-restart').hidden=false;$('#recovery-code').focus();
});});
$('#recovery-code-form').addEventListener('submit',e=>{e.preventDefault();submit(e.currentTarget,async()=>{
 const d=await post('verify',{challengeId,kind,otp:$('#recovery-code').value});publicId=d.publicId;resetTicket=d.resetTicket||'';
 $('#recovery-code').value='';challengeId='';$('#recovery-code-form').hidden=true;$('#recovery-result').hidden=false;$('#recovered-id').value=publicId;
 if(kind==='password'){
  if(!resetTicket)throw new Error('Please verify your number again.');
  $('#recovery-description').textContent='Choose a new password. Your account and channels stay the same.';
  $('#recovery-password-form').hidden=false;$('#recovery-password').focus();
 }else{
  $('#recovery-description').textContent='Your account ID is ready.';$('#recovery-signin').hidden=false;$('#recovery-reset-link').hidden=false;
 }
});});
$('#recovery-password-form').addEventListener('submit',e=>{e.preventDefault();submit(e.currentTarget,async()=>{
 const password=$('#recovery-password').value,confirmPassword=$('#recovery-confirm').value;
 if(password!==confirmPassword)throw new Error('The passwords do not match.');
 await post('reset',{resetTicket,password,confirmPassword});resetTicket='';$('#recovery-password-form').reset();$('#recovery-password-form').hidden=true;
 $('#recovery-success').textContent='Password updated. Sign in on the website or return to the app with this ID and your new password.';
 $('#recovery-title').textContent='Password updated';$('#recovery-description').textContent='Your account and channels stay the same.';
 $('#recovery-success').hidden=false;$('#recovery-signin').hidden=false;$('#recovery-restart').hidden=true;
});});
$('#recovery-show-password').addEventListener('change',e=>{for(const id of ['#recovery-password','#recovery-confirm'])$(id).type=e.target.checked?'text':'password';});
$('#recovery-restart').addEventListener('click',()=>{
 challengeId='';resetTicket='';publicId='';$('#recovery-code').value='';$('#recovery-error').textContent='';$('#recovery-code-form').hidden=true;$('#recovery-result').hidden=true;$('#recovery-password-form').reset();$('#recovery-password-form').hidden=true;$('#recovery-password').type='password';$('#recovery-confirm').type='password';$('#recovery-success').hidden=true;$('#recovery-signin').hidden=true;$('#recovery-reset-link').hidden=true;$('#recovery-restart').hidden=true;$('#copy-recovered-id').textContent='Copy ID';$('#recovery-description').textContent='Verify the number registered to your account.';$('#recovery-phone-form').hidden=false;$('#recovery-phone').focus();
});
$('#copy-recovered-id').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(publicId);$('#copy-recovered-id').textContent='ID copied';}catch{$('#recovered-id').select();$('#recovery-error').textContent='Select and copy your account ID.';}});
let openingSignIn=false;
$('#recovery-signin').addEventListener('click',async e=>{e.preventDefault();if(openingSignIn)return;openingSignIn=true;try{const r=await fetch('/api/account/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error('Could not open sign in. Please retry.');try{sessionStorage.setItem('recoveredAccountId',publicId);}catch{}location.assign('/');}catch(error){$('#recovery-error').textContent=error.message;openingSignIn=false;}});
addEventListener('pagehide',()=>{resetTicket='';challengeId='';$('#recovery-password-form').reset();$('#recovery-code').value='';});
