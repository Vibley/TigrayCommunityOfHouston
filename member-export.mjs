import writeExcelFile from 'write-excel-file/node';
import {duesYear} from './membership-dues.mjs';

const columns=[
  {header:'Full Name',width:32,value:r=>[r.first_name,r.middle_name,r.last_name].filter(Boolean).join(' ')},
  {header:'Phone Number',width:22,value:r=>r.cell || r.home_phone || ''},
  {header:'Email',width:35,value:r=>r.email || ''},
  {header:'Address',width:52,value:r=>[r.street_address,r.city,[r.state,r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')},
  {header:'Membership Date',width:22,value:r=>r.joined || ''},
  {header:'Membership Status',width:24,value:r=>r.status},
  {header:'Marital Status',width:20,value:r=>r.marital_status || ''},
  {header:'Membership Outstanding Balance (USD)',yearly:true,width:45,value:r=>r.balance},
  {header:'Balance source',width:20,value:r=>r.dues_override!=null?'Adjusted':r.balance==null?'Unavailable':'Default'}
];

export function memberWorkbook(members) {
  const year=members[0]?.dues_year ?? duesYear();
  const data=[columns.map(({header,yearly})=>({value:yearly?year+' '+header:header,fontWeight:'bold'}))];
  for (const member of members) data.push(columns.map(({value})=>{
    const cell=value(member);
    if (cell==null) return null;
    return typeof cell==='number'?{type:Number,value:cell,format:'"$"#,##0.00'}:{type:String,value:cell};
  }));
  return writeExcelFile(data,{columns:columns.map(({width})=>({width})),sheet:'Members'}).toBuffer();
}
