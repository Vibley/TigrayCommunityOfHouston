export function duesYear(now = new Date()) {
  return now.toLocaleDateString('en-US',{year:'numeric',timeZone:'America/Chicago'});
}

export function directoryMember({dues_by_year, ...member}, year) {
  const override=dues_by_year?.[year] ?? null;
  const status=member.marital_status?.toLowerCase();
  const rate=status==='single'?120:status==='married'?180:null;
  const eligible=member.status==='Active' && (!member.joined || member.joined.slice(0,4)<=year);
  return {...member,dues_year:year,dues_override:override,balance:override ?? (eligible?rate:null)};
}
