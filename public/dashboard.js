const screenArea = document.querySelector('#screen');
const nav = document.querySelector('nav');
const identity = document.querySelector('#identity');
const alertBox = document.querySelector('[role=alert]');
const sections = {events:'Events', news:'News', pages:'Pages', applications:'Membership applications', members:'Member directory', messages:'Messages', accounts:'Staff Accounts'};
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let user, section, rows, authenticatorLabel, hosted;
let photoLimit=5*1048576;
async function api(path, body, signal) {
  const response = await fetch('/admin/'+path,body ? {method:'POST',body,headers:typeof body==='string'?{'Content-Type':'application/json'}:{}} : {signal});
  if (response.status === 401) return location.reload();
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Dashboard request failed (HTTP '+response.status+'). Refresh the page or restart the app.');
  const result = await response.json();
  if (!response.ok) throw Error(result.message);
  return result;
}
function error(e) {
  alertBox.textContent = e.message;
  alertBox.scrollIntoView({block:'center'});
}
const accountRoles = {
  editor: ['Content editor', 'Manage events and news. View, edit and publish pages.'],
  membership: ['Membership secretary', 'Read messages, review applications and add or update members. Member deletion is disabled by default.'],
  owner: ['Owner', 'Access all tabs, manage staff permissions and delete member records.']
};
let access, rolePresets;
const can = key => !access || access.includes(key);
function permissionPanel(role,custom) {
  const owner=role==='owner';
  const selected=custom || rolePresets[role] || [];
  const keys=['events','news','pages','applications','members','messages'];
  if (owner) keys.push('accounts');
  return `<details class="permissions">
    <summary>Customize permissions</summary>
    <p>${owner?'Owners have full access. These permissions are read-only.':'Turning off View clears editing and deletion. Edit includes publishing content or deciding applications.'}</p>
    <div class="permission-grid">
      <strong>Section</strong><strong>View</strong><strong>Edit</strong><strong>Delete</strong>
      ${keys.map(key=>
        `<span>${sections[key]}</span>`+['View','Edit','Delete'].map((action,index)=>{
          const value=index || key==='pages'?key+'.'+action.toLowerCase():key;
          if ((key==='messages' && index) || (['pages','applications'].includes(key) && index===2))
            return '<span aria-hidden="true">&ndash;</span>';
          return `<input type="checkbox" aria-label="${action} ${sections[key]}" value="${value}" ${owner?'checked disabled':selected.includes(value)?'checked':''}>`;
        }).join('')).join('')}
    </div>
    ${owner?'':'<button type="button" data-reset-access>Restore standard permissions</button>'}
  </details>`;
}
function selectedPermissions(container,role) {
  if (role==='owner') return '';
  const values=Array.from(container.querySelectorAll('.permissions input:checked'),input=>input.value);
  if (!values.length) throw Error('Select at least one section or deactivate the account.');
  const preset=rolePresets[role];
  return values.length===preset.length && values.every(key=>preset.includes(key))?'':values.join(',');
}
function credentials(action, label) {
  return `<form data-action="${action}">
    ${action==='accounts'?'<h2 id="staff-title">Create a staff account</h2>':''}
    ${action==='accounts' && hosted?'<small>Share the password securely. Staff set up an authenticator at first sign-in.</small>':''}
    <label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label><span>Password${action==='accounts'?' <small>(15+ characters)</small>':''}</span><input name="password" autocomplete="${action==='login'?'current':'new'}-password" type="password" minlength="${action==='login'?1:15}" maxlength="256" required>
    ${action==='setup'?'<small>Use at least 15 characters.</small>':''}</label>
    ${action==='accounts'?`<label>Role<select name="role">
      ${Object.entries(accountRoles).map(([key,[name]])=>`<option value="${key}">${name}</option>`).join('')}
    </select></label>
    ${permissionPanel('editor')}
    <details id="role-guide">
      <summary>Standard permissions by role</summary>
      <dl>${Object.entries(accountRoles).map(([key,[name,description]])=>`
        <div data-role="${key}"><dt>${name}</dt><dd>${description}</dd></div>`).join('')}
        <div><dt>System administrator</dt><dd>Has full owner access. This protected account cannot be demoted, deactivated or deleted.</dd></div>
      </dl>
    </details>
    <p role="alert"></p>
    <div class="staff-submit"><button type="button" id="cancel-staff">Cancel</button><button class="button">${label}</button></div>
    `:`<button class="button">${label}</button>`}</form>`;
}
async function start() {
  const session = await api('session');
  user = session.admin;
  hosted=session.hosted;
  access=session.access;
  rolePresets=session.presets;
  authenticatorLabel='Tigray Community of Houston - '+(session.hosted?'Production':'Dev');
  if (user && !['owner','editor','membership'].includes(user.role))
    throw Error('Could not load your role. Refresh and sign in again.');
  if (session.hosted) photoLimit=4*1048576;
  if (!user) {
    screenArea.innerHTML = `<div class="login"><p class="eyebrow">Community dashboard</p>
      <h1>${session.setup?'Create the first administrator':'Sign in'}</h1>
      ${session.setup?credentials('setup','Create account'):credentials('login','Sign in')}</div>`;
    return;
  }
  identity.innerHTML = `<details class="profile-menu">
    <summary><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/></svg>Account</summary>
    <div>
      <span class="profile-initial" aria-hidden="true">${esc(Array.from(user.email)[0].toUpperCase())}</span>
      <small>Signed in as</small><strong>${esc(user.email)}</strong>
      <button id="${session.hosted?'logout':'logout-all'}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M10 12h11m-5-5 5 5-5 5"/></svg>Sign out</button>
    </div>
  </details>`;
  const profile=identity.querySelector('details');
  document.addEventListener('click',event=>{
    if (!profile.contains(event.target)) profile.open=false;
  });
  profile.addEventListener('focusout',event=>{
    if (event.relatedTarget && !profile.contains(event.relatedTarget)) profile.open=false;
  });
  profile.addEventListener('keydown',event=>{
    if (event.key==='Escape' && profile.open) {
      profile.open=false;
      profile.querySelector('summary').focus();
    }
  });
  for (const key of Object.keys(sections)) if (!can(key==='pages'?'pages.view':key)) delete sections[key];
  if (can('members')) sections.defter='Defter';
  {
    const warning=document.createElement('small');
    warning.setAttribute('role','status');
    warning.textContent='Another session is active. If you do not recognize it, secure your account.';
    warning.hidden=!session.concurrent;
    identity.append(warning);
    if (user.role==='owner') sections.security='Security activity';
    const updateAlerts=count=>{
      recentAlerts=count;
      const badge=nav.querySelector('[data-security-alerts]');
      if (badge) badge.textContent=count?' ('+count+')':'';
    };
    updateAlerts(session.alerts);
    let expires=session.expires;
    async function checkSession() {
      if (Date.now()>=expires) screenArea.hidden=true;
      try {
        const current=await api('session');
        if (current.admin?.id!==user.id || current.admin.role!==user.role) return location.reload();
        warning.hidden=!current.concurrent;
        updateAlerts(current.alerts);
        expires=current.expires;
        screenArea.hidden=false;
      } catch { location.reload(); }
    }
    setInterval(checkSession,30000);
    window.addEventListener('focus',checkSession);
    window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  }
  await render();
}
const submitted = row => new Date(row.created_at).toLocaleDateString('en-US',{timeZone:'America/Chicago'});
const fullName=row=>[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(' ');
const nameOrder=new Intl.Collator('en',{sensitivity:'base'});
const applicant = row => {
  const name=fullName(row);
  return esc(section==='members'?name.toUpperCase():name);
};
async function confirmMembershipChange(row,target,count) {
  const member=target && row.matches.find(m=>m.id===target);
  const dialog=document.createElement('dialog');
  dialog.className='membership-receipt review-confirmation';
  dialog.setAttribute('aria-labelledby','review-title');
  dialog.setAttribute('aria-describedby','review-description');
  const name=member ? applicant(member)+(row.matches.length>1?' ('+esc(member.cell)+')':'') : applicant(row);
  dialog.innerHTML=`<div class="receipt-mark" aria-hidden="true">
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16 3 5 7v8q0 9 11 14 11-5 11-14V7Z"/><path d="m11 16 3 3 7-7"/>
    </svg></div>
    <div><span>Membership review</span>
      <h2 id="review-title">${member?'Confirm update':'Create a separate membership?'}</h2>
      <p id="review-description">${member
        ? `Apply ${count} selected ${count===1?'change':'changes'} to <strong>${name}</strong>’s member record?`
        : `Contact details match an existing member. Confirm that <strong>${name}</strong> is a different person before creating a new active membership.`}</p>
      <div class="review-actions"><button type="button" autofocus>Cancel</button>
        <button type="button" class="button">${member?'Apply changes':'Create membership'}</button></div>
    </div>`;
  document.body.append(dialog);
  const [cancel,approve]=dialog.querySelectorAll('button');
  cancel.onclick=()=>dialog.close('cancel');
  approve.onclick=()=>dialog.close('approve');
  const closed=new Promise(resolve=>dialog.onclose=resolve);
  dialog.showModal();
  await closed;
  dialog.remove();
  return dialog.returnValue==='approve';
}
async function confirmLocalPassword() {
  const dialog=document.createElement('dialog');
  dialog.className='delete-confirmation';
  dialog.innerHTML=`<form method="dialog"><h2>Confirm deletion</h2>
    <label>Your administrator password<input type="password" autocomplete="current-password" required autofocus></label>
    <div><button type="button">Cancel</button><button class="button" value="confirm">Confirm deletion</button></div></form>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  document.body.append(dialog);
  dialog.showModal();
  await new Promise(resolve=>dialog.onclose=resolve);
  const password=dialog.querySelector('input').value;
  dialog.remove();
  return dialog.returnValue==='confirm'?password:null;
}
async function confirmMemberDeletion(row) {
  const dialog=document.createElement('dialog');
  dialog.className='delete-confirmation';
  dialog.setAttribute('aria-labelledby','delete-title');
  dialog.setAttribute('aria-describedby','delete-details');
  dialog.innerHTML=`<h2 id="delete-title">Delete member?</h2>
    <p id="delete-details">This will permanently delete <strong>${applicant(row)}</strong> from the member directory. This cannot be undone.</p>
    <div><button type="button" autofocus>Cancel</button>
    <button type="button" class="button">Yes, delete member</button></div>`;
  document.body.append(dialog);
  const [cancel,remove]=dialog.querySelectorAll('button');
  cancel.onclick=()=>dialog.close('cancel');
  remove.onclick=()=>dialog.close('delete');
  const closed=new Promise(resolve=>dialog.onclose=resolve);
  dialog.showModal();
  await closed;
  dialog.remove();
  return dialog.returnValue==='delete';
}
const communityGmail='tigraycommunityhouston@gmail.com';
function messageDetail(row) {
  const initials=row.name.trim().split(/\s+/u).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
  const received=new Date(row.created_at).toLocaleString('en-US',{
    timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',
    hour:'numeric',minute:'2-digit',timeZoneName:'short'
  });
  const gmail=new URL('https://mail.google.com/mail/');
  gmail.search=new URLSearchParams({authuser:communityGmail,view:'cm',fs:'1',to:row.email,su:'Re: '+row.topic});
  const reply=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(row.email);
  return `<div class="message-heading">
    <div><span>${navigationIcon('messages')} Contact message</span>
      <h2 id="submission-title">${esc(row.topic)}</h2></div>
    <button id="close-application" aria-label="Close" title="Close">&times;</button>
  </div>
  <div class="message-content">
    <div class="message-sender">
      <span aria-hidden="true">${esc(initials)}</span>
      <div><strong>${esc(row.name)}</strong><small>${esc(row.email)}</small></div>
      <time datetime="${esc(row.created_at)}">${esc(received)}</time>
    </div>
    <p>${esc(row.message)}</p>
  </div>
  <div class="message-actions">
    ${reply?`<label class="reply-account">Reply from<input type="email" required autocomplete="off" spellcheck="false" maxlength="254" value="${communityGmail}"></label>
    <a class="button" href="${esc(gmail.href)}" target="_blank" rel="noopener noreferrer">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5 3 12l7 7v-5c5 0 8 1 11 5-1-8-5-10-11-10Z"/></svg>
      Reply in Gmail</a>`:'<small>A valid sender email is required to reply.</small>'}
  </div>`;
}
function fields(row) {
  return `<dl>${Object.entries(row).filter(([key,v])=>key!=='id' && v).map(([key,v])=>
    `<dt>${esc(key.replaceAll('_',' '))}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}
const statuses=()=>section==='members'?['Active','Inactive']:['Pending New','Pending Update','Duplicate','Conflict','Declined'];
const memberOptions={"gender":["Male","Female","Nonbinary","Other","Prefer not to say"],"marital_status":["Single","Married","Separated","Divorced","Widowed","Prefer not to say"]};
function memberInput(key,value) {
  if (Object.hasOwn(memberOptions,key)) {
    const choices=[...memberOptions[key]];
    if (value && !choices.includes(value)) choices.unshift(value);
    return `<select name="${key}"><option value="">Select an option</option>${choices.map(choice=>
      `<option ${choice===value?'selected':''}>${esc(choice)}</option>`).join('')}</select>`;
  }
  return `<input name="${key}" value="${esc(value)}" type="${key.endsWith('email')?'email':'text'}"
    ${['first_name','last_name','city','state','zip','cell'].includes(key)?'required':''}>`;
}
function currentDuesYear() {
  return new Date().toLocaleDateString('en-US',{year:'numeric',timeZone:'America/Chicago'});
}
function bindMemberDues(form,row) {
  const fields=form.elements;
  const dues=fields.dues_override;
  let automatic=row.dues_override==null;
  function refreshDefault() {
    if (!automatic) return;
    const eligible=fields.status.value==='Active' && fields.member_since.value.slice(0,4)<=fields.dues_year.value;
    const status=fields.marital_status.value.toLowerCase();
    const rate=status==='married'?180:120;
    dues.value=eligible && rate?rate.toFixed(2):'';
  }
  for (const field of [fields.status,fields.member_since,fields.marital_status]) {
    field.addEventListener('change',refreshDefault);
  }
  dues.addEventListener('input',()=>{automatic=dues.value==='' && !dues.validity.badInput;});
  dues.addEventListener('blur',refreshDefault);
  // Saving unrelated edits must not turn an automatic rate into a staff override.
  form.addEventListener('formdata',event=>{
    if (automatic) event.formData.set('dues_override','');
  });
}
function memberEditor(row) {
  const keys='first_name middle_name last_name gender marital_status street_address city state zip cell home_phone email spouse_first_name spouse_middle_name spouse_last_name spouse_cell spouse_email'.split(' ');
  if (section==='applications' && row.kind!=='Pending New') return matchingReview(row,keys);
  return `<form data-action="members/${row.id}">
    <input type="hidden" name="version" value="${esc(row.version)}">
    ${section==='members'?`<div class="member-grid"><label>Status<select name="status">${statuses().map(value=>`<option ${value===row.status?'selected':''}>${value}</option>`).join('')}</select></label>
    <label>Member since<input type="date" name="member_since" value="${esc(row.joined)}"></label></div>
    <input type="hidden" name="dues_year" value="${row.dues_year ?? currentDuesYear()}">
    <label>Current-year dues (USD)
      <input type="number" name="dues_override" min="0" max="9999999.99" step="0.01" value="${row.id==='new'?'120.00':row.balance==null?'':row.balance.toFixed(2)}" placeholder="No dues set">
      <small>Clear to restore the annual default ($180 married, $120 otherwise). Enter 0 for no dues.</small>
    </label>
    <label>Note<textarea name="note" maxlength="1000" rows="2">${esc(row.note)}</textarea></label>`:`<p>Application status &middot; ${esc(row.status)}</p>`}
    <div class="member-grid">${keys.map(key=>`<label>${key==='zip'?'ZIP code':key.replaceAll('_',' ')}
      ${memberInput(key,row[key])}</label>`).join('')}</div>
    <p role="alert"></p><div class="${section==='members' && row.id!=='new'?'member-actions':'bar'}"><button type="submit" class="button">${row.id==='new'?'Add member':'Save changes'}</button>
    ${section==='members' && can('members.delete') && row.id!=='new'?`<details><summary>More actions</summary><button type="button" class="danger" data-remove-member="${row.id}">Delete member</button></details>`:''}
    ${section==='applications'?`<button name="status" value="Active" class="button">Approve</button>
    <button name="status" value="Declined">Decline</button><input type="hidden" name="status" value="${row.status}">`:''}</div></form>`;
}
function addressToggle(row,visible=false) {
  const label=(visible?'Hide':'Show')+' address for '+applicant(row);
  return `<button type="button" data-address="${row.id}" title="${label}" aria-label="${label}">
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
      <path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>
      ${visible?'<path d="M3 3L21 21"/>':''}
    </svg></button>${visible?esc([row.street_address,row.city,row.state,row.zip].filter(Boolean).join(', ')):''}`;
}
function submissionTable() {
  const messages = section==='messages';
  const labels = messages ? ['Sender','Received','Topic','Email','Message preview','Action']
    : section==='members'?['Name','Phone','Email','Address','Member since','Marital status','Status','Current-year dues','Note']
    : ['Applicant','Submitted','Cell phone','Email','City','Status','Action'];
  const action = messages ? 'Read message' : can('applications.edit')?'Review & edit':'View';
  return (messages?'':`<div class="member-grid"><label>Search<input id="member-search" type="search" placeholder="Name, phone or email"></label>
    <label>Status<select id="member-status"><option value="">All statuses</option>${statuses().map(v=>'<option>'+v+'</option>').join('')}</select></label>
    ${section==='members'?`<label>Marital status<select id="member-marital-status">
      <option value="">All marital statuses</option>
      ${memberOptions.marital_status.map(value=>`<option>${value}</option>`).join('')}
      <option value="missing">Not provided</option>
    </select></label>
    <label>Sort by<select id="member-sort">
      <option value="az">Name A–Z</option><option value="za">Name Z–A</option>
      <option value="newest">Newest members first</option><option value="oldest">Oldest members first</option>
    </select></label>`:''}</div>
    ${section==='members'?`<small>Annual dues for ${rows[0]?.dues_year ?? currentDuesYear()} are $180 for married members and $120 for everyone else, including members with no marital status on file. A dash means no dues are set.</small>`:''}
    <div class="member-summary">
      <small id="member-count" role="status"></small>
      ${section==='members' ? `<div class="member-pages" role="group" aria-label="Member pages" hidden>
        <button type="button" id="previous-members">Previous</button>
        <span id="member-page"></span>
        <button type="button" id="next-members">Next</button>
      </div>
      ${user.system_admin || can('members.edit')?`<details class="directory-actions">
        <summary>More actions</summary>
        <div>
          ${user.system_admin?'<button type="button" id="export-members">Export to Excel</button>':''}
          ${can('members.edit')?'<button type="button" id="import-members">Import from Excel</button>':''}
        </div>
      </details>`:''}` : ''}
    </div>`)+`<div class="application-table" tabindex="0" role="region" aria-label="${sections[section]}">
    <table aria-label="${sections[section]}">
      <thead><tr>${labels
        .map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row=>{
        const name = messages ? esc(row.name) : applicant(row);
        const cells = messages ? [submitted(row),row.topic,row.email,row.message.length>100 ? row.message.slice(0,100)+'…' : row.message]
           : section==='members' ? [row.cell,row.email?.toLowerCase(),null,row.joined,row.marital_status,row.status,row.balance==null?null:'$'+row.balance.toFixed(2),row.note]
          : [submitted(row),row.cell,row.email,row.city,row.status==='Declined'?row.status:row.kind];
        const directory=section==='members';
        return `<tr ${directory?'class="member-row"':''}><th scope="row">${directory
          ? `<button data-view="${row.id}" aria-haspopup="dialog">${name}</button>` : name}</th>
          ${cells.map((value,i)=>`<td>${section==='applications' && i===4?`<span class="review-status" data-kind="${esc(value)}">${esc(value)}</span>`:directory && i===2?addressToggle(row):esc(value || '—')}</td>`).join('')}
          ${directory?'':`<td><button data-view="${row.id}" aria-label="${action} for ${name}">${action}</button></td>`}</tr>`;
      }).join('') || `<tr><td colspan="${labels.length}">No ${section} yet.</td></tr>`}</tbody>
    </table></div><dialog class="${section}-dialog" aria-labelledby="submission-title"></dialog>`;
}
let directoryStatus='Active';
let directoryMaritalStatus='';
let directorySort='az';
function compareMembers(a,b) {
  if (directorySort==='newest' || directorySort==='oldest') {
    if (!a.joined !== !b.joined) return a.joined ? -1 : 1;
    if (a.joined && a.joined!==b.joined)
      return (a.joined<b.joined ? -1 : 1)*(directorySort==='newest' ? -1 : 1);
  }
  return nameOrder.compare(fullName(a),fullName(b))*(directorySort==='za' ? -1 : 1);
}
const membersPerPage=20;
function filterMembers(page=1) {
  const term=document.querySelector('#member-search').value.trim().toLowerCase();
  const status=document.querySelector('#member-status').value;
  if (section==='members') directoryStatus=status;
  let count=0;
  screenArea.querySelectorAll('tbody tr').forEach((tr,i)=>{
    const row=rows[i];
    if (!row) return;
    const match=[row.first_name,row.middle_name,row.last_name,row.email,row.cell,row.home_phone].filter(Boolean).join(' ').toLowerCase().includes(term);
    const maritalMatch=section!=='members' || !directoryMaritalStatus ||
      directoryMaritalStatus===(row.marital_status?.trim() || 'missing');
    const included=match && maritalMatch && (!status || status===(section==='applications' && row.status!=='Declined'?row.kind:row.status));
    tr.toggleAttribute('data-matched',included);
    tr.hidden=!included || (section==='members' && Math.floor(count/membersPerPage)!==page-1);
    if (included) count++;
  });
  const pager=screenArea.querySelector('.member-pages');
  const summary=screenArea.querySelector('#member-count');
  summary.textContent=count+' found';
  if (!pager) return;
  const pages=Math.ceil(count/membersPerPage);
  pager.hidden=pages<=1;
  if (pager.hidden) return;
  summary.textContent=`${(page-1)*membersPerPage+1}–${Math.min(page*membersPerPage,count)} of ${count} members`;
  pager.querySelector('#member-page').textContent=`Page ${page} of ${pages}`;
  const previous=pager.querySelector('#previous-members');
  const next=pager.querySelector('#next-members');
  previous.disabled=page===1;
  next.disabled=page===pages;
  previous.onclick=()=>filterMembers(page-1);
  next.onclick=()=>filterMembers(page+1);
}
function dashboardPath() {
  const path=location.pathname.toLowerCase().replace(/\/$/,'');
  // Security views share a table and handle their own history changes.
  return path.startsWith('/admin/security/')?'/admin/security':path;
}
let pending, activePath=dashboardPath();
function switchTab() {
  activePath=dashboardPath();
  window.scrollTo(0,0);
  render().catch(error);
}
async function confirmLeavingEditor() {
  if (!pageChanged) return true;
  if (document.querySelector('.leave-editor[open]')) return false;
  const dialog=document.createElement('dialog');
  dialog.className='leave-editor';
  dialog.setAttribute('aria-labelledby','leave-title');
  dialog.setAttribute('aria-describedby','leave-description');
  dialog.innerHTML=`<div class="leave-copy">
    <span class="leave-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M17 3a2.8 2.8 0 0 1 4 4L11 17l-5 1 1-5Z"/></svg></span>
    <div><h2 id="leave-title">Unsaved changes</h2>
    <p id="leave-description">Leaving now will discard your edits to <strong></strong>.</p></div>
  </div>
  <div class="leave-actions">
    <button type="button" class="leave-discard">Discard changes</button>
    <button type="button" class="button" autofocus>Keep editing</button>
  </div>`;
  dialog.querySelector('strong').textContent=document.querySelector('[data-content-menu] [aria-current]')?.textContent.trim() || 'this page';
  dialog.querySelector('.leave-discard').onclick=()=>dialog.close('discard');
  dialog.querySelector('.button').onclick=()=>dialog.close();
  document.body.append(dialog);
  dialog.showModal();
  await new Promise(resolve=>dialog.onclose=resolve);
  dialog.remove();
  return dialog.returnValue==='discard';
}
document.addEventListener('click',async event=>{
  const link=event.target.closest('nav a');
  if (!link || event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.altKey) return;
  if (!pageChanged && screenArea.querySelector('form :disabled')) return;
  event.preventDefault();
  if (pageChanged && (link.matches('[data-content-menu] [aria-current]') || link.pathname===location.pathname ||
      screenArea.querySelector('.publish button:disabled') || !await confirmLeavingEditor())) return;
  if (link.href!==location.href) history.pushState(null,'',link.href);
  switchTab();
});
window.addEventListener('popstate',async()=>{
  if (!user || dashboardPath()===activePath) return;
  if (pageChanged && !await confirmLeavingEditor()) {
    history.pushState(null,'',activePath);
    return;
  }
  switchTab();
});
async function render() {
  pending?.abort();
  pending=new AbortController();
  const {signal}=pending;
  disposePage();
  disposePage=()=>{};
  pageChanged=false;
  screenArea.setAttribute('aria-busy','true');
  try {
    await loadSection(signal);
  } catch (err) {
    if (!signal.aborted) {
      screenArea.replaceChildren();
      throw err;
    }
  } finally {
    if (!signal.aborted) screenArea.removeAttribute('aria-busy');
  }
}
function navigationIcon(key) {
  const paths={
    defter:'M14 3h7v7M21 3 10 14M10 5H4v15h15v-6',
    security:'M12 3 3 6v6q0 6 9 10 9-4 9-10V6ZM8 12l3 3 5-6',
    applications:'M9 5H5v16h14V5h-4M9 3h6v4H9ZM8 14l3 3 5-6',
    members:'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20v-1a6 5 0 0 1 12 0v1M16 5a3.5 3.5 0 0 1 0 7m1 3q5 0 5 5',
    messages:'M3 5h18v14H3ZM3 6l9 7 9-7',
    accounts:'M12 3 3 6v6q0 6 9 10 9-4 9-10V6ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM8 17q4-6 8 0',
    content:'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
    events:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 15h2m4 0h2',
    news:'M4 4h13v15a2 2 0 0 0 2 2H5a2 2 0 0 1-2-2V4h1Zm13 5h4v10a2 2 0 0 1-2 2M7 9h6m-6 4h6m-6 4h3',
    pages:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h4'
  };
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[key]}"/></svg>`;
}
let recentAlerts=0;
const contentSections=['pages','events','news'];
const pageLabels={home:'Home',about:'About',celebrations:'Annual Celebrations',resources:'Resources'};
const securityViews={all:'All activity',changes:'Member changes',staff:'Staff changes',sessions:'Sign-ins',alerts:'Unauthorized access'};
const securityPaths={all:'security',changes:'security/member-changes',staff:'security/staff-changes',
  sessions:'security/sign-ins',alerts:'security/unauthorized-access'};
const sectionPaths={defter:'defter',events:'content/events',news:'content/news',pages:'content/home',
  accounts:'staff-accounts',applications:'membership-applications',members:'members',messages:'messages',security:'security'};
function currentPath() {
  return location.pathname.toLowerCase().replace(/^\/admin\/?/,'').replace(/\/$/,'');
}
function pageName() {
  const slug=currentPath().split('/')[1];
  return slug==='annual-celebrations'?'celebrations':Object.hasOwn(pageLabels,slug)?slug:'home';
}
function securityView() {
  return Object.keys(securityPaths).find(key=>securityPaths[key]===currentPath()) || 'all';
}
function addingStaff() {
  return currentPath()==='staff-accounts/new';
}
function sectionMenu(icon,label,active,items,attribute) {
  return `<details name="admin-navigation" class="section-menu" ${attribute}>
    <summary class="${active?'active':''}">${navigationIcon(icon)}${label}</summary>
    <div>${items}</div>
  </details>`;
}
document.addEventListener('click',event=>{
  const menu=document.querySelector('.section-menu[open]');
  if (menu && (!menu.contains(event.target) || event.target.closest('a'))) {
    menu.open=false;
    if (menu.contains(event.target)) menu.querySelector('summary').focus();
  }
});
document.addEventListener('keydown',event=>{
  const menu=document.querySelector('.section-menu[open]');
  if (menu && event.key==='Escape') {
    menu.open=false;
    menu.querySelector('summary').focus();
  }
});
function enableMenuHover(menu) {
  let openedByHover=false;
  menu.addEventListener('pointerenter',event=>{
    if (event.pointerType!=='mouse' || menu.open) return;
    menu.open=true;
    openedByHover=true;
  });
  menu.querySelector('summary').addEventListener('click',event=>{
    // Keep the first mouse click from immediately closing a hover-opened menu.
    if (event.detail && openedByHover && menu.open) event.preventDefault();
    openedByHover=false;
  });
  menu.addEventListener('pointerleave',event=>{
    if (event.pointerType!=='mouse' || menu.querySelector('a:focus-visible')) return;
    menu.open=false;
    openedByHover=false;
  });
}
function contentTabs(current) {
  const tabs=['home','about','celebrations','events','news','resources'].map(key=>{
    const page=Object.hasOwn(pageLabels,key);
    if (!Object.hasOwn(sections,page?'pages':key)) return '';
    return `<a href="/admin/content/${key==='celebrations'?'annual-celebrations':key}" ${current===key?'aria-current="page"':''}>${page?pageLabels[key]:sections[key]}</a>`;
  });
  return tabs.join('');
}
function renderNavigation() {
  const first=contentSections.find(key=>Object.hasOwn(sections,key));
  const link=(key,label,icon,active)=>`<a href="/admin/${sectionPaths[key]}" ${active?'class="active" aria-current="page"':''}>${navigationIcon(icon)}${label}</a>`;
  const current=section==='pages'?pageName():section;
  const content=first?sectionMenu('content','Content Editor',contentSections.includes(section),contentTabs(current),'data-content-menu'):'';
  const item=(url,title,selected)=>`<a href="/admin/${url}" ${selected?'aria-current="page"':''}>${title}</a>`;
  const tabs=Object.keys(sections).filter(key=>!contentSections.includes(key)).map(key=>{
    const active=key===section;
    if (key==='accounts') return sectionMenu(key,sections[key],active,
      item(sectionPaths.accounts,'Existing accounts',active && !addingStaff())+
      item('staff-accounts/new','Add a team member',active && addingStaff()),'data-staff-menu');
    if (key==='security') return sectionMenu(key,sections[key],active,
      Object.entries(securityViews).map(([view,title])=>item(securityPaths[view],title,active && view===securityView())).join(''),'data-activity-tabs');
    return link(key,sections[key],key,active);
  }).join('');
  nav.innerHTML=`<div class="admin-tabs">${content}${tabs}</div>`;
  nav.querySelectorAll('.section-menu').forEach(enableMenuHover);
  nav.querySelector('[data-activity-tabs] summary')?.insertAdjacentHTML('beforeend',
    '<span data-security-alerts title="Alerts in the last 15 minutes" aria-hidden="true">'+(recentAlerts?' ('+recentAlerts+')':'')+'</span>');
}
function showSync(panel,state,signal){
  const format=date=>new Date(date).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'medium',timeZone:'America/Chicago'});
  const history=rows=>rows.length?`<div class="sync-scroll"><table aria-label="Recent sync history">
    <thead><tr><th>Date &amp; time (Chicago)</th><th>Trigger</th><th>Sent</th><th>Failed</th><th>Status</th></tr></thead>
    <tbody>${rows.map(run=>{
      const status=run.failed?(run.sent?'Partial':'Failed'):run.sent?'Success':'Up to date';
      return `<tr><td>${format(run.finished)}</td><td>${run.kind==='manual'?'Manual':'Automatic'}</td>
        <td>${run.sent}</td><td>${run.failed}</td><td><span data-status="${status}">${status}</span></td></tr>`;
    }).join('')}</tbody></table></div>`:'<p>No activity yet.</p>';
  const reasons={duplicate:'Possible duplicate. Check the Defter directory.',invalid:'Check member details.',unavailable:'Delivery failed. Will retry.'};
  panel.innerHTML=`<div class="bar"><h2>Member sync</h2>
    <button class="button" type="button">Sync Now</button></div>
    <dl>${['synced','pending','failed'].map(key=>`<div><dt>${key}</dt><dd>${state[key]}</dd></div>`).join('')}</dl>
    <p role="status"></p>
    <section class="sync-issues" aria-labelledby="review-title" hidden>
      <h2 id="review-title">Members needing review</h2>
      <div></div>
    </section>
    <details><summary>Recent sync history</summary><div class="sync-history"></div></details>`;
  const button=panel.querySelector('button');
  const details=panel.querySelector('details');
  const message=panel.querySelector('[role=status]');
  function update(next){
    const latest=next.history[0];
    message.textContent=latest?'Last run: '+format(latest.finished)+' Chicago time'+
      (latest.sent+latest.failed===0?' · No pending changes.':` · ${latest.sent} sent, ${latest.failed} failed.`):'No runs recorded yet.';
    panel.querySelectorAll('dd').forEach((el,i)=>el.textContent=next[['synced','pending','failed'][i]]);
    const card=panel.querySelector('.sync-issues');
    const reviews=new Map();
    function flag(item,reason){
      const key=String(item.source_id??item.id);
      if(!reviews.has(key))reviews.set(key,{item,messages:[]});
      reviews.get(key).messages.push(reason);
    }
    for(const item of next.issues)flag(item,reasons[item.problem]||'Check member details.');
    for(const item of next.shortPhones||[])flag(item,'Phone number too short to sync. Correct it in the community directory.');
    card.querySelector('div').innerHTML=Array.from(reviews.values(),({item,messages})=>{
      const contact=[item.phone,item.email].filter(Boolean).join(' · ');
      return `<p><strong>${esc(item.full_name||'Directory record unavailable')}</strong>
        ${contact?`<span>${esc(contact)}</span>`:''}<br>${esc(messages.join(' '))}</p>`;
    }).join('');
    card.hidden=reviews.size===0;
    panel.querySelector('.sync-history').innerHTML=history(next.history);
  }
  update(state);
  let version=0;
  async function refresh(){
    if(button.disabled||signal.aborted)return;
    const request=++version;
    try{
      const next=await api('defter-sync',null,signal);
      if(request===version&&next?.enabled)update(next);
    }catch(e){if(!signal.aborted&&request===version)message.textContent='Could not refresh history. '+e.message;}
  }
  details.ontoggle=()=>{if(details.open)refresh();};
  window.addEventListener('focus',refresh,{signal});
  button.onclick=async()=>{
    version++;
    button.disabled=true;
    button.textContent='Syncing…';
    try{
      const next=await api('defter-sync',new URLSearchParams());
      if(!next.enabled)throw Error('Sync is disabled.');
      update(next);
      details.open=true;
    }catch(e){
      message.textContent=e.message;
    }finally{
      button.disabled=false;
      button.textContent='Sync Now';
    }
  };
}

