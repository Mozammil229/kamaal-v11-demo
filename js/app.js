import {api} from './api.js'
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
let mode='in', user=null, method='method1', file=null
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.remove('hidden');setTimeout(()=>t.classList.add('hidden'),3200)}
// Background select
const bgs={eye:'media/bg-eye',purple:'media/bg-purple',anime:'media/bg-anime'}
function setBg(v){localStorage.setItem('v11-bg',v);$('#bgSelect').value=v;const vid=$('#bgVideo');if(v==='water'){vid.pause();vid.removeAttribute('src');vid.load();vid.style.opacity=0;return}vid.style.opacity=1;vid.poster=bgs[v]+'.jpg';vid.src=bgs[v]+'.mp4';vid.play().catch(()=>{vid.src=bgs[v]+'.webm';vid.play().catch(()=>{})})}
$('#bgSelect').onchange=e=>setBg(e.target.value); setBg(localStorage.getItem('v11-bg')||'eye')
document.addEventListener('visibilitychange',()=>{const v=$('#bgVideo');document.hidden?v.pause():v.play().catch(()=>{})})
// Auth tabs
function setMode(m){mode=m;$('#tabIn').classList.toggle('active',m==='in');$('#tabUp').classList.toggle('active',m==='up');$('#nameField').classList.toggle('hidden',m==='in');$('#authBtn').textContent=m==='in'?'Sign In':'Create Account'}
$('#tabIn').onclick=()=>setMode('in');$('#tabUp').onclick=()=>setMode('up')
async function refreshCredits(){const r=await api.me();if(r.ok){$('#creditsPill').textContent=r.data.credits+' credits';$('#profileMeta').textContent=r.data.credits+' credits • '+(r.data.isPremium?'Premium':r.data.plan);return true}return false}
function showApp(u){user=u;$('#authSheet').classList.add('hidden');$('#appSheet').classList.remove('hidden');$('#profileName').textContent=u?.username||'Kamaal User';refreshCredits()}
$('#authForm').onsubmit=async e=>{e.preventDefault();$('#authBtn').disabled=true;const u=$('#username').value.trim(),p=$('#password').value;const r=mode==='in'?await api.login(u,p):await api.register($('#name').value.trim()||u,u,p);$('#authBtn').disabled=false;if(r.ok&&r.data?.user){toast('Welcome, '+r.data.user.username);showApp(r.data.user)}else toast(r.error||'Login nahi hua')}
$('#logoutBtn').onclick=async()=>{await api.logout();location.reload()}
// Methods
const methods=[...Array(6)].map((_,i)=>['method'+(i+1),'Kammal Method '+(i+1)]).concat([['ios1','Kammal iOS Method 1']])
$('#methods').innerHTML=methods.map(([id,n],i)=>`<button class="chip ${i?'':'active'}" data-m="${id}">${n}</button>`).join('')
$$('#methods .chip').forEach(b=>b.onclick=()=>{method=b.dataset.m;$$('#methods .chip').forEach(x=>x.classList.toggle('active',x===b))})
$$('.row .chip:not([data-m])').forEach(b=>b.onclick=()=>{b.parentElement.querySelectorAll('.chip').forEach(x=>x.classList.toggle('active',x===b))})
$('#file').onchange=e=>{file=e.target.files[0];if(file){$('#fileName').textContent=file.name+' • '+(file.size/1048576).toFixed(1)+' MB';$('#patchBtn').disabled=false}}
$('#patchBtn').onclick=async()=>{if(!file)return;$('#patchBtn').disabled=true;const r=await api.authorizePatch(method,file.size);if(r.ok&&r.data.authorized){$('#patchNote').textContent='Server check PASS — '+r.data.credits+' credits available. Demo mein patch charge nahi kiya gaya.';await api.releasePatch(r.data.patchToken);toast('Patch check PASS, credit charge nahi hua')}else toast(r.error||'Patch authorize nahi hua');$('#patchBtn').disabled=false;refreshCredits()}
// Dock
$$('.dock button').forEach(b=>b.onclick=()=>{$$('.dock button').forEach(x=>x.classList.toggle('active',x===b));$$('.view').forEach(v=>v.classList.toggle('hidden',v.dataset.view!==b.dataset.nav));if(!user&&b.dataset.nav!=='patch')toast('Pehle sign in karein')})
// Session restore
refreshCredits().then(ok=>{if(ok)showApp({username:localStorage.getItem('v11-user')||'Kamaal User'})})
