// FBI Live: "Trending live now" card. Shows one of the most-liked live
// streams (picked at random, weighted by likes) on FBI pages. Never shows the
// stream the viewer is already watching; each stream at most once per visit.
(function(){
  if(window.__fbiTrending)return;window.__fbiTrending=true;
  var current=String(window.FBI_WATCH_TOKEN||"");
  function seen(t){try{return sessionStorage.getItem("fbiTrendSeen:"+t)==="1"}catch(e){return false}}
  function markSeen(t){try{sessionStorage.setItem("fbiTrendSeen:"+t,"1")}catch(e){}}
  function fmt(n){n=Number(n)||0;return n>=1e6?(n/1e6).toFixed(n<1e7?1:0).replace(/\.0$/,"")+"M":n>=1e3?(n/1e3).toFixed(n<1e4?1:0).replace(/\.0$/,"")+"K":String(n)}
  function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]})}
  var css=document.createElement("style");
  css.textContent=".fbi-trend{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9000;display:flex;gap:10px;align-items:center;max-width:min(360px,calc(100vw - 24px));padding:10px 12px;border-radius:16px;background:rgba(16,16,18,.94);border:1px solid rgba(232,196,72,.45);box-shadow:0 18px 50px rgba(0,0,0,.5);color:#f6f6f7;font:13px/1.3 Inter,system-ui,sans-serif;text-decoration:none;animation:fbiTrendIn .35s ease-out both}.fbi-trend b{display:block;font-size:14px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:230px}.fbi-trend small{color:#c9c9d0}.fbi-trend .fire{font-size:26px}.fbi-trend .go{margin-left:auto;padding:7px 10px;border-radius:10px;background:#e8c448;color:#111;font-weight:800;font-size:12px;white-space:nowrap}.fbi-trend .x{position:absolute;top:-8px;right:-8px;width:24px;height:24px;border-radius:50%;border:1px solid #444;background:#1b1b1f;color:#ddd;font-size:13px;line-height:22px;text-align:center;cursor:pointer;padding:0}@keyframes fbiTrendIn{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}";
  document.head.appendChild(css);
  var card=null,hideTimer=0;
  function show(s){
    if(card)card.remove();
    card=document.createElement("a");card.className="fbi-trend";card.href="/watch/"+encodeURIComponent(s.token);
    card.innerHTML='<span class="fire">🔥</span><span><small>Trending live now</small><b>'+esc(s.title)+'</b><small>❤ '+fmt(s.likes)+' likes · '+fmt(s.viewers)+' watching</small></span><span class="go">Watch</span><button type="button" class="x" aria-label="Close">×</button>';
    card.querySelector(".x").addEventListener("click",function(e){e.preventDefault();e.stopPropagation();card.remove();card=null;});
    document.body.appendChild(card);markSeen(s.token);
    clearTimeout(hideTimer);hideTimer=setTimeout(function(){if(card){card.remove();card=null}},20000);
  }
  function check(){
    fetch("/api/public/live/trending",{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).then(function(d){
      var list=((d&&d.streams)||[]).filter(function(s){return s.token!==current&&!seen(s.token)});
      if(!list.length)return;
      var total=list.reduce(function(a,s){return a+Math.max(1,s.likes)},0),pick=Math.random()*total;
      for(var i=0;i<list.length;i++){pick-=Math.max(1,list[i].likes);if(pick<=0){show(list[i]);return}}
      show(list[list.length-1]);
    }).catch(function(){});
  }
  setTimeout(check,8000);setInterval(check,90000);
})();