async function loadSection(signal) {
  const path=currentPath();
  const key=Object.keys(sectionPaths).find(key=>sectionPaths[key]===path)
    || (path.startsWith('content/')?'pages':addingStaff()?'accounts':path.startsWith('security/')?'security':'');
  const current = Object.hasOwn(sections,key) ? key : Object.keys(sections)[0];
  section = current;
  alertBox.textContent = '';
  renderNavigation();
  screenArea.innerHTML='';
  if (section==='security') screenArea.innerHTML='<div class="bar"><h1>'+securityViews[securityView()]+'</h1></div>';
  if (section==='security') return securityTable(signal);
  if (section==='pages') return pageEditor('',signal);
  if (section==='defter') {
    const sync=user.system_admin&&user.role==='owner'?await api('defter-sync',null,signal):null;
    if(signal.aborted)return;
    screenArea.innerHTML=`<section class="defter-guide">
      <div class="defter-intro">
        <img src="/defterna-mark-teal-gold.png" width="76" height="76" alt="">
        <h1>What is Defter?</h1>
        <p>Defter helps our community manage member records, track pledges and membership fees, record payments, and send reminders.</p>
      </div>
      ${hosted && !(sync?.enabled??user.syncEnabled) ? `
      <h2>How to transfer members to Defter using Excel</h2>
      <ol>
        <li><h3>Export the directory</h3>
          <p>In the member directory, a system administrator can open <strong>More actions</strong> and choose <strong>Export to Excel</strong>. Select all members or only the filtered results.</p>
          <a class="button" href="/admin/members">Open member directory</a></li>
        <li><h3>Review the Excel file</h3>
          <p>Open the file in Downloads. Check contact details, membership dates, statuses, and current-year dues. Keep the column headings unchanged.</p>
          <span class="defter-file"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 2h9l5 5v15H5zM14 2v6h5M8 12h8v6H8zM12 12v6M8 15h8"/></svg>TigrayCommunityMembers-${new Date().toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})}.xlsx</span></li>
        <li><h3>Import into Defter</h3>
          <p>Sign in and open <strong>Member Directory</strong>. Select <strong>Import from Excel</strong>, choose the file, and review the records before confirming.</p>
          <a class="button" href="https://defterna.com/login" target="_blank" rel="noopener noreferrer">Sign in to Defter ${navigationIcon('defter')}</a></li>
      </ol>` : `
      <h2>How automatic member sync works</h2>
      <ol>
        <li><h3>Update the community directory</h3>
          <p>Add or edit members here. New applications sync only after approval. Changes made in Defter won’t update the community directory.</p>
          <a class="button" href="/admin/members">Open member directory</a></li>
        <li><h3>Let Defter sync</h3>
          <p>The sync service checks ${hosted?'every five minutes':'every 15 seconds while running'} for changes to contact details, membership status and annual dues. System administrators can use Sync Now to send pending changes immediately.</p></li>
        <li><h3>Check the member in Defter</h3>
          <p>Open the Houston Tigray Community workspace and refresh Member Directory. Members removed here become inactive in Defter, keeping their payment history intact.</p>
          <a class="button" href="${hosted?'https://defterna.com/login':'http://127.0.0.1:3003/'}" target="_blank" rel="noopener noreferrer">Open Defter ${navigationIcon('defter')}</a></li>
      </ol>`}
      <div class="sync-panel" hidden></div>
    </section>`;
    if(sync?.enabled){
      const panel=screenArea.querySelector('.sync-panel');
      panel.hidden=false;
      showSync(panel,sync,signal);
    }
    return;
  }
  const result=await api('list/'+current,undefined,signal);
  if (signal.aborted) return;
  rows=result;
  if (section==='members') rows.sort(compareMembers);
  const posts = ['events','news'].includes(section);
  if (section==='accounts') {
    screenArea.insertAdjacentHTML('beforeend', `<div class="accounts-layout">
      <section class="account-list" ${addingStaff()?"hidden":""}>
        <div class="staff-heading"><span class="staff-icon">${navigationIcon('accounts')}</span>
          <h1>Existing accounts <span>(${rows.length})</span></h1>
        </div>
        ${rows.map(row=>`<div class="bar account-row">
          <div><strong>${esc(row.email)}</strong>
            <div class="account-badges"><span class="account-role">${row.system_admin?'System administrator':esc(accountRoles[row.role][0])}</span>
            ${row.permissions?'<small>Custom access</small>':''}
            <span class="account-status ${row.active?'':'inactive'}">${row.active?'Active':'Inactive'}</span></div></div>
          ${row.id===user.id || row.system_admin?`<small>${row.id===user.id?'Your account':'Protected'}</small>${permissionPanel('owner')}`:`
          <div class="account-actions" role="group" aria-label="Manage ${esc(row.email)}">
            <select aria-label="Edit role for ${esc(row.email)}">${Object.entries(accountRoles).map(([key,[label]])=>
              `<option value="${key}" ${row.role===key?'selected':''}>${label}</option>`).join('')}</select>
            <button data-account="${row.id}" data-change="role" disabled>Save access</button>
            <button data-account="${row.id}" data-change="status">${row.active?'Deactivate':'Reactivate'}</button>
            <button class="danger" data-delete="${row.id}">Delete</button>
            ${permissionPanel(row.role,row.permissions)}
          </div>`}
        </div>`).join('')}
      </section>
      <section class="staff-create" ${addingStaff()?"":"hidden"}>
        <div class="staff-heading">
          <span class="staff-icon"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
            <circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 6 0 0 1 14 0v2M19 8v6m-3-3h6"/>
          </svg></span>
          <h1>Add a team member</h1>
        </div>
        <p>Choose a role and set which parts of the dashboard this person can view or manage.</p>
        <button class="button" id="create-staff" aria-haspopup="dialog">+ Create a staff account</button>
      </section>
      <dialog class="staff-dialog" aria-labelledby="staff-title"></dialog>
    </div>`);
    const dialog=screenArea.querySelector('.staff-dialog');
    screenArea.querySelector('#create-staff').onclick=()=>{
      dialog.innerHTML=credentials('accounts','Create account');
      dialog.querySelector('#cancel-staff').onclick=()=>dialog.close();
      dialog.showModal();
    };
    dialog.onclose=()=>dialog.replaceChildren();
    return;
  }
  const add = !can(section+'.edit')?'':section==='members'?'<button class="button" id="add-member">Add member</button>':posts ? `<button class="button" id="new">+ New ${section==='events'?'event':'article'}</button>` : '';
  screenArea.innerHTML = `<div class="bar"><h1>${sections[section]}</h1>${add}</div>` +
    (!posts ? submissionTable() : rows.length ? rows.map(row=>{
      const time = (row.starts_at || row.published_at || '').replace('T',' ');
      return `<article class="bar"><div><strong>${esc(row.title)}</strong>
        <br>${row.status} ${time?' · '+time+' CT':''}</div>
        <div>${can(section+'.edit')?`<button data-edit="${row.id}">Edit</button>`:`<p>${esc(row.summary)}</p><p>${esc(row.body)}</p>`}
        ${can(section+'.delete')?`<button class="danger" data-delete="${row.id}">Delete</button>`:''}</div></article>`;
    }).join('') : '<p>No entries yet.</p>');
  if (section==='members' || section==='applications') {
    const select=document.querySelector('#member-status');
    if (section==='members') {
      select.value=directoryStatus;
      const marital=document.querySelector('#member-marital-status');
      marital.value=directoryMaritalStatus;
      marital.addEventListener('change',()=>{
        directoryMaritalStatus=marital.value;
        filterMembers();
      });
      const sort=document.querySelector('#member-sort');
      sort.value=directorySort;
      sort.addEventListener('change',()=>{
        directorySort=sort.value;
        const body=screenArea.querySelector('tbody');
        const elements=new Map(rows.map((row,i)=>[row,body.rows[i]]));
        rows.sort(compareMembers);
        if (rows.length) body.replaceChildren(...rows.map(row=>elements.get(row)));
        filterMembers();
      });
    }
    select.addEventListener('change',()=>filterMembers());
    document.querySelector('#member-search').addEventListener('input',()=>filterMembers());
    filterMembers();
  }
}
function publicationPanel({page=false, annual=false, scheduled=false, draft=false, post={}}={}) {
  const status=page ? (scheduled?'Scheduled':draft?'Draft':'Published') : post.status || 'New';
  return `<section class="publish" aria-labelledby="publication-title">
    <div class="publication-heading">
      <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
        <path d="M21 3 3 10l7 4 4 7 7-18ZM10 14 21 3"/>
      </svg>
      <h2 id="publication-title">Publication</h2>
      <span class="publication-status" data-status="${esc(status)}">${esc(status)}</span>
    </div>
    ${annual?'<small>Publishing updates the homepage and Events together.</small>':''}
    <div class="publication-fields">
      <label>When you save
        <select name="mode" aria-describedby="publication-help">
          ${post.published_at?'<option value="keep">Keep publication time</option>':''}
          <option value="draft">${page?'Save draft':'Save as draft'}</option>
          <option value="${page?'publish':'now'}">Publish now</option>
          ${!page && section==='news'?'<option value="custom">Set publication date</option>':''}
          <option value="schedule">Schedule</option>
        </select>
      </label>
      <div hidden id="schedule"><label>Houston time<input type="datetime-local" name="${page?'date':'published_at'}" value="${esc(post.published_at)}"></label></div>
    </div>
    <small id="publication-help" aria-live="polite"></small>
    <div class="publication-actions">
      <button class="button" type="submit">${page?'Save page':'Save'}</button>
      ${!page?'<button type="button" id="cancel">Cancel</button>':draft?'<button type="button" class="danger" id="discard-page">Discard draft</button>':''}
    </div>
  </section>`;
}
function setupPublication({page=false, scheduled=false, published=false}={}) {
  const panel=screenArea.querySelector('.publish');
  const mode=panel.querySelector('select');
  const date=panel.querySelector('input');
  const help={
    keep:`Publication time stays at ${date.value.replace('T',' ')} CT.`,
    draft:page ? 'The live page stays unchanged.'+(scheduled?' Saving a draft cancels the current schedule.':'')
      : published?'Saving as a draft removes this item from public view and clears its publication time.':'Only administrators can see this draft.',
    now:'This item will go live as soon as you save.',
    publish:'Saving publishes all changes to the page immediately.',
    schedule:!page && published?'This item stays hidden until the new publication time. Choose a future time.':'Choose a future date and time for automatic publication.',
    custom:'Past dates publish immediately with the selected date. Future dates hide the story until publication.'
  };
  function update() {
    date.required=['custom','schedule'].includes(mode.value);
    panel.querySelector('#schedule').hidden=!date.required;
    panel.querySelector('#publication-help').textContent=help[mode.value];
  }
  mode.addEventListener('change',update);
  update();
}
function mediaFields(video='',link='',label='') {
  return `<fieldset class="media-fields"><legend>Video and link (optional)</legend>
    <input type="hidden" name="video_id" value="${esc(video)}">
    <label>Upload video<input type="file" accept="video/mp4,video/webm"></label>
    <small>MP4 or WebM, up to 50 MB. Save your changes after uploading.</small>
    <small role="status"></small>
    <div data-player hidden><video controls playsinline preload="metadata" aria-label="Uploaded video"></video>
      <button type="button" data-remove-video>Remove video</button></div>
    <label>External link<input type="url" name="facebook_url" maxlength="2048" placeholder="https://…" value="${esc(link)}"></label>
    <small>Facebook, YouTube, Vimeo or any HTTPS link. Opens in a new tab.</small>
    <label>Button text<input name="facebook_label" maxlength="100" placeholder="Watch video" value="${esc(label)}"></label>
    <button type="button" data-remove-link>Remove link</button>
  </fieldset>`;
}
function bindMedia(root,scope,changed) {
  const box=root.querySelector('.media-fields');
  const file=box.querySelector('[type=file]');
  const player=box.querySelector('[data-player]');
  const video=box.querySelector('video');
  const id=box.querySelector('[name=video_id]');
  const status=box.querySelector('[role=status]');
  const link=box.querySelector('[name=facebook_url]');
  function display(value) {
    id.value=value;
    player.hidden=!value;
    if (value) video.src='/admin/videos/'+scope+'/'+value;
    else video.removeAttribute('src');
  }
  display(id.value);
  box.querySelector('[data-remove-link]').onclick=()=>{
    link.value=box.querySelector('[name=facebook_label]').value='';
    changed();
    link.focus();
  };
  const remove=box.querySelector('[data-remove-video]');
  remove.onclick=()=>{
    display('');
    status.textContent='Video removed. Save to keep this change.';
    changed();
  };
  file.onchange=async()=>{
    const upload=file.files[0];
    if (!upload) return;
    file.value='';
    if (upload.size>50*1024*1024) {status.textContent='Choose a video up to 50 MB.';return;}
    box.dataset.uploading='true';
    file.disabled=remove.disabled=true;
    status.textContent='Uploading video…';
    try {
      const response=await fetch('/admin/videos/'+scope,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:upload});
      const result=await response.json();
      if (!response.ok || !result.id) throw Error(result.message || 'Could not upload video.');
      display(result.id);
      status.textContent='Video uploaded. Save to keep this change.';
      changed();
    } catch(err) {status.textContent=err.message;}
    finally {delete box.dataset.uploading;file.disabled=remove.disabled=false;}
  };
}
function editor(row={}) {
  const event = section==='events';
  const input = (name,label,type='text',required=true)=>`<label>${label}<input name="${name}" type="${type}" value="${esc(row[name])}" ${required?'required':''}></label>`;
  screenArea.innerHTML = `<h1>${row.id?'Edit':'New'} ${event?'event':'article'}</h1>
    <form data-action="save">
    <input type="hidden" name="kind" value="${section}"><input type="hidden" name="id" value="${row.id||''}">
    ${input('title','Title')}
    ${event ? input('location','Location')+input('starts_at','Starts · Houston time','datetime-local')+input('ends_at','Ends (optional) · Houston time','datetime-local',false):''}
    <label>Homepage summary<textarea name="summary" rows="3" required>${esc(row.summary)}</textarea></label>
    <label>${event?'Event details':'Full article'}<textarea name="body" rows="9" required>${esc(row.body)}</textarea>
    <small>Use **bold**, *italic*, [link text](https://example.org) or start a line with - for a list.</small></label>
    ${!hosted?mediaFields(row.video_id,row.facebook_url,row.facebook_label):event?`<fieldset><legend>Facebook button (optional)</legend>
      <label>Facebook link<input type="url" name="facebook_url" maxlength="2048" placeholder="https://www.facebook.com/…" value="${esc(row.facebook_url)}"></label>
      <label>Button text<input name="facebook_label" maxlength="100" placeholder="Watch on Facebook" value="${esc(row.facebook_label)}"></label>
      <small>Shown on the Events page and event details. Clear the link and save to remove the button from both pages.</small>
      <button type="button" data-clear-facebook>Remove Facebook button</button>
    </fieldset>`:''}
    ${row.has_photo?'<label class="check"><input type="checkbox" name="remove"> Remove current image</label>':''}
    <label>${row.has_photo?'Replace image':'Image or flyer'} (optional)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG or WebP up to ${photoLimit/1048576} MB</small></label>
    ${input('photo_alt','Photo description (optional)','text',false)}
    ${publicationPanel({post:row})}
    </form>`;
  const markChanged=()=>{pageChanged=true;};
  const form=screenArea.querySelector('form');
  form.addEventListener('input',markChanged);
  form.addEventListener('change',markChanged);
  if (!hosted) bindMedia(screenArea,section,markChanged);
  else if (event) screenArea.querySelector('[data-clear-facebook]').onclick=({currentTarget})=>{
    const fields=currentTarget.form.elements;
    fields.facebook_url.value=fields.facebook_label.value='';
    markChanged();
    fields.facebook_url.focus();
  };
  setupPublication({published:!!row.published_at});
  window.scrollTo(0,0);
}
document.addEventListener('submit',async e=>{
  if (e.target.method==='dialog') return;
  e.preventDefault();
  if (e.target.id==='page-editor') return;
  const form=e.target, action=form.dataset.action;
  if (form.querySelector('[data-uploading]')) return error(new Error('Wait for the video upload to finish.'));
  const data=new FormData(form);
  if (e.submitter.name==='status') data.set('status',e.submitter.value);
  let payload;
  if (section==='applications' && action.startsWith('members/')) {
    const row=rows.find(r=>'members/'+r.id===action);
    const decision=e.submitter.name==='decision'?e.submitter.value:
      e.submitter.value==='Active'?'approve':e.submitter.value==='Declined'?'decline':'save';
    const target=e.submitter.dataset.target;
    payload={...Object.fromEntries(data),status:row.status,decision,target,signature:row.signature,
      selected:Object.fromEntries([...form.querySelectorAll('[data-member]:checked')].filter(input=>input.dataset.member===target).map(input=>[input.value,true]))};
    if (decision==='update' || decision==='separate') {
      if (!await confirmMembershipChange(row,target,Object.keys(payload.selected).length) || !form.isConnected) return;
    }
  }
  if (action==='save' && data.get('photo')?.size>photoLimit) return error(new Error('Choose an image up to '+photoLimit/1048576+' MB.'));
  e.submitter.disabled=true;
  try {
    if (action==='accounts') data.set('permissions',selectedPermissions(form,data.get('role')));
    const result=await api(action,action.startsWith('members/')?JSON.stringify(payload ?? Object.fromEntries(data)):action==='save'?data:new URLSearchParams(data));
    if (result?.verify) {
      screenArea.innerHTML = '<div class="login"><h1>Verify sign-in</h1><strong>'+authenticatorLabel+'</strong>'+
        (result.key?`<p id="scan-help">In your authenticator app, choose <strong>Scan a QR code</strong> to add this account. Then enter the six-digit code below.</p>
          <canvas id="setup-qr" aria-label="Private QR code for authenticator setup"></canvas>
          <details><summary>Enter a setup key manually</summary>
          <p>Choose a time-based account. Keep this key private.</p><code id="setup-key">${esc(result.key)}</code></details>`:'')+
        '<form data-action="verify"><label>Authenticator code<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required></label><button class="button">Verify</button></form><a href="/admin">Start over</a></div>';
      if (result.key) {
        const canvas=screenArea.querySelector('#setup-qr');
        try { window.drawEnrollmentCode(canvas,data.get('email'),result.key,authenticatorLabel); }
        catch {
          canvas.remove();
          screenArea.querySelector('#scan-help').textContent='QR code unavailable. Add the key below in your authenticator.';
          screenArea.querySelector('details').open=true;
        }
      } else screenArea.querySelector('input').focus();
      return;
    }
    if (['setup','login','verify'].includes(action)) location.reload();
    else if (action==='accounts') {
      history.replaceState(null,'','/admin/staff-accounts');
      switchTab();
    }
    else { await render(); window.scrollTo(0,0); }
  } catch(err) {
    if (form.closest("dialog")) form.querySelector("[role=alert]").textContent=err.message;
    else error(err);
  }
  finally { e.submitter.disabled=false; }
});
function updatePermissions(target) {
  const container=target.closest('.account-actions,form[data-action="accounts"]');
  const panel=container.querySelector('.permissions');
  const role=container.querySelector('select').value;
  if (target.tagName==='SELECT') {
    const open=panel.open;
    panel.outerHTML=permissionPanel(role);
    container.querySelector('.permissions').open=open;
  } else for (const input of panel.querySelectorAll('input')) {
    if (target.type!=='checkbox') input.checked=rolePresets[role]?.includes(input.value) || false;
    else if (target.checked && target.value.startsWith(input.value.replace(/\.view$/,'')+'.')) input.checked=true;
    else if (!target.checked && input.value.startsWith(target.value.replace(/\.view$/,'')+'.')) input.checked=false;
  }
  const save=container.querySelector('[data-change="role"]');
  if (save) save.disabled=false;
}
document.addEventListener('change',e=>{
  if (e.target.matches('.account-actions select, form[data-action="accounts"] select, .permissions input'))
    updatePermissions(e.target);
});
document.addEventListener('click',async e=>{
  const toggle=e.target.closest('button[data-address]');
  if (toggle) {
    const cell=toggle.closest('td');
    const row=rows.find(r=>r.id===toggle.dataset.address);
    cell.innerHTML=addressToggle(row,!cell.hasAttribute('data-visible'));
    cell.toggleAttribute('data-visible');
    cell.querySelector('button').focus({preventScroll:true});
    return;
  }
  const memberRow=e.target.closest('.member-row');
  if (memberRow && !e.target.closest('button')) {
    if (window.getSelection().isCollapsed) memberRow.querySelector('button').click();
    return;
  }
  const {id,dataset}=e.target;
  try {
    if (id==='export-members' && user.system_admin) return openMemberExport();
    if (id==='import-members') return openMemberImport();
    if (dataset.resetAccess!==undefined) return updatePermissions(e.target);
    if (dataset.account && section==='accounts') {
      const row=rows.find(row=>row.id===dataset.account);
      const changingRole=dataset.change==='role';
      const role=changingRole?e.target.parentElement.querySelector('select').value:row.role;
      const active=changingRole?row.active:!row.active;
      const permissions=changingRole?selectedPermissions(e.target.parentElement,role):row.permissions?.join(',') || '';
      const question=changingRole?`Save ${accountRoles[role][0]} access for ${row.email} with ${permissions?'custom permissions':'standard permissions'}?`:
        `${active?'Reactivate':'Deactivate'} ${row.email}?`;
      const action=changingRole?'Save access':active?'Reactivate':'Deactivate';
      if (!await confirmAction(action+'?',question+(row.active?' This will end their current sessions.':''),action,{neutral:true}) || !e.target.isConnected) return;
      await api('accounts/'+row.id,new URLSearchParams({role,active,permissions,version:row.version}));
      return await render();
    }
    if (dataset.removeMember && section==='members') {
      const row=rows.find(r=>r.id===dataset.removeMember);
      if (!await confirmMemberDeletion(row) || !e.target.isConnected) return;
      e.target.disabled=true;
      try {
        const body=new URLSearchParams({version:row.version});
        {
          const confirmation=await confirmLocalPassword();
          if (!confirmation) { e.target.disabled=false; return; }
          body.set('confirmation',confirmation);
        }
        await api('remove/members/'+row.id,body);
      } catch(err) {
        e.target.disabled=false;
        e.target.form.querySelector('[role=alert]').textContent=err.message;
        return;
      }
      e.target.closest('dialog').close();
      await render();
      return;
    }
    if (id==='logout' || id==='logout-all') {
      if (!await confirmLeavingEditor()) return;
      await api(id,new URLSearchParams());
      pageChanged=false;
      location.replace('/admin');
    }
    if (id==='new') editor();
    if (dataset.view || id==='add-member') {
      const row = id==='add-member'?{id:'new',status:'Active'}:rows.find(r=>r.id===dataset.view);
      const dialog = screenArea.querySelector('dialog');
      dialog.innerHTML = section==='messages' ? messageDetail(row) : `<div class="bar"><h2 id="submission-title">${row.id==="new"?"Add member":applicant(row)}</h2>
        <button id="close-application">Close</button></div>${memberEditor(row)}`;
      if (section==='members') bindMemberDues(dialog.querySelector('form'),row);
      if (section!=='messages' && !can(section+'.edit')) {
        dialog.querySelectorAll('input,select').forEach(field=>field.disabled=true);
        dialog.querySelectorAll('form button:not([data-remove-member])').forEach(button=>button.remove());
      }
      const sender=dialog.querySelector('.reply-account input');
      if (sender) {
        const link=dialog.querySelector('.message-actions a');
        const compose=new URL(link.href);
        sender.oninput=()=>{
          if (!sender.validity.valid) return link.removeAttribute('href');
          compose.searchParams.set('authuser',sender.value);
          link.href=compose.href;
        };
        link.onclick=event=>{
          sender.oninput();
          if (!sender.reportValidity()) event.preventDefault();
        };
      }
      dialog.showModal();
    }
    if (id==='close-application' || id==='keep-pending') e.target.closest('dialog').close();
    if (id==='cancel') await render();
    if (dataset.edit) editor(rows.find(r=>r.id===dataset.edit));
    if (dataset.delete && await confirmAction(section==='accounts'?'Delete account?':'Delete entry?',section==='accounts'?
      `Permanently delete ${rows.find(row=>row.id===dataset.delete).email}${hosted?' and their Supabase login':''}? This cannot be undone.`:'This entry will be permanently deleted. This cannot be undone.',section==='accounts'?'Delete account':'Delete entry') && e.target.isConnected) {
      const body=new URLSearchParams();
      if (section==='accounts') {
        const confirmation=await confirmLocalPassword();
        if (!confirmation) return;
        body.set('confirmation',confirmation);
      }
      await api('remove/'+section+'/'+dataset.delete,body);
      await render();
    }
  } catch(err) { error(err); }
});
function cleanAdminUrl() {
  const key = location.hash.slice(1);
  if (Object.hasOwn(sections,key)) location.replace('/admin/'+sectionPaths[key]);
  else if (location.hash) history.replaceState(null,'',location.pathname+location.search);
}
cleanAdminUrl();
window.addEventListener('hashchange',cleanAdminUrl);
start().catch(error);
function matchingReview(row,keys) {
  const editable=can('members.edit') && can('members');
  const duplicate=row.kind==='Duplicate';
  return `<form data-action="members/${row.id}">
    <input type="hidden" name="version" value="${esc(row.version)}">
    ${keys.map(k=>`<input type="hidden" name="${k}" value="${esc(row[k])}">`).join('')}
    <div class="review-intro"><span class="review-status" data-kind="${row.kind}">${row.kind}</span>
    ${!row.matches.length?'<p>Member access is required to compare records.</p>'+fields(Object.fromEntries(keys.map(k=>[k,row[k]]))):
      duplicate?'<p>The submitted details match this member.</p>':
      '<p>Verify identity, then select the changes to approve.</p>'}</div>
    ${row.matches.map(member=>`<section class="match-card">
      <h3>${applicant(member)} &middot; ${member.status}${row.matches.length>1?' &middot; '+esc(member.cell):''}</h3>
      <table class="comparison"><thead><tr><th>Field</th><th>Existing</th><th>Submitted</th></tr></thead>
      <tbody>${keys.filter(k=>row[k] || member[k]).map(k=>{
        const change=!duplicate && row[k] && row[k]!==member[k];
        const label=k==='zip'?'ZIP code':esc(k.replaceAll('_',' '));
        return `<tr class="${change?'changed':''}"><th scope="row">${label}</th><td>${esc(member[k] || '—')}</td>
        <td>${change && editable?`<label><input type="checkbox" data-member="${member.id}" value="${k}" aria-label="Update ${label} for ${applicant(member)} to ${esc(row[k])}">${esc(row[k])}</label>`:esc(row[k] || '—')}</td></tr>`;
      }).join('')}</tbody></table>
      ${editable && !duplicate?`<button class="button" type="submit" name="decision" value="update" data-target="${member.id}" disabled>Approve update${row.matches.length>1?' for '+applicant(member):''}</button>`:''}
    </section>`).join('')}
    <p role="alert"></p><div class="bar">
    ${duplicate?'<button name="decision" value="dismiss">Dismiss duplicate</button>':''}
    <button name="decision" value="decline">Reject update</button>
    ${editable?'<button name="decision" value="separate">Create new member</button>':''}
    ${row.status==='Pending'?'<button type="button" id="keep-pending">Keep pending</button>':''}</div></form>`;
}
document.addEventListener('change',({target})=>{
  if (!target.dataset.member) return;
  const form=target.form;
  for (const input of form.querySelectorAll('[data-member]'))
    if (input.dataset.member!==target.dataset.member) input.checked=false;
  for (const button of form.querySelectorAll('[data-target]'))
    button.disabled=!form.querySelector('[data-member="'+button.dataset.target+'"]:checked');
});

