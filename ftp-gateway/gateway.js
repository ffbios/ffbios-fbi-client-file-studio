"use strict";
const net=require("node:net"),tls=require("node:tls"),dns=require("node:dns/promises"),crypto=require("node:crypto");
const {Transform}=require("node:stream");
const {pipeline}=require("node:stream/promises");
const {createStore}=require("./store");

const PASV_WAIT_MS=15000;        // how long a device has to open its data connection
const CONTROL_IDLE_MS=10*60000;  // cameras often stay logged in between shots
const DATA_IDLE_MS=2*60000;
const SETTLE_MS=1500;            // see confirmComplete
const STALL_MS=20000;
const MAX_SESSIONS=200;
const MAX_LOGIN_TRIES=3;

const pem=v=>String(v||"").replace(/\\n/g,"\n").trim();

// All devices share one public data port. Only one of them may be between
// "PASV" and "data connection opened" at a time, so the next connection to
// arrive belongs to that device. Transfers themselves run side by side.
class DataPort{
  constructor(){this.queue=[];this.current=null}
  reserve(){
    const slot={socket:null,closed:false};
    slot.granted=new Promise(r=>slot.grant=r);
    slot.connected=new Promise(r=>slot.connect=r);
    this.queue.push(slot);this.next();
    return slot;
  }
  next(){
    if(this.current)return;
    const slot=this.queue.shift();if(!slot)return;
    this.current=slot;
    slot.timer=setTimeout(()=>this.release(slot),PASV_WAIT_MS);
    slot.grant(true);
  }
  accept(socket){
    const slot=this.current;
    if(!slot){socket.destroy();return}
    socket.pause();
    socket.failed=false;
    socket.on("error",()=>{socket.failed=true});
    slot.socket=socket;
    this.free(slot);
    slot.connect(socket);
  }
  free(slot){
    clearTimeout(slot.timer);
    if(this.current===slot){this.current=null;this.next()}
  }
  release(slot){
    if(!slot||slot.closed)return;
    slot.closed=true;
    this.queue=this.queue.filter(x=>x!==slot);
    if(slot.socket)slot.socket.destroy();
    slot.grant(false);slot.connect(null);
    this.free(slot);
  }
}

