import {withSource,summary,synchronize} from './db/defter-service.mjs';

export function registerSync(app,api,pool,hosted){
  const enabled=async()=>!hosted||(process.env.VERCEL_ENV==='production'&&
    (await pool.query('SELECT enabled FROM defter_sync.settings')).rows[0]?.enabled);
  const execute=async(req,res,kind)=>{
    try{
      if(!await enabled())return res.json({enabled:false});
      const status=await withSource(hosted?pool:null,async db=>{
        const result=kind?await synchronize(db,kind,!!hosted):null;
        return kind==='automatic'?result:{enabled:true,result,...await summary(db)};
      });
      res.json(status);
    }catch(error){
      if(!hosted&&error.code==='42P01'&&!kind)return res.json({enabled:false});
      res.status(error.busy?409:503).json({message:error.busy?'A sync is already running. Refresh in a moment.':'Sync is unavailable. Check the database and integration settings.'});
    }
  };
  api.route('/defter-sync').all((req,res,next)=>{
    if(req.admin?.role!=='owner'||req.admin.system_admin!==true)
      return res.status(403).json({message:'Only system administrators can manage synchronization.'});
    next();
  }).get((req,res)=>execute(req,res,null)).post((req,res)=>execute(req,res,'manual'));
  if(hosted)app.get('/internal/defter-sync',async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(process.env.VERCEL_ENV!=='production'||!req.get('authorization'))return res.sendStatus(401);
    const secret=(await pool.query("SELECT defter_sync.credential('cron') secret")).rows[0]?.secret;
    if(!secret||secret.length<32||req.get('authorization')!=='Bearer '+secret)return res.sendStatus(401);
    return execute(req,res,'automatic');
  });
}