async function showMemberChange(entry,signal) {
  const dialog=document.createElement('dialog');
  dialog.className='members-dialog change-detail';
  dialog.setAttribute('aria-labelledby','change-title');
  dialog.innerHTML=`<div class="bar"><h2 id="change-title">Member change details</h2><button>Close</button></div>
    <div role="status">Loading details...</div>`;
  screenArea.append(dialog);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  const body=dialog.querySelector('[role=status]');
  const when=new Date(entry.occurred_at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'});
  const summary=item=>`<dl>
    <dt>Member</dt><dd>${item?esc(item.name):'Not recorded'}</dd>
    <dt>${entry.status>=400?'Attempted by':'Changed by'}</dt><dd>${esc(entry.actor || 'Unverified')}</dd>
    <dt>Date and time</dt><dd>${esc(when)}</dd>
    <dt>Action</dt><dd>${esc(item?.kind || entry.action)}</dd>
    <dt>Result</dt><dd>${esc(entry.outcome)}</dd>
  </dl>`;
  if (!entry.kind) {
    body.insertAdjacentHTML('beforebegin',summary(null));
    body.textContent=entry.status>=400?'This request failed. No changes were recorded.':'Before and after values were not recorded for this entry.';
    return;
  }
  const value=v=>v==null || v===''?'&mdash;':typeof v==='boolean'?(v?'Yes':'No'):esc(v);
  try {
    const details=await api('activity/'+entry.id,undefined,signal);
    if (!dialog.open) return;
    body.innerHTML=details.map(item=>`<section>
      ${summary(item)}
      ${item.changes.length?`<table class="comparison" aria-label="Changes for ${esc(item.name)}">
        <thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>${item.changes.map(change=>`<tr class="changed">
          <th scope="row">${change.field==='zip'?'ZIP code':esc(change.field.replaceAll('_',' '))}</th>
          <td>${value(change.before)}</td><td>${value(change.after)}</td></tr>`).join('')}</tbody>
      </table>`:'<p>No fields changed.</p>'}</section>`).join('');
  } catch(err) { if (!signal.aborted) body.textContent=err.message; }
}

async function securityTable(signal) {
  const tabs=securityViews;
  let tab=securityView();
  screenArea.insertAdjacentHTML('beforeend',`
    <div class="member-grid activity-filters">
      <label>Search<input type="search" maxlength="120" placeholder="Administrator, route or result"></label>
      <label>Result<select><option value="">All results</option><option value="ok">Successful</option><option value="failed">Failed</option></select></label>
      <label>From date<input type="date" id="activity-from"></label>
      <label>To date<input type="date" id="activity-to"></label>
      <button type="button" id="clear-dates">Clear dates</button>
    </div>
    <div class="member-summary"><small role="status"></small><button type="button" id="refresh-activity">Refresh</button>
      <div class="member-pages" role="group" aria-label="Activity pages" hidden>
        <button>Previous</button><span></span><button>Next</button>
      </div>
    </div>
    <div class="application-table" tabindex="0" role="region" aria-label="Security activity">
      <table aria-label="${tabs[tab]}"><thead><tr>
        <th scope="col">Administrator</th><th scope="col">Date and time</th><th scope="col">Activity</th>
        <th scope="col">Request</th><th scope="col">Result</th>
      </tr></thead><tbody></tbody></table>
    </div>`);
  const find=selector=>screenArea.querySelector(selector);
  const search=find('input'),result=find('select'),pages=find('.member-pages');
  const [prev,next]=pages.querySelectorAll('button');
  const from=find('#activity-from'),to=find('#activity-to');
  const params=new URLSearchParams(location.search);
  from.value=params.get('from') || '';
  to.value=params.get('to') || '';
  function midnight(value,addDay=false) {
    const date=new Date(value+'T00:00:00');
    if (addDay) date.setDate(date.getDate()+1);
    return date.toISOString();
  }
  const labels={view:'Open record',list:'View list',login:'Sign in',verify:'Verify sign-in',logout:'Sign out','logout-all':'Sign out everywhere',
    remove:'Delete record',accounts:'Manage staff',setup:'Set up owner',members:'Save member or application',activity:'View security log',
    save:'Save post',content:'Page content'};
  let request=0,timer,cache;
  const tabLinks=nav.querySelector('[data-activity-tabs]');
  function selectTab() {
    const params=new URLSearchParams(location.search);
    tab=securityView();
    from.value=params.get('from') || '';
    to.value=params.get('to') || '';
    for (const link of tabLinks.querySelectorAll('a')) {
      if (link.pathname==='/admin/'+securityPaths[tab]) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }

    find('h1').textContent=tabs[tab];
    find('table').setAttribute('aria-label',tabs[tab]);
    load();
  }
  tabLinks.onclick=event=>{
    const link=event.target.closest('a');
    if (!link || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.href!==link.href) history.pushState(null,'',link.href);
    selectTab();
  };
  window.addEventListener('popstate',()=>{ if (!signal.aborted && dashboardPath()==='/admin/security') selectTab(); },{signal});
  find('#refresh-activity').onclick=()=>{cache=null;load();};
  async function load(page=1) {
    clearTimeout(timer);
    const id=++request;
    if (signal.aborted) return;
    if (from.value && to.value && from.value>to.value) {
      find('tbody').replaceChildren();
      pages.hidden=true;
      find('.member-summary small').textContent='Choose an end date on or after the start date.';
      return;
    }
    for (const link of tabLinks.querySelectorAll('a')) {
      const url=new URL(link.href);
      for (const [key,input] of [['from',from],['to',to]]) {
        if (input.value) url.searchParams.set(key,input.value);
        else url.searchParams.delete(key);
      }
      link.href=url.href;
      if (link.hasAttribute('aria-current')) history.replaceState(history.state,'',url.href);
    }
    const query=new URLSearchParams({search:search.value,result:result.value});
    if (from.value) query.set('from',midnight(from.value));
    if (to.value) query.set('until',midnight(to.value,true));
    try {
      const key=query.toString();
      const current=tab;
      const first=page===1;
      if (!first || !cache || cache.key!==key || Date.now()>=cache.expires) {
        find('tbody').replaceChildren();
        pages.hidden=true;
        find('.member-summary small').textContent='Loading activity...';
      }
      let data;
      if (first) {
        if (!cache || cache.key!==key || Date.now()>=cache.expires) {
          query.set('batch','1');
          const pending=api('activity?'+query,undefined,signal);
          cache={key,pending,expires:Date.now()+15000};
          pending.catch(()=>{if(cache?.pending===pending) cache=null;});
        }
        data=(await cache.pending).pages[current];
      } else {
        query.set('tab',current);
        query.set('page',page);
        data=await api('activity?'+query,undefined,signal);
      }
      const {entries,total}=data;
      if (signal.aborted || id!==request) return;
      const count=Math.ceil(total/membersPerPage);
      pages.hidden=count<2;
      pages.querySelector('span').textContent='Page '+page+' of '+count;
      prev.disabled=page<=1;
      next.disabled=page>=count;
      prev.onclick=()=>load(page-1);
      next.onclick=()=>load(page+1);
      find('.member-summary small').textContent=total?
        ((page-1)*membersPerPage+1)+'\u2013'+Math.min(page*membersPerPage,total)+' of '+total+' entries':'No matching activity';
      find('tbody').onclick=event=>{
        const button=event.target.closest('[data-change]');
        if (button) showMemberChange(entries[Number(button.dataset.change)],signal);
      };
      find('tbody').innerHTML=entries.map((entry,index)=>{
        const [,kind,target,count]=entry.action.split('/');
        const label=entry.status===401 || entry.status===403 ? (['login','verify'].includes(kind)?'Sign in':'Unauthorized access') : kind==='members.xlsx' ? `Exported ${count} members (${target})` : kind==='accounts'?(target?'Change staff access':'Add staff account'):labels[kind] || 'Other request';
        const memberChange=tab==='changes' || entry.kind || (entry.status<300 && /^POST \/(remove\/)?members\//.test(entry.action));
        const activity=memberChange?`<button data-change="${index}" aria-haspopup="dialog">${esc(entry.kind || label)}${entry.member?' &middot; '+esc(entry.member):''}</button>`:esc(label);
        return `<tr ${memberChange?'class="member-row"':''}><th scope="row">${esc(entry.actor || 'Unverified')}</th>
          <td>${new Date(entry.occurred_at).toLocaleString()}</td><td>${activity}</td><td>${esc(entry.action)}</td>
          <td>${esc(entry.outcome)}</td></tr>`;
      }).join('');
    } catch(err) {
      if (!signal.aborted && id===request) {
        find('.member-summary small').textContent='Activity could not load. Try Refresh.';
        error(err);
      }
    }
  }
  search.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,200);};
  result.onchange=from.onchange=to.onchange=()=>load();
  find('#clear-dates').onclick=()=>{from.value=to.value='';load();};
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  await load();
}

