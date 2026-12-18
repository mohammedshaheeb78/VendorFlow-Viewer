(() => {
'use strict';
const cfg=window.VENDORFLOW_CONFIG||{};
const supabaseUrl=cfg.supabaseUrl;
const supabaseKey=cfg.supabaseKey;
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(n)||0);
const date=s=>s?new Date(s+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):'—';
function invoiceAgeLabel(invoiceDate){const key=String(invoiceDate||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(key))return 'Not available';const [y,m,d]=key.split('-').map(Number),now=new Date(),today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()),start=Date.UTC(y,m-1,d),days=Math.round((today-start)/86400000);return days<0?'In '+Math.abs(days)+' '+(Math.abs(days)===1?'day':'days'):days+' '+(days===1?'day':'days');}
let db, user, page='overview', vendors=[], invoices=[], payments=[], payrollRows=[], staffOverview=null, channel, authMode='login', passwordRecovery=window.location.hash.includes('type=recovery');


function setupTheme(){
 const toggle=$('themeToggle'),media=window.__vfThemeMedia||window.matchMedia('(prefers-color-scheme: dark)');
 if(!toggle)return;
 let preference=window.__vfThemePreference||localStorage.getItem('vf_theme')||'system';
 function apply(){
  const resolved=preference==='system'?(media.matches?'dark':'light'):preference;
  document.documentElement.dataset.theme=resolved;
  document.documentElement.style.colorScheme=resolved;
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta)meta.content=resolved==='dark'?'#111827':'#172b4d';
  toggle.classList.toggle('is-dark',resolved==='dark');
  toggle.setAttribute('aria-label',resolved==='dark'?'Switch to light theme':'Switch to dark theme');
  toggle.title=resolved==='dark'?'Switch to light theme':'Switch to dark theme';
 }
 toggle.addEventListener('click',()=>{
  const current=document.documentElement.dataset.theme||'light';
  preference=current==='dark'?'light':'dark';
  try{localStorage.setItem('vf_theme',preference);}catch(e){}
  apply();
 });
 if(media.addEventListener)media.addEventListener('change',()=>{if(preference==='system')apply();});
 else if(media.addListener)media.addListener(()=>{if(preference==='system')apply();});
 apply();
}

