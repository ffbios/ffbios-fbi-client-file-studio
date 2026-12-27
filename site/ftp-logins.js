// "FTP / Camera" button and panel on a project page. Loaded by portal.html and
// uses its helpers: $, esc, api, toastPortal and current.
(function(){
  let projectId=null;
  const button=document.createElement("button");
  button.id="ftpBtn";button.className="btn";button.textContent="FTP / Camera";button.style.display="none";
  $("#deleteBtn").before(button);
  $("#shareModal").insertAdjacentHTML("beforebegin",
    '<div id="ftpModal" class="modal"><div class="modal-card" role="dialog" aria-labelledby="ftpTitle"><div class="modalhead"><h3 id="ftpTitle">FTP / Camera uploads</h3><div class="grow"></div><button id="closeFtp" class="btn">Close</button></div>'+
    '<div class="modalbody" style="font-size:13px;line-height:1.5;overflow:auto"><p style="margin-top:0;color:var(--muted)">Give each camera or device its own login. Its files land in this project, in a new folder for each day, such as “EOS R 2026-12-27”. Each file name also gets the device name, date and time.</p>'+
    '<form id="ftpForm" class="sharebox"><input id="ftpLabel" maxlength="60" aria-label="Camera or device name" placeholder="Camera name, e.g. Sony A7 IV"><button id="ftpAdd" class="btn primary">Create login</button></form>'+
    '<div id="ftpNew" aria-live="polite"></div><div id="ftpList" style="margin-top:14px"></div></div></div></div>');
  const base=()=>"/api/portal/projects/"+encodeURIComponent(projectId)+"/ftp";

  function status(x){
    const n=Number(x.files_received||0);
    if(x.last_upload_at)return n+" file"+(n===1?"":"s")+", last one "+new Date(x.last_upload_at).toLocaleString();
    return x.last_login_at?"Connected, no files yet":"Not used yet";
  }
  async function load(){
    const id=projectId,box=$("#ftpList");
    try{
      const d=await api(base());
      if(id!==projectId)return;
      $("#ftpForm").style.display=d.server?"flex":"none";
      const rows=(d.logins||[]).map(function(x){
        return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--border)"><div style="min-width:0;overflow-wrap:anywhere"><b>'+esc(x.label)+'</b><span style="display:block;color:var(--muted)">'+esc(x.username)+'</span><span style="display:block;color:var(--muted)">'+esc(status(x))+'</span></div><button class="btn danger" data-ftp-remove="'+esc(x.id)+'" data-label="'+esc(x.label)+'">Remove</button></div>';
      }).join("");
      box.innerHTML=(d.server?"":"<p>The FTP server is not switched on yet.</p>")+(rows||(d.server?'<p style="color:var(--muted)">No FTP logins yet.</p>':""));
      box.querySelectorAll("[data-ftp-remove]").forEach(function(b){b.onclick=async function(){
        if(!confirm("Remove the FTP login for “"+b.dataset.label+"”? The device can no longer upload. Files already sent stay in the project."))return;
        try{await api(base()+"/"+encodeURIComponent(b.dataset.ftpRemove),{method:"DELETE"});$("#ftpNew").innerHTML="";load()}
        catch(e){toastPortal(e.message||"Could not remove the FTP login.")}
      }});
    }catch(e){if(id===projectId)box.textContent=e.message||"Could not load the FTP logins."}
  }
  function showNew(d){
    const rows=[["Server",d.server.host],["Port",d.server.port],["Username",d.login.username],["Password",d.password],["Passive mode","On"],["Folder","/"]];
    $("#ftpNew").innerHTML='<div style="margin-top:14px;padding:14px;border:1px solid var(--border);border-radius:12px"><b>Enter these on '+esc(d.login.label)+'</b><dl style="display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:10px 0">'+
      rows.map(function(r){return '<dt style="color:var(--muted)">'+r[0]+'</dt><dd style="margin:0;font-family:ui-monospace,Consolas,monospace;font-size:14px;overflow-wrap:anywhere;user-select:all">'+esc(r[1])+'</dd>'}).join("")+
      '</dl><p style="margin:0 0 10px">The password is shown only once. Save it now.</p><button type="button" id="ftpCopy" class="btn">Copy settings</button></div>';
    $("#ftpCopy").onclick=async function(){
      try{await navigator.clipboard.writeText(rows.map(function(r){return r[0]+": "+r[1]}).join("\n"));toastPortal("FTP settings copied.")}
      catch(e){toastPortal("Could not copy. Select the text instead.")}
    };
  }

  button.onclick=function(){
    if(!current)return;
    projectId=current.id;$("#ftpNew").innerHTML="";$("#ftpLabel").value="";$("#ftpList").textContent="Loading…";
    $("#ftpModal").classList.add("show");load();
  };
  $("#closeFtp").onclick=function(){$("#ftpModal").classList.remove("show");$("#ftpNew").innerHTML=""};
  $("#ftpForm").onsubmit=async function(ev){
    ev.preventDefault();
    const label=$("#ftpLabel").value.trim(),add=$("#ftpAdd");
    if(!label){$("#ftpLabel").focus();return}
    add.disabled=true;
    try{
      showNew(await api(base(),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:label})}));
      $("#ftpLabel").value="";load();
    }catch(e){toastPortal(e.message||"Could not create the FTP login.")}
    finally{add.disabled=false}
  };
  // portal.html calls this each time it draws a project.
  window.syncFtpButton=function(){button.style.display=current&&current.can_manage?"inline-flex":"none"};
  window.syncFtpButton();
})();