document.addEventListener('click',event=>{
  const menu=document.querySelector('.directory-actions[open]');
  if (menu && (!menu.contains(event.target) || event.target.closest('a,button'))) menu.open=false;
});
document.addEventListener('keydown',event=>{
  const menu=document.querySelector('.directory-actions[open]');
  if (menu && event.key==='Escape') {
    menu.open=false;
    menu.querySelector('summary').focus();
  }
});

function openMemberImport() {
  const dialog=document.createElement('dialog');
  dialog.className='member-import';
  dialog.setAttribute('aria-labelledby','import-heading');
  dialog.innerHTML=`<h2 id="import-heading">Import from Excel</h2>
    <p><a href="/TigrayCommunityMemberTemplate.xlsx?v=3" download>Download the blank template</a> and fill in up to 200 members. Keep the headings in order. The Defter export uses different columns.</p>
    <p>An asterisk (*) marks required columns. Enter first name, last name, cell, city, state and ZIP. Format ZIP as text to keep leading zeros.</p>
    <p>Use Active or Inactive and dates in YYYY-MM-DD format. Blank values default to Active and today. Leave current-year dues blank for the default, or enter an amount in USD. Enter 0 for no dues.</p>
    <label>Excel workbook (.xlsx)<input type="file" accept=".xlsx"></label>
    <p role="status">Review the rows before importing. Existing members stay unchanged.</p>
    <ul hidden></ul>
    <div class="bar"><button type="button">Close</button><button class="button" type="button" disabled>Import members</button></div>`;
  const file=dialog.querySelector('input');
  const [close,save]=dialog.querySelectorAll('button');
  const status=dialog.querySelector('[role=status]');
  const list=dialog.querySelector('ul');
  let ready=[],busy=false;
  function report(lines) {
    list.hidden=!lines.length;
    list.replaceChildren(...lines.map(text=>{
      const li=document.createElement('li');
      li.textContent=text;
      return li;
    }));
  }
  close.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  dialog.onclose=()=>dialog.remove();
  file.onchange=async()=>{
    const workbook=file.files[0];
    save.disabled=true;
    ready=[];
    report([]);
    if (!workbook || !/\.xlsx$/i.test(workbook.name) || workbook.size>2097152) {
      status.textContent='Choose an .xlsx workbook up to 2 MB.';
      return;
    }
    file.disabled=true;
    status.textContent='Checking members…';
    try {
      const {readSheet,review}=await import('/member-import.js?v=3');
      const sheet=await readSheet(workbook,{worker:false});
      const existing=await api('list/members');
      const result=review(sheet,existing,memberOptions.marital_status);
      ready=result.ready;
      status.textContent=ready.length+' ready to import · '+result.issues.length+' skipped';
      report([...result.issues,...ready.map(({line,member:m})=>'Row '+line+' — '+[m.first_name,m.middle_name,m.last_name].filter(Boolean).join(' ')+' ('+m.status+')')]);
      save.disabled=!ready.length;
    } catch(err) {
      status.textContent='Could not review this workbook. '+err.message;
    } finally { file.disabled=false; }
  };
  save.onclick=async()=>{
    busy=true;
    file.disabled=close.disabled=save.disabled=true;
    let imported=0;
    const errors=[];
    for (const {member,line} of ready) {
      status.textContent='Saving row '+line+'…';
      try {
        const result=await api('members/new',JSON.stringify(member));
        if (!result?.ok) throw Error('Check your session.');
        imported++;
      } catch(err) {
        errors.push('Stopped at row '+line+'. '+err.message+' Check the directory before retrying the remaining rows.');
        break;
      }
    }
    busy=false;
    close.disabled=false;
    save.hidden=true;
    status.textContent=imported+' of '+ready.length+' reviewed members imported.';
    if (errors.length) report(errors);
    if (section==='members') await render();
  };
  document.body.append(dialog);
  dialog.showModal();
}