function passkeyAvailable(){return !!(window.isSecureContext&&window.PublicKeyCredential&&db?.auth&&typeof db.auth.signInWithPasskey==='function'&&typeof db.auth.registerPasskey==='function');}
async function maybeOfferPasskeySetup(offer){
 if(!offer||!passkeyAvailable()||!db.auth.passkey?.list)return;
 try{
  const {data,error}=await db.auth.passkey.list();if(error)throw error;
  if(!data?.length&&window.confirm('Set up passkey sign-in on this device? You can use fingerprint, face unlock, or your Android screen lock. Password sign-in will remain available.')){
   const {error:registerError}=await db.auth.registerPasskey();if(registerError)throw registerError;
   window.alert('Passkey saved. You can now use fingerprint, face unlock, or your device screen lock to sign in.');
  }
 }catch(error){window.alert('Passkey setup was not completed. You can still sign in with your password.');}
}
function show(id){['auth-panel','pending-panel','rejected-panel','app-panel'].forEach(x=>$(x).classList.toggle('hidden',x!==id));}
function message(s){$('auth-message').textContent=s||'';}
function setMode(mode){authMode=mode;const signup=mode==='signup';$('passkey-button').classList.toggle('hidden',signup||!passkeyAvailable());$('passkey-divider').classList.toggle('hidden',signup||!passkeyAvailable());$('signup-tab').classList.toggle('active',signup);$('login-tab').classList.toggle('active',!signup);$('name-label').classList.toggle('hidden',!signup);$('full-name').required=signup;$('password').autocomplete=signup?'new-password':'current-password';$('auth-submit').textContent=signup?'Create account':'Sign in';message('');}
function switchPage(p){if(p==='payroll'&&user?.app_metadata?.vendorflow_payroll!=='true')return;page=p;document.querySelectorAll('.nav-tab').forEach(b=>b.classList.toggle('active',b.dataset.page===p));['overview','invoices','ledger','payroll'].forEach(x=>$(x+'-page').classList.toggle('hidden',x!==p));if(p==='payroll')loadPayrollSummary();if(p==='invoices')renderInvoices();}
function balance(v){return Number(v.opening_balance||0)+invoices.filter(i=>i.vendor_id===v.id).reduce((s,i)=>s+Number(i.amount||0),0)-payments.filter(p=>p.vendor_id===v.id).reduce((s,p)=>s+Number(p.amount||0),0);}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function renderInvoices(){
 const rows=[...invoices].sort((a,b)=>String(b.invoice_date||'').localeCompare(String(a.invoice_date||'')));
 $('invoice-list').innerHTML=rows.map(x=>{const vendor=vendors.find(v=>v.id===x.vendor_id);return '<tr><td>'+escapeHtml(x.invoice_no||'Invoice')+'</td><td>'+escapeHtml(vendor?.name||'Vendor')+'</td><td>'+date(x.invoice_date)+'</td><td><span class=\"ledger-type-pill invoice-pill\">'+escapeHtml(invoiceAgeLabel(x.invoice_date))+'</span></td><td>'+date(x.due_date)+'</td><td>'+money(x.amount)+'</td></tr>';}).join('')||'<tr><td colspan=\"6\" class=\"muted\">No invoices recorded.</td></tr>';
}
function render(){
 $('metric-vendors').textContent=vendors.length;
 $('metric-invoices').textContent=invoices.length;
 $('metric-payments').textContent=payments.length;
 $('metric-outstanding').textContent=money(vendors.reduce((s,v)=>s+balance(v),0));
 const sorted=[...vendors].sort((a,b)=>balance(b)-balance(a));
 $('overview-vendors').innerHTML=sorted.map(v=>'<div class="vendor-row"><div><div class="vendor-name">'+escapeHtml(v.name)+'</div><div class="vendor-sub">'+escapeHtml(v.code||v.phone||'Vendor')+'</div></div><div class="vendor-balance">'+money(balance(v))+'</div></div>').join('')||'<p class="muted">No vendors found.</p>';
 const localDateKey=(d=new Date())=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const today=localDateKey(),cutoff=new Date();cutoff.setDate(cutoff.getDate()+7);const limit=localDateKey(cutoff);
 const due=invoices.map(i=>({...i,vendor:vendors.find(v=>v.id===i.vendor_id),_dueKey:String(i.due_date||'').slice(0,10)}))
  .filter(i=>!i.is_paid&&/^\d{4}-\d{2}-\d{2}$/.test(i._dueKey)&&i._dueKey<=limit&&i.vendor&&balance(i.vendor)>0);
 due.sort((a,b)=>a._dueKey.localeCompare(b._dueKey));
 $('reminders').innerHTML=due.slice(0,10).map(i=>{const status=i._dueKey<today?'Overdue':i._dueKey===today?'Due today':'Upcoming';return '<div class="reminder-row"><div><strong>'+escapeHtml(i.vendor.name)+'</strong><div class="vendor-sub">'+escapeHtml(i.invoice_no||'Invoice')+' · '+date(i._dueKey)+'</div></div><span class="status-pill '+(status==='Overdue'?'overdue':status==='Due today'?'due-today':'upcoming')+'">'+status+'</span></div>'}).join('')||'<p class="muted">No upcoming invoices in the next seven days.</p>';
 renderLedgerList($('vendor-search').value||'');
 renderInvoices();
 renderCharts();
}
function renderCharts(){
 const host=$('activity-chart'),topHost=$('top-vendors');
 if(!host||!topHost)return;
 const months=[],now=new Date();
 for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push({key:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),label:d.toLocaleDateString('en-IN',{month:'short'}),inv:0,pay:0});}
 invoices.forEach(x=>{const m=months.find(a=>a.key===String(x.invoice_date||'').slice(0,7));if(m)m.inv+=Number(x.amount||0);});
 payments.forEach(x=>{const m=months.find(a=>a.key===String(x.payment_date||'').slice(0,7));if(m)m.pay+=Number(x.amount||0);});
 const max=Math.max(1,...months.flatMap(m=>[m.inv,m.pay]));
 host.innerHTML=months.map(m=>'<div class="month"><div class="bars"><i class="bar invoice" style="height:'+Math.max(3,m.inv/max*100)+'%" title="Invoices '+money(m.inv)+'"></i><i class="bar payment" style="height:'+Math.max(3,m.pay/max*100)+'%" title="Payments '+money(m.pay)+'"></i></div><small>'+m.label+'</small></div>').join('');
 const ranked=vendors.map(v=>({name:v.name,balance:balance(v)})).filter(v=>v.balance>0).sort((a,b)=>b.balance-a.balance).slice(0,5),top=Math.max(1,...ranked.map(x=>x.balance));
 topHost.innerHTML=ranked.length?ranked.map(x=>'<div class="rank"><div class="rank-top"><span>'+escapeHtml(x.name)+'</span><b>'+money(x.balance)+'</b></div><div class="rank-track"><div class="rank-fill" style="width:'+Math.max(2,x.balance/top*100)+'%"></div></div></div>').join(''):'<p class="muted">No outstanding balances yet.</p>';
}
function renderLedgerList(filter=''){
 const list=vendors.filter(v=>(v.name+' '+(v.code||'')+' '+(v.phone||'')).toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name));
 $('ledger-vendors').innerHTML=list.map((v,index)=>'<div class="vendor-row ledger-vendor-card tone-'+(index%4+1)+'"><button data-vendor="'+v.id+'"><span class="ledger-vendor-icon" aria-hidden="true">▣</span><span class="ledger-vendor-copy"><span class="vendor-name">'+escapeHtml(v.name)+'</span><span class="vendor-sub">'+escapeHtml(v.code||v.phone||'Tap to view complete history')+'</span></span></button><div class="vendor-balance">'+money(balance(v))+'</div></div>').join('')||'<p class="muted">No matching vendors.</p>';
}
function showLedger(id){
 const v=vendors.find(x=>x.id===id);if(!v)return;
 const rows=[
  ...invoices.filter(x=>x.vendor_id===id).map(x=>({date:x.invoice_date,sort:0,type:'Invoice',desc:x.invoice_no||'Invoice',amount:Number(x.amount||0),extra:'Invoice age: '+invoiceAgeLabel(x.invoice_date)+(x.due_date?' · Due '+date(x.due_date):'')})),
  ...payments.filter(x=>x.vendor_id===id).map(x=>({date:x.payment_date,sort:1,type:'Payment',desc:'Payment · '+(x.mode||'')+(x.reference?' · '+x.reference:''),amount:-Number(x.amount||0),extra:x.account_name||''}))
 ].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.sort-b.sort);
 let running=Number(v.opening_balance||0);
 const body=rows.map(r=>{running+=r.amount;return '<tr class="ledger-transaction-row '+(r.type==='Invoice'?'is-invoice':'is-payment')+'"><td>'+date(r.date)+'</td><td><span class="ledger-type-pill '+(r.type==='Invoice'?'invoice-pill':'payment-pill')+'">'+r.type+'</span></td><td>'+escapeHtml(r.desc)+'<div class="vendor-sub">'+escapeHtml(r.extra)+'</div></td><td class="ledger-amount '+(r.type==='Invoice'?'invoice-amount':'payment-amount')+'">'+money(Math.abs(r.amount))+'</td><td>'+money(running)+'</td></tr>'}).join('');
 $('ledger-detail').classList.remove('hidden');
 $('ledger-detail').innerHTML='<div class="panel-heading"><div><h2>'+escapeHtml(v.name)+'</h2><p>Complete transaction history · Read only</p></div><button id="close-ledger" class="quiet">Close</button></div><div class="ledger-balance-grid"><article class="ledger-balance-card ledger-opening"><span class="ledger-card-icon">◷</span><small>Opening balance</small><strong>'+money(v.opening_balance)+'</strong><em>Starting amount</em></article><article class="ledger-balance-card ledger-invoices"><span class="ledger-card-icon">▤</span><small>Total invoices</small><strong>'+money(invoices.filter(x=>x.vendor_id===id).reduce((s,x)=>s+Number(x.amount||0),0))+'</strong><em>Recorded purchases</em></article><article class="ledger-balance-card ledger-payments"><span class="ledger-card-icon">✓</span><small>Total payments</small><strong>'+money(payments.filter(x=>x.vendor_id===id).reduce((s,x)=>s+Number(x.amount||0),0))+'</strong><em>Payments recorded</em></article><article class="ledger-balance-card ledger-closing"><span class="ledger-card-icon">◈</span><small>Closing balance</small><strong>'+money(balance(v))+'</strong><em>Current vendor balance</em></article></div><div class="ledger-history"><div class="ledger-history-heading"><div><span class="ledger-eyebrow">ACCOUNT ACTIVITY</span><h3>Transaction history</h3></div><span class="ledger-history-count">'+(rows.length+1)+' entries</span></div><div class="table-wrap"><table class="ledger-table"><thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Amount</th><th>Balance</th></tr></thead><tbody><tr class="ledger-transaction-row opening-row"><td>—</td><td><span class="ledger-type-pill opening-pill">Opening</span></td><td>Opening balance</td><td>—</td><td>'+money(v.opening_balance)+'</td></tr>'+body+'</tbody></table></div></div>';
 $('close-ledger').onclick=()=>$('ledger-detail').classList.add('hidden');
}
async function loadData(){
 $('connection').textContent='Syncing';
 const [v,i,p]=await Promise.all([db.from('vendors').select('*').order('name'),db.from('invoices').select('*').order('invoice_date'),db.from('payments').select('*').order('payment_date')]);
 const err=v.error||i.error||p.error;if(err)throw err;
 vendors=v.data||[];invoices=i.data||[];payments=p.data||[];
 render();$('connection').textContent='Live';$('last-sync').textContent='Last synced '+new Date().toLocaleTimeString();
}
function renderStaffOverview(){
 const host=$('staff-overview-card');if(!host)return;
 if(!staffOverview){host.classList.add('hidden');return;}
 host.classList.remove('hidden');
 $('staff-overview-date').textContent='Today · '+date(staffOverview.summary_date);
 $('staff-active').textContent=staffOverview.active_staff;
 $('staff-present').textContent=staffOverview.present_today;
 $('staff-absent').textContent=staffOverview.absent_today;
 $('staff-leave').textContent=staffOverview.on_approved_leave;
 $('staff-pending').textContent=staffOverview.pending_leave_approvals;
 $('staff-attendance-note').textContent=staffOverview.attendance_entries+' attendance entr'+(staffOverview.attendance_entries===1?'y':'ies')+' recorded';
 $('staff-overview-note').textContent='Today: '+staffOverview.attendance_entries+' of '+staffOverview.active_staff+' active staff have attendance entries. Staff without an entry are not counted as absent.';
}
async function loadStaffOverview(){
 const host=$('staff-overview-card');if(!host||user?.app_metadata?.vendorflow_payroll!=='true')return;
 host.classList.remove('hidden');
 $('staff-overview-note').textContent='Loading today’s staff summary…';
 try{
  const {data,error}=await db.rpc('vendorflow_viewer_staff_overview');if(error)throw error;
  staffOverview=data?.[0]||null;renderStaffOverview();
 }catch(error){
  staffOverview=null;
  $('staff-overview-note').textContent='Staff overview unavailable: '+(error.message||String(error));
  host.classList.remove('hidden');
 }
}
function renderPayrollSummary(){
 const host=$('payroll-summary-list');if(!host)return;
 host.innerHTML=payrollRows.length?payrollRows.map(p=>'<article class="panel payroll-view-card"><div class="panel-heading"><div><h2>'+escapeHtml(p.staff_name)+'</h2><p>'+date(p.period_start)+' – '+date(p.period_end)+' · '+(p.salary_type==='monthly'?'Monthly salary':'Daily wage')+'</p></div><span class="readonly">APPROVED</span></div><div class="metrics payroll-metrics"><article class="metric blue"><span>Salary rate</span><strong>'+money(p.salary_amount)+'</strong></article><article class="metric teal"><span>Gross salary</span><strong>'+money(p.gross_amount)+'</strong></article><article class="metric violet"><span>Installments paid</span><strong>'+money(p.salary_installments)+'</strong></article><article class="metric amber"><span>Cash advances</span><strong>'+money(p.cash_advances_received)+'</strong></article></div><div class="payroll-view-total"><span>Deductions</span><strong>'+money(p.deductions)+'</strong><span>Net pay after deductions</span><strong>'+money(p.net_pay)+'</strong></div></article>').join(''):'<div class="panel"><p class="muted">No approved payroll summaries are available yet.</p></div>';
}
async function loadPayrollSummary(){
 const host=$('payroll-summary-list');if(!host)return;
 host.innerHTML='<div class="panel"><p class="muted">Loading approved payroll summaries…</p></div>';
 try{const {data,error}=await db.rpc('vendorflow_viewer_payroll_summary');if(error)throw error;payrollRows=data||[];renderPayrollSummary();}
 catch(error){host.innerHTML='<div class="panel"><p class="message">Payroll summary unavailable: '+escapeHtml(error.message||String(error))+'</p></div>';}
}
async function boot(){
 if(!supabaseUrl||!supabaseKey){show('auth-panel');message('App configuration is missing. Please contact the owner.');return;}
 db=window.supabase.createClient(supabaseUrl,supabaseKey,{auth:{storageKey:'vendorflow-viewer-auth-v1',experimental:{passkey:true}}});
 db.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY'){ passwordRecovery=true;show('auth-panel');$('auth-form').classList.add('hidden');$('forgot-password').classList.add('hidden');$('recovery-form').classList.remove('hidden');message('Choose a new password for your account.');}});
 const {data,error}=await db.auth.getSession();if(error)throw error;
 if(passwordRecovery){show('auth-panel');$('auth-form').classList.add('hidden');$('forgot-password').classList.add('hidden');$('recovery-form').classList.remove('hidden');return;}
 if(!data.session){show('auth-panel');if(passkeyAvailable()){
  $('passkey-button').classList.remove('hidden');$('passkey-divider').classList.remove('hidden');
  $('auth-submit').disabled=true;$('email').disabled=true;$('password').disabled=true;message('Checking for a saved passkey…');
  try{const {data:passkeyData,error:passkeyError}=await db.auth.signInWithPasskey();if(passkeyError)throw passkeyError;await establish(passkeyData.user,false);return;}
  catch(e){$('auth-submit').disabled=false;$('email').disabled=false;$('password').disabled=false;message('Ready to sign in. You can use your passkey or password.');}
 }else message('Sign in with your email and password.');return;}
 await establish(data.session.user);
}
async function establish(currentUser,offerPasskeySetup=false){
 user=currentUser;const meta=user.app_metadata||{};
 if(meta.vendorflow_access==='true'){show('app-panel');$('signout').classList.remove('hidden');await loadData();subscribe();await maybeOfferPasskeySetup(offerPasskeySetup);return;}
 const {data:profile,error}=await db.from('viewer_profiles').select('status').eq('user_id',user.id).maybeSingle();
 if(error)throw error;
 if(!profile){show('pending-panel');$('signout').classList.remove('hidden');return;}
 if(profile.status==='rejected'){show('rejected-panel');$('signout').classList.remove('hidden');return;}
 if(profile.status!=='approved'||meta.vendorflow_viewer!=='true'||meta.viewer_approved!=='true'){show('pending-panel');$('signout').classList.remove('hidden');return;}
 show('app-panel');$('signout').classList.remove('hidden');if(meta.vendorflow_payroll==='true'){$('payroll-tab').classList.remove('hidden');$('staff-overview-card').classList.remove('hidden');}await loadData();if(meta.vendorflow_payroll==='true'){await loadPayrollSummary();await loadStaffOverview();}subscribe();await maybeOfferPasskeySetup(offerPasskeySetup);
}
function subscribe(){
 if(channel)db.removeChannel(channel);
 channel=db.channel('vendorflow-viewer-live').on('postgres_changes',{event:'*',schema:'public'},()=>loadData().then(()=>{if(user?.app_metadata?.vendorflow_payroll==='true')loadStaffOverview();}).catch(e=>{$('connection').textContent='Sync issue';$('last-sync').textContent=e.message;})).subscribe();
}
async function signOut(){if(channel)db.removeChannel(channel);await db.auth.signOut();user=null;$('signout').classList.add('hidden');show('auth-panel');setMode('login');}
$('passkey-button').onclick=async()=>{
 if(!passkeyAvailable())return;
 $('passkey-button').disabled=true;$('auth-submit').disabled=true;message('Waiting for your device passkey…');
 try{const {data,error}=await db.auth.signInWithPasskey();if(error)throw error;await establish(data.user,false);}
 catch(err){message(err.message||'Passkey sign-in was not completed.');$('passkey-button').disabled=false;$('auth-submit').disabled=false;}
};
$('login-tab').onclick=()=>{ $('auth-form').classList.remove('hidden');$('recovery-form').classList.add('hidden');$('forgot-password').classList.remove('hidden');setMode('login');};
$('signup-tab').onclick=()=>{ $('auth-form').classList.remove('hidden');$('recovery-form').classList.add('hidden');$('forgot-password').classList.add('hidden');setMode('signup');};
$('forgot-password').onclick=async e=>{
 e.preventDefault();message('');
 const email=$('email').value.trim();
 if(!email){message('Enter your email address first, then tap Forgot password?');$('email').focus();return;}
 try{
  const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+window.location.pathname});
  if(error)throw error;
  message('If an account exists for this email, a password reset link has been sent. Check your inbox.');
 }catch(err){message(err.message||String(err));}
};
$('recovery-form').onsubmit=async e=>{
 e.preventDefault();message('');
 const password=$('new-password').value;
 if(password!==$('confirm-password').value){message('The passwords do not match.');return;}
 $('save-password').disabled=true;
 try{
  const {error}=await db.auth.updateUser({password});if(error)throw error;
  await db.auth.signOut();
  $('recovery-form').classList.add('hidden');$('auth-form').classList.remove('hidden');$('forgot-password').classList.remove('hidden');
  $('recovery-form').reset();setMode('login');message('Password updated successfully. You can now sign in with your new password.');
 }catch(err){message(err.message||String(err));}
 finally{$('save-password').disabled=false;}
};
$('auth-form').onsubmit=async e=>{
 e.preventDefault();message('');$('auth-submit').disabled=true;
 try{
  const email=$('email').value.trim(),password=$('password').value;
  if(authMode==='signup'){
   const {data,error}=await db.auth.signUp({email,password,options:{data:{full_name:$('full-name').value.trim()},emailRedirectTo:window.location.origin+window.location.pathname}});if(error)throw error;
   if(data.session&&data.user){await establish(data.user);}else message('Registration submitted. Check your email to confirm your address, then sign in. Your access will remain pending until the owner approves it.');
  }else{
   const {data,error}=await db.auth.signInWithPassword({email,password});if(error)throw error;await establish(data.user,true);
  }
 }catch(err){message(err.message||String(err));}finally{$('auth-submit').disabled=false;}
};
$('signout').onclick=signOut;$('pending-signout').onclick=signOut;$('rejected-signout').onclick=signOut;
document.querySelectorAll('.nav-tab').forEach(b=>b.onclick=()=>switchPage(b.dataset.page));
document.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>switchPage(b.dataset.goto));
$('vendor-search').oninput=e=>renderLedgerList(e.target.value);
$('ledger-vendors').onclick=e=>{const b=e.target.closest('[data-vendor]');if(b)showLedger(b.dataset.vendor);};
if('serviceWorker' in navigator)navigator.serviceWorker.register('./service-worker.js',{scope:'./'}).catch(()=>{});
setupTheme();setMode('login');boot().catch(e=>{show('auth-panel');message('Could not open VendorFlow Viewer: '+e.message);});
})();

