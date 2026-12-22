import {duesYear} from './membership-dues.mjs';
export const columns = [
  ['First Name','first_name',80,true], ['Middle Name','middle_name',80],
  ['Last Name','last_name',80,true], ['Cell','cell',32,true], ['Email','email',254],
  ['Street Address','street_address',180], ['City','city',80,true],
  ['State','state',60,true], ['ZIP','zip',10,true],
  ['Marital Status','marital_status',60], ['Membership Status','status',8],
  ['Member Since','member_since',10], ['Note','note',1000],
  ['Current-year dues (USD)','dues_override',10]
];

export const headings=columns.map(([title,,,required])=>required ? title+' *' : title);

function identity(member) {
  const phone=member.cell?.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
  return [member.first_name,member.last_name,phone].join('|').toLowerCase();
}

export function review(sheet,existing,options) {
  const [header,...data]=sheet;
  // Earlier templates ended with Note.
  const fields=header?.length===columns.length-1?columns.slice(0,-1):columns;
  if (!header || fields.some(([title],i)=>header[i]!==title && header[i]!==headings[i]) || header.length!==fields.length)
    throw Error('Use the community import template and keep the column headings in order.');
  if (data.length>200) throw Error('Please import up to 200 rows at a time.');
  const seen=new Set(existing.map(identity));
  const emails=new Set(existing.map(m=>m.email?.trim().toLowerCase()).filter(Boolean));
  const ready=[], issues=[];
  data.forEach((cells,index)=>{
    const line=index+2;
    if (!cells.some(v=>String(v??'').trim())) return;
    const member={};
    const skip=reason=>issues.push('Row '+line+' — '+reason);
    if (cells.slice(fields.length).some(v=>v!=null)) return skip('Unexpected extra columns');
    for (const [i,[label,key,max,required]] of fields.entries()) {
      const raw=cells[i];
      const value=raw instanceof Date ? raw.toISOString().slice(0,10) : String(raw??'').trim();
      if (required && !value) return skip(label+' is required');
      if (value.length>max) return skip(label+' is too long');
      member[key]=value;
    }
    if (member.dues_override) {
      if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(member.dues_override))
        return skip('Enter a nonnegative dues amount with up to two decimal places');
      member.dues_year=duesYear();
    } else delete member.dues_override;
    if (member.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email)) return skip('Invalid email');
    if (!/^\+?[\d ().-]+$/.test(member.cell) || !/^[0-9]{7,15}$/.test(member.cell.replace(/\D/g,''))) return skip('Invalid cell number');
    const date=member.member_since;
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10)!==date)) return skip('Use YYYY-MM-DD for Member Since');
    member.status=['Active','Inactive'].find(s=>s.toLowerCase()===(member.status||'Active').toLowerCase());
    if (!member.status) return skip('Choose Active or Inactive');
    if (member.marital_status) {
      member.marital_status=options.find(s=>s.toLowerCase()===member.marital_status.toLowerCase());
      if (!member.marital_status) return skip('Unknown marital status');
    }
    const email=member.email.toLowerCase(), key=identity(member);
    if (seen.has(key) || emails.has(email)) return skip('Possible duplicate name and cell, or email');
    seen.add(key);
    if (email) emails.add(email);
    ready.push({member,line});
  });
  return {ready,issues};
}