function openMemberExport() {
  const ids=rows.filter((_,i)=>screenArea.querySelector('tbody').rows[i]?.hasAttribute('data-matched')).map(row=>String(row.id));
  const total=rows.length;
  const dialog=document.createElement('dialog');
  dialog.className='member-export';
  dialog.setAttribute('aria-labelledby','export-title');
  dialog.innerHTML=`<h2 id="export-title">Export member directory</h2>
    <p>This file contains private contact details, addresses, marital status and membership dues. Security activity records your account, the time and the number of members exported.</p>
    <fieldset><legend>Members to export</legend>
      <label><input type="radio" name="scope" value="filtered" checked>Filtered results across all pages (${ids.length})</label>
      <label><input type="radio" name="scope" value="all">All active and inactive members (${total})</label>
    </fieldset>
    <label><input type="checkbox">I understand this file is confidential and will store it securely.</label>
    <p role="alert"></p>
    <div class="bar"><button type="button">Cancel</button><button type="button" class="button" disabled>Export to Excel</button></div>`;
  const [cancel,save]=dialog.querySelectorAll('button');
  const confirmed=dialog.querySelector('input[type=checkbox]');
  const scope=()=>dialog.querySelector('input[name=scope]:checked').value;
  let busy=false;
  function update() {
    save.disabled=busy || !confirmed.checked || !(scope()==='all'?total:ids.length);
  }
  dialog.onchange=update;
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  save.onclick=async()=>{
    const filtered=scope()==='filtered';
    const body={scope:scope(),confirmed:confirmed.checked,count:filtered?ids.length:total};
    if (filtered) body.ids=ids;
    busy=true;
    dialog.querySelectorAll('input,button').forEach(el=>el.disabled=true);
    save.textContent='Preparing file…';
    try {
      const response=await fetch('/admin/members.xlsx',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const name=response.headers.get('content-disposition')?.match(/TigrayCommunityMembers-\d{4}-\d{2}-\d{2}\.xlsx/)?.[0];
      if (!response.ok || !name) {
        const problem=await response.json().catch(()=>null);
        throw Error(problem?.message || 'Export failed. Refresh and try again.');
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await response.blob());
      link.download=name;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      dialog.close();
    } catch(err) {
      dialog.querySelector('[role=alert]').textContent=err.message;
      busy=false;
      dialog.querySelectorAll('input,button').forEach(el=>el.disabled=false);
      save.textContent='Export to Excel';
      update();
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}