// Global read-only search across vendors, invoices, payments and transaction details.
(()=>{
 const input=$('globalSearch'),results=$('globalSearchResults');if(!input||!results)return;
 const textOf=o=>Object.entries(o||{}).filter(([k,v])=>!['id','vendor_id','created_at','updated_at'].includes(k)&&v!=null&&typeof v!=='object').map(([k,v])=>String(v)).join(' ');
 function search(q){
  const needle=q.trim().toLowerCase();if(needle.length<2){results.hidden=true;results.innerHTML='';return;}
  const hits=[];
  vendors.forEach(v=>{if((v.name+' '+(v.code||'')+' '+(v.phone||'')+' '+textOf(v)).toLowerCase().includes(needle))hits.push({kind:'Vendor',vendorId:v.id,title:v.name,detail:[v.code,v.phone].filter(Boolean).join(' · ')||'Vendor account'});});
  invoices.forEach(x=>{const v=vendors.find(z=>z.id===x.vendor_id),hay=(textOf(x)+' '+(v?.name||'')).toLowerCase();if(hay.includes(needle))hits.push({kind:'Invoice',vendorId:x.vendor_id,title:(x.invoice_no||'Invoice')+' · '+(v?.name||'Vendor'),detail:[x.invoice_date?'Invoice '+x.invoice_date:'',x.due_date?'Due '+x.due_date:'','Amount '+money(x.amount)].filter(Boolean).join(' · ')});});
  payments.forEach(x=>{const v=vendors.find(z=>z.id===x.vendor_id),hay=(textOf(x)+' '+(v?.name||'')).toLowerCase();if(hay.includes(needle))hits.push({kind:'Payment',vendorId:x.vendor_id,title:'Payment · '+(v?.name||'Vendor'),detail:[x.payment_date,x.mode,x.reference?'Ref '+x.reference:'','Amount '+money(x.amount)].filter(Boolean).join(' · ')});});
  results.innerHTML=hits.length?hits.slice(0,30).map(x=>'<button type="button" class="global-search-result" data-search-vendor="'+String(x.vendorId||'')+'"><span class="global-search-kind">'+x.kind+'</span><strong>'+escapeHtml(x.title)+'</strong><small>'+escapeHtml(x.detail)+'</small></button>').join(''):'<p class="global-search-empty">No matching vendors, invoices or payments.</p>';
  results.hidden=false;
 }
 input.addEventListener('input',()=>search(input.value));
 results.addEventListener('click',e=>{const b=e.target.closest('[data-search-vendor]');if(!b)return;const id=b.dataset.searchVendor;if(id){switchPage('ledger');showLedger(id);}results.hidden=true;input.blur();});
 document.addEventListener('click',e=>{if(!e.target.closest('.global-search-wrap'))results.hidden=true;});
 input.addEventListener('focus',()=>{if(input.value.trim().length>=2)search(input.value);});
})();
