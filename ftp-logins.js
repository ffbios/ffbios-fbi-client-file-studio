"use strict";
// FTP logins for cameras and other devices. The portal manages them here;
// ftp-gateway/ checks them and saves the files that arrive.
const crypto=require("node:crypto");
const LOGINS_PER_PROJECT=20;
const COLUMNS="id,label,folder,username,files_received,last_login_at,last_upload_at,created_at";

function serverInfo(){
  const host=String(process.env.FTP_PUBLIC_HOST||"").trim(),port=Number(process.env.FTP_PUBLIC_PORT||0);
  return host&&port?{host,port}:null;
}
// Easy to type on a camera: small letters and digits, without look-alikes.
function code(length){
  const set="abcdefghjkmnpqrstuvwxyz23456789";let out="";
  for(let i=0;i<length;i++)out+=set[crypto.randomInt(set.length)];
  return out;
}

async function initSchema(pool){
  try{await pool.query(`
    CREATE TABLE IF NOT EXISTS ftp_logins(
      id uuid PRIMARY KEY,
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      label text NOT NULL,
      folder text NOT NULL DEFAULT '',
      username text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      files_received bigint NOT NULL DEFAULT 0,
      last_login_at timestamptz,
      last_upload_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_ftp_logins_project ON ftp_logins(project_id,created_at);
  `)}catch(e){console.error("FTP logins schema failed:",e?.message||e)}
}

function register({app,pool,portalUser,portalProjectOwned,safeFolderPath,hashUserPassword}){
  // Only the project owner manages logins, because uploads use the owner's storage plan.
  const owned=(failure,fn)=>async(req,res)=>{
    try{
      const p=await portalProjectOwned(req.portalUser.id,req.params.id);
      if(!p)return res.status(404).json({error:"Project not found."});
      await fn(p,req,res);
    }catch(e){console.error(e);res.status(500).json({error:failure})}
  };
  app.get("/api/portal/projects/:id/ftp",portalUser,owned("Could not load the FTP logins.",async(p,req,res)=>{
    const r=await pool.query("SELECT "+COLUMNS+" FROM ftp_logins WHERE project_id=$1 ORDER BY created_at",[p.id]);
    res.json({server:serverInfo(),logins:r.rows});
  }));
  app.post("/api/portal/projects/:id/ftp",portalUser,owned("Could not create the FTP login.",async(p,req,res)=>{
    const server=serverInfo();
    if(!server)return res.status(503).json({error:"The FTP server is not switched on yet."});
    const label=safeFolderPath(String(req.body?.label||"").replace(/[\\/]/g," ")).slice(0,60).trim();
    if(!label)return res.status(400).json({error:"Give the camera or device a name."});
    const count=await pool.query("SELECT count(*)::int n FROM ftp_logins WHERE project_id=$1",[p.id]);
    if(count.rows[0].n>=LOGINS_PER_PROJECT)return res.status(400).json({error:"This project already has "+LOGINS_PER_PROJECT+" FTP logins. Remove one first."});
    const username="cam-"+code(6),password=code(14);
    const r=await pool.query("INSERT INTO ftp_logins(id,project_id,label,folder,username,password_hash) VALUES($1,$2,$3,$3,$4,$5) RETURNING "+COLUMNS,[crypto.randomUUID(),p.id,label,username,await hashUserPassword(password)]);
    await pool.query("INSERT INTO project_folders(id,project_id,path) VALUES($1,$2,$3) ON CONFLICT(project_id,path) DO NOTHING",[crypto.randomUUID(),p.id,label]);
    res.set("Cache-Control","no-store").json({server,login:r.rows[0],password});
  }));
  app.delete("/api/portal/projects/:id/ftp/:loginId",portalUser,owned("Could not remove the FTP login.",async(p,req,res)=>{
    await pool.query("DELETE FROM ftp_logins WHERE project_id=$1 AND id::text=$2",[p.id,req.params.loginId]);
    res.json({ok:true});
  }));
}
module.exports={initSchema,register};
