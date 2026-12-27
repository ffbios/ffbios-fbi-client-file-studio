"use strict";
const crypto=require("node:crypto"),path=require("node:path");
const {Pool}=require("pg");
const {S3Client,DeleteObjectCommand}=require("@aws-sdk/client-s3");
const {Upload}=require("@aws-sdk/lib-storage");

const PART_SIZE=16*1024*1024; // 10,000 parts allows files up to about 160 GB
const TYPES={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",heic:"image/heic",heif:"image/heif",hif:"image/heif",tif:"image/tiff",tiff:"image/tiff",
  mp4:"video/mp4",m4v:"video/x-m4v",mov:"video/quicktime",avi:"video/x-msvideo",mkv:"video/x-matroska",mts:"video/mp2t",m2ts:"video/mp2t",mxf:"application/mxf",
  wav:"audio/wav",mp3:"audio/mpeg",m4a:"audio/mp4",pdf:"application/pdf",zip:"application/zip",xml:"application/xml"};
const typeOf=n=>TYPES[path.extname(n).slice(1).toLowerCase()]||"application/octet-stream";

function passwordMatches(password,stored){
  const [prefix,N,r,p,salt,hash]=String(stored||"").split("$");
  if(prefix!=="scrypt"||!hash)return Promise.resolve(false);
  return new Promise(ok=>crypto.scrypt(password,Buffer.from(salt,"base64"),64,{N:Number(N),r:Number(r),p:Number(p),maxmem:256*1024*1024},(e,d)=>{
    const want=Buffer.from(hash,"base64");
    ok(!e&&want.length===d.length&&crypto.timingSafeEqual(want,d));
  }));
}

// Folders cameras make for themselves (DCIM, 100CANON, 101MSDCF). The day folder
// replaces them. A folder named after a date, like 20261227, is someone's own.
const CAMERA_FOLDER=/^(DCIM|(?!(19|20)\d{6}$)\d{3}[A-Z0-9_]{5})$/i;
const STAMP=/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_/;

