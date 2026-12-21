export const presets = {
  editor: ['events','events.edit','events.delete','news','news.edit','news.delete','pages.view','pages.edit'],
  membership: ['applications','applications.edit','members','members.edit','messages']
};
const available = new Set([...presets.editor,...presets.membership,'members.delete']);

export function parsePermissions(value, role) {
  if (value == null || value === '') return null;
  const selected = typeof value==='string' ? value.split(',') : [];
  if (role==='owner' || !selected.length || selected.some(key=>
    !available.has(key) || !selected.includes(key.startsWith('pages.')?'pages.view':key.split('.')[0]))) {
    throw Object.assign(new Error('Select valid permissions and include View for each enabled action.'),{userError:true});
  }
  return [...new Set(selected)];
}

export function canAccess(access,path,method) {
  if (path==='/members.xlsx') return method==='GET' && access.includes('members');
  const video=path.match(/^\/videos\/(events|news|pages)(?:\/[a-f0-9-]{36})?$/);
  if (video) return access.includes(video[1]+'.edit');
  const list=path.match(/^\/list\/(events|news|applications|members|messages)$/);
  if (list) return access.includes(list[1]);
  const remove=path.match(/^\/remove\/(events|news|members)\/\d+$/);
  if (remove) return access.includes(remove[1]+'.delete');
  if (path==='/save') return access.includes('events.edit') || access.includes('news.edit');
  if (path==='/members/new') return access.includes('members.edit');
  if (/^\/members\/\d+$/.test(path)) return access.includes('members.edit') || access.includes('applications.edit');
  return access.includes(method==='GET'?'pages.view':'pages.edit') && /^\/(content\/[a-z]+|page-images(\/[a-f0-9-]{36})?)$/.test(path);
}