function cleanName(s){return s.replace(/[<>:"|?*\\\u0000-\u001F]/g,"_").trim().slice(0,120)}
// Resolves an FTP path against the current folder. The result can never climb
// above the login's own folder.
function resolvePath(cwd,arg){
  const raw=String(arg||"").replace(/\\/g,"/"),out=raw.startsWith("/")?[]:cwd.split("/").filter(Boolean);
  for(const part of raw.split("/")){
    if(!part||part===".")continue;
    if(part===".."){out.pop();continue}
    const c=cleanName(part);if(c&&c!=="."&&c!=="..")out.push(c);
  }
  return out.slice(0,20).join("/");
}
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function listLine(e){
  const d=new Date(e.time||Date.now()),recent=Math.abs(Date.now()-d)<180*86400000,p=n=>String(n).padStart(2,"0");
  const when=MONTHS[d.getUTCMonth()]+" "+p(d.getUTCDate())+" "+(recent?p(d.getUTCHours())+":"+p(d.getUTCMinutes()):" "+d.getUTCFullYear());
  return (e.dir?"drwxr-xr-x":"-rw-r--r--")+" 1 fbi fbi "+String(e.size||0).padStart(12)+" "+when+" "+e.name;
}
const stamp=t=>new Date(t||Date.now()).toISOString().replace(/[-:T]/g,"").slice(0,14);

class Session{
  constructor(socket,srv){
    this.srv=srv;this.socket=socket;this.buf="";this.lines=[];this.busy=false;
    this.cwd="";this.user=null;this.login=null;this.tries=0;this.secure=false;this.prot=false;
    this.slot=null;this.abort=null;this.closed=false;this.transferring=false;this.uploaded=new Map();
    this.attach(socket);
    this.reply(220,"FBI Client File Studio FTP ready.");
  }
  attach(socket){
    this.socket=socket;
    socket.setTimeout(CONTROL_IDLE_MS,()=>{if(!this.transferring){this.reply(421,"Idle too long, closing.");socket.end()}});
    this.onData=c=>this.feed(c);
    socket.on("data",this.onData);
    socket.on("error",()=>{});
    socket.on("close",()=>{if(this.socket===socket)this.close()});
  }
  close(){
    if(this.closed)return;
    this.closed=true;
    // The device vanished mid-file, so what arrived cannot be trusted as complete.
    if(this.abort)this.abort.abort(new Error("control connection lost"));
    this.srv.data.release(this.slot);
    this.srv.sessions.delete(this);
  }
  reply(code,text){if(!this.socket.destroyed&&this.socket.writable)this.socket.write(code+" "+text+"\r\n")}
  multi(code,first,lines,last){this.socket.write(code+"-"+first+"\r\n"+lines.map(l=>" "+l+"\r\n").join("")+code+" "+last+"\r\n")}
  feed(chunk){
    this.buf+=chunk.toString("utf8");
    if(this.buf.length>8192){this.reply(500,"Command too long.");this.socket.destroy();return}
    let i;
    while((i=this.buf.indexOf("\n"))>=0){
      const line=this.buf.slice(0,i).replace(/\r$/,"").replace(/^[^A-Za-z]+/,"");
      this.buf=this.buf.slice(i+1);
      if(/^ABOR\b/i.test(line)&&this.abort)this.abort.abort(new Error("aborted by device"));
      if(line)this.lines.push(line);
    }
    if(this.lines.length>100){this.socket.destroy();return}
    this.run();
  }
  async run(){
    if(this.busy)return;
    this.busy=true;
    while(this.lines.length&&!this.closed){
      const line=this.lines.shift(),sp=line.indexOf(" ");
      const cmd=(sp<0?line:line.slice(0,sp)).toUpperCase(),arg=sp<0?"":line.slice(sp+1);
      try{await this.exec(cmd,arg)}
      catch(e){console.error("FTP "+cmd+" failed:",e?.message||e);this.reply(451,"Server error, please try again.")}
    }
    this.busy=false;
  }
  async exec(cmd,arg){
    switch(cmd){
      case "USER":this.login=null;this.user=arg.trim().toLowerCase();return this.reply(331,"Password required.");
      case "PASS":return this.pass(arg);
      case "AUTH":return this.auth(arg);
      case "PBSZ":return this.reply(200,"PBSZ=0");
      case "PROT":
        if(!this.secure)return this.reply(503,"Use AUTH TLS first.");
        if(/^[PC]$/i.test(arg)){this.prot=/P/i.test(arg);return this.reply(200,"Protection set.")}
        return this.reply(504,"Only P or C.");
      case "QUIT":this.reply(221,"Goodbye.");return this.socket.end();
      case "NOOP":return this.reply(200,"OK");
      case "SYST":return this.reply(215,"UNIX Type: L8");
      case "FEAT":return this.multi(211,"Features:",["UTF8","SIZE","MDTM","PASV","MLST type*;size*;modify*;"].concat(this.srv.tls?["AUTH TLS","PBSZ","PROT"]:[]),"End");
      case "OPTS":return /^UTF-?8/i.test(arg)?this.reply(200,"UTF8 on"):this.reply(501,"Unknown option.");
      case "CLNT":case "ALLO":return this.reply(200,"OK");
      case "HELP":return this.reply(214,"Upload files with STOR in passive mode.");
      case "ABOR":return this.reply(226,"Nothing left to abort.");
    }
    if(!this.login)return this.reply(530,"Please log in.");
    const store=this.srv.store,target=()=>resolvePath(this.cwd,arg);
    switch(cmd){
      case "TYPE":return this.reply(200,"Type set.");
      case "STRU":return /^F$/i.test(arg)?this.reply(200,"OK"):this.reply(504,"Only F.");
      case "MODE":return /^S$/i.test(arg)?this.reply(200,"OK"):this.reply(504,"Only S.");
      case "PWD":case "XPWD":return this.reply(257,'"/'+this.cwd.replace(/"/g,'""')+'" is the current folder.');
      case "CDUP":case "XCUP":this.cwd=resolvePath(this.cwd,"..");return this.reply(250,"OK");
      case "CWD":case "XCWD":{
        const p=target();
        if(!(await store.folderExists(this.login,p)))return this.reply(550,"Folder not found.");
        this.cwd=p;return this.reply(250,"OK");
      }
      case "MKD":case "XMKD":{
        const p=target();
        if(!p||await store.folderExists(this.login,p))return this.reply(550,"Folder already exists.");
        await store.makeFolder(this.login,p);
        return this.reply(257,'"/'+p.replace(/"/g,'""')+'" created.');
      }
      case "PASV":return this.pasv();
      case "EPSV":return this.reply(502,"Use PASV.");
      case "PORT":case "EPRT":return this.reply(502,"Turn on passive mode (PASV) on this device.");
      case "STOR":return this.stor(target());
      case "LIST":case "NLST":case "MLSD":return this.list(cmd,resolvePath(this.cwd,arg.replace(/^(-\S+\s*)+/,"")));
      case "SIZE":case "MDTM":{
        const f=await store.findFile(this.login,target());
        if(!f)return this.reply(550,"File not found.");
        return this.reply(213,cmd==="SIZE"?String(f.size_bytes):stamp(f.created_at));
      }
      case "RNFR":{
        const p=target();
        if(!this.uploaded.has(p))return this.reply(550,"Only files sent in this session can be renamed.");
        this.renaming=p;return this.reply(350,"Ready for the new name.");
      }
      case "RNTO":{
        const from=this.renaming,to=target();this.renaming=null;
        if(!from)return this.reply(503,"Use RNFR first.");
        if(!to)return this.reply(553,"Bad name.");
        const id=this.uploaded.get(from);
        await store.renameFile(this.login,id,to);
        this.uploaded.delete(from);this.uploaded.set(to,id);
        return this.reply(250,"Renamed.");
      }
      case "RETR":case "DELE":case "RMD":case "XRMD":return this.reply(550,"This login can only upload. Use the FBI portal for that.");
      default:return this.reply(502,"Not supported.");
    }
  }
  async pass(arg){
    if(!this.user)return this.reply(503,"Send USER first.");
    const login=await this.srv.store.authenticate(this.user,arg);
    if(login){this.login=login;this.cwd="";this.uploaded.clear();return this.reply(230,"Logged in. Files go to "+login.project_name.replace(/[\r\n]/g," ")+".")}
    // The proxy hides device addresses, so slow every wrong guess down instead of blocking by address.
    await new Promise(r=>setTimeout(r,1500));
    this.reply(530,"Wrong username or password.");
    if(++this.tries>=MAX_LOGIN_TRIES)this.socket.end();
  }
  auth(arg){
    if(!this.srv.tls||!/^(TLS|SSL|TLS-C)$/i.test(arg))return this.reply(504,"Not available.");
    if(this.secure)return this.reply(503,"Already secure.");
    const raw=this.socket;
    raw.removeListener("data",this.onData);raw.setTimeout(0);
    // Anything sent in clear after AUTH must not run inside the secure session.
    this.buf="";this.lines=[];this.login=null;this.user=null;
    this.reply(234,"Starting TLS.");
    const sec=new tls.TLSSocket(raw,{isServer:true,secureContext:this.srv.tls});
    raw.on("close",()=>this.close());
    this.secure=true;this.attach(sec);
  }
  async pasv(){
    const host=await this.srv.publicAddress();
    this.srv.data.release(this.slot);
    const slot=this.slot=this.srv.data.reserve();
    if(this.closed)return this.srv.data.release(slot);
    if(!(await slot.granted))return;
    const port=this.srv.publicPort;
    this.reply(227,"Entering Passive Mode ("+host.split(".").join(",")+","+(port>>8)+","+(port&255)+").");
  }
  // Hands the opened data connection to fn, then always closes it.
  async withData(fn){
    const slot=this.slot;this.slot=null;
    if(!slot)return this.reply(425,"Use PASV first.");
    this.transferring=true;
    const ac=this.abort=new AbortController();
    let sock=null;
    try{
      this.reply(150,"Ready.");
      const raw=await slot.connected;
      if(!raw)return this.reply(425,"No data connection arrived.");
      if(raw.failed||raw.destroyed)return this.reply(426,"Data connection was lost.");
      sock=raw;
      if(this.prot){sock=new tls.TLSSocket(raw,{isServer:true,secureContext:this.srv.tls});sock.on("error",()=>{})}
      sock.setTimeout(DATA_IDLE_MS,()=>sock.destroy(new Error("data connection stalled")));
      await fn(sock,ac.signal);
    }finally{
      this.transferring=false;this.abort=null;
      if(sock&&!sock.destroyed)sock.destroy();
      this.srv.data.release(slot);
    }
  }
  // Railway's proxy turns a broken data connection into a normal end, which FTP
  // reads as "file complete". A device that really finished ends right after its
  // last byte and stays connected for our reply, so check both before saving.
  async confirmComplete(lastByteAt,signal){
    const ended=Date.now();
    if(ended-lastByteAt>STALL_MS)throw new Error("data stalled before it ended");
    return async()=>{
      await new Promise(r=>setTimeout(r,Math.max(0,ended+SETTLE_MS-Date.now())));
      if(signal.aborted||this.closed)throw new Error("device disconnected");
    };
  }
  async list(cmd,p){
    const entries=await this.srv.store.list(this.login,p);
    const text=entries.map(e=>cmd==="NLST"?e.name:cmd==="MLSD"?"type="+(e.dir?"dir":"file")+";"+(e.dir?"":"size="+e.size+";")+"modify="+stamp(e.time)+"; "+e.name:listLine(e)).map(l=>l+"\r\n").join("");
    await this.withData(async sock=>{
      await new Promise((ok,bad)=>{sock.once("error",bad);sock.once("close",ok);sock.resume();sock.end(text,ok)});
      this.reply(226,"Done.");
    });
  }
  async stor(p){
    if(!p)return this.reply(553,"Bad file name.");
    const store=this.srv.store;
    const login=await store.refresh(this.login);
    if(!login){this.reply(530,"This login was removed.");return this.socket.end()}
    const quota=await store.quota(login);
    if(!quota.active)return this.reply(552,"The storage plan is not active.");
    if(quota.available<=0)return this.reply(552,"Storage is full.");
    await this.withData(async(sock,signal)=>{
      const hash=crypto.createHash("sha256");let bytes=0,lastByteAt=Date.now();
      const meter=new Transform({highWaterMark:1024*1024,transform(c,_e,cb){
        bytes+=c.length;lastByteAt=Date.now();
        if(bytes>quota.available)return cb(Object.assign(new Error("Storage is full."),{code:"QUOTA"}));
        hash.update(c);cb(null,c);
      }});
      const up=store.beginUpload(login,p,meter);
      up.done.catch(()=>{});
      try{
        const [settled]=await Promise.all([pipeline(sock,meter,{signal}).then(()=>this.confirmComplete(lastByteAt,signal)),up.done]);
        if(!bytes)throw Object.assign(new Error("No data received."),{code:"EMPTY"});
        await settled();
        const file=await store.finishUpload(login,up,bytes,hash.digest("hex"));
        this.uploaded.set(p,file.id);
        console.log("FTP upload saved: "+bytes+" bytes, login "+login.id);
        this.reply(226,"Saved.");
      }catch(e){
        meter.destroy();
        await up.cancel();
        console.warn("FTP upload dropped after "+bytes+" bytes, login "+login.id+": "+(e?.message||e));
        if(e?.code==="QUOTA")return this.reply(552,"Storage is full.");
        this.reply(426,"Upload did not finish, please send it again.");
      }
    });
  }
}

function start(opts={}){
  const env=opts.env||process.env;
  const store=opts.store||createStore(env);
  const srv={store,sessions:new Set(),data:new DataPort(),tls:null,publicPort:Number(env.FTP_DATA_PUBLIC_PORT||0)};
  if(pem(env.FTP_TLS_CERT)&&pem(env.FTP_TLS_KEY))srv.tls=tls.createSecureContext({cert:pem(env.FTP_TLS_CERT),key:pem(env.FTP_TLS_KEY),minVersion:"TLSv1.2"});
  const publicHost=String(env.FTP_DATA_PUBLIC_HOST||"");
  if(!publicHost||!srv.publicPort)console.warn("FTP_DATA_PUBLIC_HOST / FTP_DATA_PUBLIC_PORT are missing: logins work, transfers will not.");
  let addr=null,addrAt=0;
  srv.publicAddress=async()=>{
    if(net.isIPv4(publicHost))return publicHost;
    if(addr&&Date.now()-addrAt<60000)return addr;
    try{addr=(await dns.lookup(publicHost,{family:4})).address;addrAt=Date.now()}catch(e){if(!addr)throw e}
    return addr;
  };
  const control=net.createServer({noDelay:true,keepAlive:true,keepAliveInitialDelay:30000},s=>{
    if(srv.sessions.size>=MAX_SESSIONS){s.on("error",()=>{});s.end("421 Too many devices connected.\r\n");return}
    srv.sessions.add(new Session(s,srv));
  });
  const data=net.createServer({noDelay:true,keepAlive:true,pauseOnConnect:true,allowHalfOpen:false},s=>srv.data.accept(s));
  const cp=Number(env.FTP_PORT||2121),dp=Number(env.FTP_DATA_PORT||2122);
  control.listen(cp,"::",()=>console.log("FTP gateway listening on port "+cp+(srv.tls?" (TLS available)":"")));
  data.listen(dp,"::",()=>console.log("FTP data port listening on "+dp));
  // On a redeploy, let files that are being sent finish first.
  process.once("SIGTERM",()=>{
    control.close();
    const tick=()=>{
      for(const s of srv.sessions)if(!s.transferring){s.reply(421,"Server restarting, please reconnect.");s.socket.end()}
      if(!srv.sessions.size)process.exit(0);
      setTimeout(tick,1000);
    };
    tick();
  });
  return {control,data,srv};
}
module.exports={start,resolvePath,DataPort};