function createStore(env,{now=()=>new Date()}={}){
  if(!env.DATABASE_URL)throw new Error("DATABASE_URL is missing");
  const pool=new Pool({connectionString:env.DATABASE_URL,ssl:env.DATABASE_SSL==="0"?false:{rejectUnauthorized:false},max:10});
  pool.on("error",e=>console.error("Database connection dropped:",e.message));
  const s3=new S3Client({region:env.S3_REGION,endpoint:env.S3_ENDPOINT,forcePathStyle:env.S3_FORCE_PATH_STYLE==="1",maxAttempts:8,
    credentials:{accessKeyId:env.S3_ACCESS_KEY_ID,secretAccessKey:env.S3_SECRET_ACCESS_KEY}});
  const Bucket=env.S3_BUCKET;
  const LOGIN="SELECT l.*,p.name project_name,p.owner_id FROM ftp_logins l JOIN projects p ON p.id=l.project_id WHERE ";
  // A device sees its own plain file names. In the project they are stored as
  //   EOS R 2026-12-27/EOS R_2026-12-27_14-32-05_IMG_0001.JPG
  // with the local date and time the file started arriving.
  const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:env.FTP_TIMEZONE||"Africa/Accra",dateStyle:"short",timeStyle:"medium"});
  const stampNow=()=>clock.format(now()).replace(" ","_").replace(/:/g,"-")+"_";
  const device=login=>login.folder||login.label;
  const dayFolder=(login,stamp)=>device(login)+" "+stamp.slice(0,10);
  const plain=p=>{const parts=p.split("/").filter(Boolean);while(parts.length&&CAMERA_FOLDER.test(parts[0]))parts.shift();return parts.join("/")};
  const full=(login,p,stamp=stampNow())=>[dayFolder(login,stamp),plain(p)].filter(Boolean).join("/");
  const stamped=(login,p,stamp)=>{
    const rel=full(login,p,stamp),i=rel.lastIndexOf("/")+1;
    return rel.slice(0,i)+device(login)+"_"+stamp+rel.slice(i);
  };
  // Splits a stored name into its stamp and the name the device used.
  const unstamp=(login,name)=>{
    const pre=device(login)+"_",rest=name.startsWith(pre)?name.slice(pre.length):"",m=rest.match(STAMP);
    return m?{stamp:m[0],name:rest.slice(m[0].length)}:{stamp:"",name};
  };

  async function folderExists(login,p){
    if(!plain(p))return true;
    const r=await pool.query("SELECT 1 FROM project_folders WHERE project_id=$1 AND (path=$2 OR left(path,length($2)+1)=$2||'/') UNION ALL SELECT 1 FROM files WHERE project_id=$1 AND trashed_at IS NULL AND left(relative_path,length($2)+1)=$2||'/' LIMIT 1",[login.project_id,full(login,p)]);
    return r.rowCount>0;
  }
  // RAW and JPEG of one shot arrive seconds apart. Give the second the first
  // one's time, so both keep the same name and editing programs pair them.
  async function sharedStamp(db,login,p,stamp){
    const dir=path.posix.dirname(full(login,p,stamp))+"/",want=path.posix.parse(plain(p));
    const r=await db.query("SELECT relative_path FROM files WHERE project_id=$1 AND trashed_at IS NULL AND left(relative_path,length($2))=$2 AND created_at>now()-interval '10 minutes' ORDER BY created_at DESC LIMIT 500",[login.project_id,dir]);
    const names=r.rows.map(x=>x.relative_path.slice(dir.length)).filter(n=>!n.includes("/")).map(n=>unstamp(login,n));
    for(const n of names){
      const has=path.posix.parse(n.name);
      if(n.stamp&&has.name===want.name&&has.ext.toLowerCase()!==want.ext.toLowerCase()&&!names.some(o=>o.stamp===n.stamp&&o.name===want.base))return n.stamp;
    }
    return stamp;
  }
  const remove=Key=>s3.send(new DeleteObjectCommand({Bucket,Key})).catch(e=>console.error("Could not remove unused object:",e.message));

  // Picks a name that is not taken ("DSC_0001 (2).JPG"): cameras restart their
  // numbering, and an older photo must never be hidden or replaced.
  async function freeName(db,projectId,rel){
    const dir=path.posix.dirname(rel),ext=path.posix.extname(rel),base=path.posix.basename(rel,ext),pre=dir==="."?"":dir+"/";
    for(let n=1;;n++){
      const candidate=pre+base+(n>1?" ("+n+")":"")+ext;
      if(!(await db.query("SELECT 1 FROM files WHERE project_id=$1 AND relative_path=$2 AND trashed_at IS NULL LIMIT 1",[projectId,candidate])).rowCount)return candidate;
    }
  }
  // Runs fn in a transaction that holds a lock on the project, so two devices
  // sending the same name at once cannot both pick it.
  async function locked(projectId,fn){
    const db=await pool.connect();
    try{
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(hashtext('ftp:'||$1))",[projectId]);
      const out=await fn(db);
      await db.query("COMMIT");
      return out;
    }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e}
    finally{db.release()}
  }

  return {
    pool,folderExists,
    async authenticate(username,password){
      const row=(await pool.query(LOGIN+"l.username=$1",[username])).rows[0];
      if(!row||!(await passwordMatches(password,row.password_hash)))return null;
      await pool.query("UPDATE ftp_logins SET last_login_at=now() WHERE id=$1",[row.id]);
      return row;
    },
    async refresh(login){return (await pool.query(LOGIN+"l.id=$1",[login.id])).rows[0]||null},
    // Same rule as portal uploads: files count against the project owner's plan.
    async quota(login){
      const sub=(await pool.query("SELECT * FROM creator_subscriptions WHERE user_id=$1",[login.owner_id])).rows[0];
      const active=!!sub&&["trialing","active"].includes(String(sub.status))&&new Date(sub.current_period_end)>new Date();
      if(!active)return {active:false,available:0};
      const r=await pool.query("SELECT (SELECT COALESCE(SUM(f.size_bytes),0) FROM files f JOIN projects p ON p.id=f.project_id WHERE p.owner_id=$1)+(SELECT COALESCE(SUM(u.size_bytes),0) FROM upload_sessions u JOIN projects p ON p.id=u.project_id WHERE p.owner_id=$1 AND u.status='active') used",[login.owner_id]);
      return {active:true,available:Number(sub.storage_bytes||0)-Number(r.rows[0].used)};
    },
    async makeFolder(login,p){
      await pool.query("INSERT INTO project_folders(id,project_id,path) VALUES($1,$2,$3) ON CONFLICT(project_id,path) DO NOTHING",[crypto.randomUUID(),login.project_id,full(login,p)]);
    },
    async findFile(login,p){
      const i=p.lastIndexOf("/"),e=(await this.list(login,p.slice(0,Math.max(0,i)))).find(x=>!x.dir&&x.name===p.slice(i+1));
      return e?{size_bytes:e.size,created_at:e.time}:null;
    },
    async list(login,p){
      const base=full(login,p),pre=base?base+"/":"",out=new Map();
      const files=await pool.query("SELECT relative_path rel,size_bytes,created_at FROM files WHERE project_id=$1 AND trashed_at IS NULL AND left(relative_path,length($2))=$2 ORDER BY created_at",[login.project_id,pre]);
      const dirs=await pool.query("SELECT path rel,created_at FROM project_folders WHERE project_id=$1 AND left(path,length($2))=$2",[login.project_id,pre]);
      for(const d of dirs.rows){const n=d.rel.slice(pre.length).split("/")[0];if(n)out.set(n,{name:n,dir:true,time:d.created_at})}
      for(const f of files.rows){
        const rest=f.rel.slice(pre.length).split("/"),n=rest.length>1?rest[0]:unstamp(login,rest[0]).name;if(!n)continue;
        out.set(n,rest.length>1?{name:n,dir:true,time:f.created_at}:{name:n,dir:false,size:Number(f.size_bytes),time:f.created_at});
      }
      return [...out.values()];
    },
    beginUpload(login,p,body){
      const stamp=stampNow(),rel=stamped(login,p,stamp),mime=typeOf(rel),Key="projects/"+login.project_id+"/"+crypto.randomUUID()+"/"+rel;
      const up=new Upload({client:s3,params:{Bucket,Key,Body:body,ContentType:mime},queueSize:3,partSize:PART_SIZE});
      let stored=false;
      const done=up.done().then(()=>{stored=true});
      return {path:p,stamp,mime,key:Key,done,async cancel(){
        await up.abort().catch(()=>{});
        await done.catch(()=>{});
        if(stored)await remove(Key);
      }};
    },
    async finishUpload(login,up,size,sha256){
      const {file,duplicate}=await locked(login.project_id,async db=>{
        // A device that missed our "saved" reply sends the same file again; keep one copy.
        const same=await db.query("SELECT * FROM files WHERE project_id=$1 AND sha256=$2 AND size_bytes=$3 AND trashed_at IS NULL AND left(relative_path,length($4))=$4",[login.project_id,sha256,size,device(login)+" "]);
        const sent=path.posix.basename(plain(up.path));
        let row=same.rows.find(f=>unstamp(login,f.original_name).name===sent);
        if(!row){
          const rel=await freeName(db,login.project_id,stamped(login,up.path,await sharedStamp(db,login,up.path,up.stamp)));
          row=(await db.query("INSERT INTO files(id,project_id,original_name,storage_name,storage_path,mime_type,size_bytes,relative_path,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
            [crypto.randomUUID(),login.project_id,path.posix.basename(rel),path.posix.basename(up.key),up.key,up.mime,size,rel,sha256])).rows[0];
          await db.query("UPDATE ftp_logins SET files_received=files_received+1,last_upload_at=now() WHERE id=$1",[login.id]);
          await db.query("UPDATE projects SET updated_at=now() WHERE id=$1",[login.project_id]);
        }
        return {file:row,duplicate:row.storage_path!==up.key};
      });
      if(duplicate)await remove(up.key);
      return file;
    },
    async renameFile(login,id,p){
      await locked(login.project_id,async db=>{
        // Keep the time the file arrived, not the time it was renamed.
        const old=(await db.query("SELECT original_name FROM files WHERE id=$1 AND project_id=$2",[id,login.project_id])).rows[0];
        if(!old)throw new Error("File to rename is gone.");
        const rel=await freeName(db,login.project_id,stamped(login,p,unstamp(login,old.original_name).stamp||stampNow()));
        await db.query("UPDATE files SET original_name=$1,relative_path=$2,mime_type=$3 WHERE id=$4 AND project_id=$5",[path.posix.basename(rel),rel,typeOf(rel),id,login.project_id]);
      });
    }
  };
}
module.exports={createStore};
