/* FBI Highlights photobook.
 *
 * A hard-cover photo book whose pages turn in 3D. Wide screens show a
 * two-page spread; phones show one page at a time. The book opens itself and
 * turns its pages while it is on screen, and the client can tap, swipe or use
 * the arrow keys. Each photo page has a button that opens the photo full size.
 *
 *   FBIPhotoBook.mount(container, {
 *     photos:[{id, src}],      // src: a ~1200px preview of the photo
 *     title, studio, logo,     // cover text and logo
 *     onOpen(i)                // open photos[i] full size
 *   })
 */
(function(){
  "use strict";
  var CSS = [
    ".pb-section{position:relative;padding:72px 20px 64px;background:radial-gradient(1200px 520px at 50% 0%,rgba(212,175,55,.09),transparent 70%),#0b0b0d;color:#f4f3ef;overflow:hidden}",
    ".pb-head{max-width:760px;margin:0 auto 34px;text-align:center}",
    ".pb-kicker{display:inline-flex;align-items:center;gap:8px;font:700 11px/1 Manrope,system-ui,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:#d8b75a}",
    ".pb-kicker:before,.pb-kicker:after{content:'';width:28px;height:1px;background:linear-gradient(90deg,transparent,#d8b75a)}",
    ".pb-kicker:after{transform:scaleX(-1)}",
    ".pb-title{margin:14px 0 8px;font:500 clamp(30px,4.4vw,48px)/1.08 Fraunces,Georgia,serif;letter-spacing:-.02em}",
    ".pb-sub{margin:0;color:#a9a6a0;font:500 14px/1.6 Manrope,system-ui,sans-serif}",
    ".pb-stage{position:relative;margin:0 auto;touch-action:pan-y;outline:none}",
    ".pb-viewport{position:relative;margin:0 auto;overflow:visible;perspective:2600px;perspective-origin:50% 40%}",
    ".pb-section.is-single .pb-viewport{overflow:hidden;border-radius:4px 10px 10px 4px}",
    ".pb-book{position:relative;transform-style:preserve-3d;transition:transform 1s cubic-bezier(.645,.045,.355,1)}",
    ".pb-shadow{position:absolute;left:6%;right:6%;bottom:-26px;height:40px;background:radial-gradient(closest-side,rgba(0,0,0,.65),transparent);filter:blur(6px);pointer-events:none;transition:left 1s,right 1s}",
    ".pb-leaf{position:absolute;top:0;left:50%;width:50%;height:100%;transform-origin:0 50%;transform-style:preserve-3d;transition:transform 1.15s cubic-bezier(.645,.045,.355,1);cursor:pointer}",
    ".pb-leaf.is-turned{transform:rotateY(-180deg)}",
    ".pb-face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;overflow:hidden;background:#f5f0e6}",
    ".pb-face.back{transform:rotateY(180deg)}",
    /* paper depth: darker toward the spine */
    ".pb-face:after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,rgba(0,0,0,.22),rgba(0,0,0,.05) 7%,transparent 16%,transparent 94%,rgba(255,255,255,.08))}",
    ".pb-face.back:after{background:linear-gradient(270deg,rgba(0,0,0,.22),rgba(0,0,0,.05) 7%,transparent 16%,transparent 94%,rgba(255,255,255,.08))}",
    ".pb-face.front{border-radius:0 6px 6px 0}.pb-face.back{border-radius:6px 0 0 6px}",
    /* photo pages */
    /* The whole photo is always shown, never cropped. Pages take the shape of
       most of the photos, so those fill the page up to a thin paper border;
       a photo of the other orientation sits whole in the middle of its page. */
    ".pb-photo{position:absolute;left:3.2%;right:3.2%;top:3.6%;bottom:6.4%;display:flex;align-items:center;justify-content:center}",
    ".pb-photo img{display:block;width:auto;height:auto;max-width:100%;max-height:100%;object-fit:contain;box-shadow:0 1px 2px rgba(0,0,0,.18),0 6px 18px rgba(0,0,0,.14);opacity:0;transition:opacity .5s}",
    ".pb-photo img.is-loaded{opacity:1}",
    ".pb-folio{position:absolute;left:0;right:0;bottom:1.9%;text-align:center;font:500 9px/1 Fraunces,Georgia,serif;letter-spacing:.18em;color:#9a917f;text-transform:uppercase}",
    ".pb-expand{position:absolute;right:10px;top:10px;width:34px;height:34px;border-radius:50%;border:0;display:grid;place-items:center;background:rgba(20,18,14,.55);color:#fff;cursor:zoom-in;opacity:0;transform:scale(.9);transition:opacity .2s,transform .2s;backdrop-filter:blur(6px);z-index:2}",
    ".pb-face:hover .pb-expand,.pb-section.is-single .pb-expand{opacity:1;transform:none}",
    ".pb-expand svg{width:16px;height:16px}",
    /* hard covers */
    ".pb-cover{background:radial-gradient(120% 90% at 30% 20%,#2a2219,#16120d 60%,#0f0c08);color:#e8cf86;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:9% 10%}",
    ".pb-cover:before{content:'';position:absolute;inset:5%;border:1px solid rgba(232,207,134,.45);border-radius:3px;box-shadow:inset 0 0 0 4px rgba(232,207,134,.07);pointer-events:none}",
    ".pb-cover:after{background:linear-gradient(90deg,rgba(0,0,0,.55),rgba(255,255,255,.06) 3%,transparent 9%,transparent 96%,rgba(255,255,255,.05))!important}",
    ".pb-cover .pb-window{height:44%;max-width:70%;aspect-ratio:3/2;margin:4% 0 5%;padding:5px;background:#0c0a07;box-shadow:inset 0 2px 6px rgba(0,0,0,.8),0 1px 0 rgba(255,255,255,.08);border-radius:2px}",
    ".pb-cover .pb-window img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .6s}.pb-cover .pb-window img.is-loaded{opacity:1}",
    ".pb-cover small{font:700 clamp(8px,1vw,10px)/1 Manrope,system-ui,sans-serif;letter-spacing:.32em;text-transform:uppercase;color:rgba(232,207,134,.75)}",
    ".pb-cover h3{margin:0 0 8px;font:500 clamp(18px,2.6vw,30px)/1.12 Fraunces,Georgia,serif;letter-spacing:-.01em;background:linear-gradient(180deg,#f7e6ad,#c9a24a 55%,#f0d892);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 1px 0 rgba(0,0,0,.25)}",
    ".pb-cover p{margin:0;font:600 clamp(9px,1.1vw,12px)/1.4 Manrope,system-ui,sans-serif;letter-spacing:.08em;color:rgba(232,207,134,.8)}",
    ".pb-cover .pb-tap{position:absolute;bottom:8%;left:0;right:0;font:600 10px/1 Manrope,system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:rgba(232,207,134,.55);animation:pbPulse 2.4s ease-in-out infinite}",
    ".pb-back-cover{background:radial-gradient(120% 90% at 70% 20%,#2a2219,#16120d 60%,#0f0c08);display:grid;place-items:center}",
    ".pb-back-cover:after{background:linear-gradient(270deg,rgba(0,0,0,.55),rgba(255,255,255,.06) 3%,transparent 9%)!important}",
    ".pb-back-cover img{width:34%;max-height:18%;object-fit:contain;opacity:.75;filter:sepia(1) saturate(2.2) hue-rotate(-8deg) brightness(.95)}",
    ".pb-endpaper{background:radial-gradient(circle at 20% 30%,rgba(212,175,55,.08),transparent 40%),radial-gradient(circle at 80% 70%,rgba(212,175,55,.06),transparent 45%),#1a1611;color:#d9c48a;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12%}",
    ".pb-endpaper img{max-width:46%;max-height:16%;object-fit:contain;margin-bottom:9%}",
    ".pb-endpaper small{font:700 9px/1 Manrope,system-ui,sans-serif;letter-spacing:.3em;text-transform:uppercase;opacity:.7}",
    ".pb-endpaper b{display:block;margin-top:10px;font:500 clamp(14px,1.8vw,20px)/1.25 Fraunces,Georgia,serif;color:#efdca4}",
    ".pb-closing{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:14%;color:#4a4235}",
    ".pb-closing i{font:italic 500 clamp(16px,2vw,24px)/1.35 Fraunces,Georgia,serif;color:#2c261d}",
    ".pb-closing span{margin-top:14px;font:700 9px/1 Manrope,system-ui,sans-serif;letter-spacing:.28em;text-transform:uppercase;color:#a0937a}",
    ".pb-blank{background:#f5f0e6}",
    /* controls */
    ".pb-controls{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:44px}",
    ".pb-btn{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.04);color:#f4f3ef;display:grid;place-items:center;cursor:pointer;transition:background .2s,border-color .2s,transform .12s,opacity .2s}",
    ".pb-btn:hover{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.3)}.pb-btn:active{transform:scale(.93)}",
    ".pb-btn:disabled{opacity:.3;cursor:default}",
    ".pb-btn svg{width:18px;height:18px}",
    ".pb-btn.play{width:52px;height:52px;background:linear-gradient(135deg,#f4d56d,#c7a53d);color:#16130c;border:0}",
    ".pb-count{min-width:92px;text-align:center;font:600 12px/1 Manrope,system-ui,sans-serif;letter-spacing:.12em;color:#a9a6a0;font-variant-numeric:tabular-nums}",
    ".pb-progress{max-width:280px;height:2px;margin:18px auto 0;background:rgba(255,255,255,.1);border-radius:2px;overflow:hidden}",
    ".pb-progress i{display:block;height:100%;width:0;background:linear-gradient(90deg,#c7a53d,#f4d56d);transition:width .6s ease}",
    "@keyframes pbPulse{0%,100%{opacity:.35}50%{opacity:.9}}",
    "@media(prefers-reduced-motion:reduce){.pb-leaf,.pb-book{transition-duration:.01s}.pb-cover .pb-tap{animation:none}}"
  ].join("\n");

  var ICON = {
    prev:'<path d="M14.5 6 8.5 12l6 6"/>', next:'<path d="m9.5 6 6 6-6 6"/>',
    play:'<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', pause:'<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    expand:'<path d="M4.5 9.5v-5h5m5 0h5v5m0 5v5h-5m-5 0h-5v-5"/>'
  };
  function icon(n){return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+ICON[n]+'</svg>'}
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}

  function injectCss(){
    if(document.getElementById("fbi-photobook-css"))return;
    var st=document.createElement("style");st.id="fbi-photobook-css";st.textContent=CSS;document.head.appendChild(st);
  }

  function mount(container,opts){
    opts=opts||{};
    var photos=(opts.photos||[]).filter(function(p){return p&&p.src});
    if(!container||photos.length<2)return null;
    injectCss();
    var reduced=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    container.classList.add("pb-section");
    container.innerHTML=
      '<div class="pb-head"><div class="pb-kicker">Highlights</div>'+
      '<h2 class="pb-title">'+esc(opts.heading||"The story, page by page")+'</h2>'+
      '<p class="pb-sub">'+esc(opts.subheading||"Turn the pages, or sit back and let the book play.")+'</p></div>'+
      '<div class="pb-stage" tabindex="0" aria-roledescription="photo book" aria-label="Highlights photo book. Use the left and right arrow keys to turn pages.">'+
        '<div class="pb-viewport"><div class="pb-book"></div></div><div class="pb-shadow"></div></div>'+
      '<div class="pb-controls">'+
        '<button type="button" class="pb-btn" data-pb="prev" aria-label="Previous page">'+icon("prev")+'</button>'+
        '<span class="pb-count" aria-live="polite"></span>'+
        '<button type="button" class="pb-btn play" data-pb="play" aria-label="Pause">'+icon("pause")+'</button>'+
        '<span class="pb-count pb-count-r" aria-hidden="true"></span>'+
        '<button type="button" class="pb-btn" data-pb="next" aria-label="Next page">'+icon("next")+'</button>'+
      '</div><div class="pb-progress"><i></i></div>';

    var stage=container.querySelector(".pb-stage"),viewport=container.querySelector(".pb-viewport"),book=container.querySelector(".pb-book");
    var shadow=container.querySelector(".pb-shadow"),countEl=container.querySelector(".pb-count"),countR=container.querySelector(".pb-count-r");
    var btnPrev=container.querySelector('[data-pb="prev"]'),btnNext=container.querySelector('[data-pb="next"]'),btnPlay=container.querySelector('[data-pb="play"]');
    var bar=container.querySelector(".pb-progress i");
    countR.style.display="none";

    var title=opts.title||"Highlights",studio=opts.studio||"",logo=opts.logo||"";

    // ---- page content ---------------------------------------------------
    function photoPage(i){
      var p=photos[i];
      return {kind:"photo",index:i,html:
        '<div class="pb-photo"><img data-src="'+esc(p.src)+'" alt="Highlight '+(i+1)+'" draggable="false"></div>'+
        '<button type="button" class="pb-expand" data-open="'+i+'" aria-label="View photo '+(i+1)+' full size" title="View full size">'+icon("expand")+'</button>'+
        '<div class="pb-folio">'+(i+1)+'</div>'};
    }
    var coverHtml='<small>Highlights</small><div class="pb-window"><img data-src="'+esc(photos[0].src)+'" alt=""></div>'+
      '<h3>'+esc(title)+'</h3>'+(studio?'<p>'+esc(studio)+'</p>':'')+'<div class="pb-tap">Tap to open</div>';
    var pagesSpread=function(){
      var pages=[{kind:"cover",cls:"pb-cover",html:coverHtml},
        {kind:"endpaper",cls:"pb-endpaper",html:(logo?'<img src="'+esc(logo)+'" alt="">':'')+'<small>Presented by</small><b>'+esc(studio||"Your photographer")+'</b>'}];
      photos.forEach(function(_,i){pages.push(photoPage(i))});
      pages.push({kind:"closing",cls:"pb-closing",html:'<i>Thank you for letting us tell your story.</i><span>'+esc(studio||"The end")+'</span>'});
      if(pages.length%2===0)pages.push({kind:"blank",cls:"pb-blank",html:""});
      pages.push({kind:"back",cls:"pb-back-cover",html:logo?'<img src="'+esc(logo)+'" alt="">':""});
      return pages;
    };

    var mode="",leaves=[],pos=0,pw=0,ph=0;
    // Most event photos are 3:2 landscape. The real shape is measured from
    // the first few photos and the book reshapes once it is known.
    var photoRatio=Number(opts.ratio)||1.5;
    (function probe(){
      var sample=photos.slice(0,7),ratios=[],left=sample.length;
      sample.forEach(function(p){
        var im=new Image();
        im.onload=function(){if(im.naturalWidth&&im.naturalHeight)ratios.push(im.naturalWidth/im.naturalHeight);done()};
        im.onerror=done;im.src=p.src;
      });
      function done(){
        if(--left>0||!ratios.length)return;
        ratios.sort(function(a,b){return a-b});
        var r=Math.max(.6,Math.min(1.8,ratios[Math.floor(ratios.length/2)]));
        if(Math.abs(r-photoRatio)/photoRatio>.04){photoRatio=r;layout();render(true)}
      }
    })();

    function build(){
      var pages=pagesSpread(),single=mode==="single";
      // Spread: each leaf carries two pages (front = right page, back = the
      // next left page). Single: one page per leaf; its back is plain paper,
      // turned leaves slide out of the visible window.
      var sheets=[];
      if(single){
        pages.forEach(function(p){if(p.kind!=="blank"&&p.kind!=="endpaper")sheets.push([p,{kind:"paper",cls:"pb-blank",html:""}])});
      }else{
        for(var i=0;i<pages.length;i+=2)sheets.push([pages[i],pages[i+1]]);
      }
      book.innerHTML=sheets.map(function(s,i){
        return '<div class="pb-leaf" data-leaf="'+i+'">'+
          '<div class="pb-face front '+(s[0].cls||"")+'">'+s[0].html+'</div>'+
          '<div class="pb-face back '+(s[1].cls||"")+'">'+s[1].html+'</div></div>';
      }).join("");
      leaves=Array.prototype.slice.call(book.querySelectorAll(".pb-leaf"));
      leaves.forEach(function(leaf){
        leaf.querySelectorAll(".pb-photo img").forEach(function(img){
          img.addEventListener("load",function(){img.classList.add("is-loaded")});
        });
        leaf.querySelectorAll(".pb-window img").forEach(function(img){img.addEventListener("load",function(){img.classList.add("is-loaded")})});
      });
      pos=Math.min(pos,leaves.length);
      layout();render(true);
    }

    function layout(){
      var avail=Math.max(260,container.clientWidth-40);
      var maxH=Math.min(640,Math.max(320,window.innerHeight*.72));
      var nextMode=avail<720?"single":"spread";
      // Page shape follows the photos (see .pb-photo margins): a 3:2 shoot
      // gets landscape pages the photos fill almost to the edge.
      var ratio=photoRatio*(1-.10)/(1-.064);// page width / height
      if(nextMode==="single"){pw=Math.min(avail,maxH*ratio,560);ph=pw/ratio}
      else{pw=Math.min(avail/2,maxH*ratio);ph=pw/ratio}
      pw=Math.round(pw);ph=Math.round(ph);
      if(nextMode!==mode){mode=nextMode;container.classList.toggle("is-single",mode==="single");return build()}
      stage.style.width=(mode==="single"?pw:pw*2)+"px";stage.style.height=ph+"px";
      viewport.style.width=(mode==="single"?pw:pw*2)+"px";viewport.style.height=ph+"px";
      book.style.width=pw*2+"px";book.style.height=ph+"px";
      book.style.marginLeft=mode==="single"?(-pw)+"px":"0";
    }

    function zFor(i,p){return i<p?i+1:leaves.length*2-i}
    function render(instant){
      leaves.forEach(function(leaf,i){
        var turned=i<pos;
        if(instant)leaf.style.transition="none";
        leaf.classList.toggle("is-turned",turned);
        if(!leaf.dataset.flipping)leaf.style.zIndex=zFor(i,pos);
        if(instant){void leaf.offsetWidth;leaf.style.transition=""}
      });
      // A closed book sits centred on its cover; once open, centred on the spread.
      if(mode==="spread"){
        var shift=pos===0?-pw/2:pos>=leaves.length?pw/2:0;
        book.style.transform="translateX("+shift+"px)";
        shadow.style.left=pos===0||pos>=leaves.length?"30%":"6%";shadow.style.right=shadow.style.left;
      }else{book.style.transform="";shadow.style.left=shadow.style.right="10%"}
      loadNear();
      var total=leaves.length;
      var shown=photoRange();
      countEl.textContent=pos===0?"COVER":pos>=total?"THE END":shown;
      btnPrev.disabled=pos===0;btnNext.disabled=false;
      bar.style.width=(pos/total*100)+"%";
    }
    function photoRange(){
      var idx=[];
      var cand=mode==="single"?[leaves[pos]&&leaves[pos].querySelector(".front [data-open]")]
        :[leaves[pos-1]&&leaves[pos-1].querySelector(".back [data-open]"),leaves[pos]&&leaves[pos].querySelector(".front [data-open]")];
      cand.forEach(function(b){if(b)idx.push(Number(b.dataset.open)+1)});
      if(!idx.length)return "";
      return (idx.length===2?idx[0]+"–"+idx[1]:idx[0])+" / "+photos.length;
    }
    function loadNear(){
      for(var i=Math.max(0,pos-2);i<Math.min(leaves.length,pos+3);i++){
        leaves[i].querySelectorAll("img[data-src]").forEach(function(img){img.src=img.getAttribute("data-src");img.removeAttribute("data-src")});
      }
    }
    function flipTo(target){
      target=Math.max(0,Math.min(leaves.length,target));
      if(target===pos)return;
      var dir=target>pos?1:-1,leaf=leaves[dir>0?pos:pos-1];
      if(leaf){
        // Keep the turning leaf above everything until it lands.
        leaf.dataset.flipping="1";leaf.style.zIndex=leaves.length*3;
        clearTimeout(leaf._t);leaf._t=setTimeout(function(){delete leaf.dataset.flipping;leaf.style.zIndex=zFor(leaves.indexOf(leaf),pos)},1200);
      }
      pos+=dir;render(false);
      if(pos!==target)setTimeout(function(){flipTo(target)},140);
    }
    function next(){if(pos>=leaves.length)return flipTo(0);flipTo(pos+1)}
    function prev(){flipTo(pos-1)}

    // ---- autoplay ---------------------------------------------------------
    var playing=!reduced,timer=0,inView=false,idleUntil=0;
    function setPlayIcon(){btnPlay.innerHTML=icon(playing?"pause":"play");btnPlay.setAttribute("aria-label",playing?"Pause":"Play")}
    function schedule(){
      clearTimeout(timer);
      if(!playing||!inView||document.hidden)return;
      var wait=Math.max(pos===0?1600:pos>=leaves.length?4200:3400,idleUntil-Date.now());
      timer=setTimeout(function(){if(playing&&inView&&!document.hidden)next();schedule()},wait);
    }
    function userAct(){idleUntil=Date.now()+9000;schedule()}
    setPlayIcon();
    btnPlay.onclick=function(){playing=!playing;setPlayIcon();if(playing){idleUntil=0;next()}schedule()};
    btnNext.onclick=function(){next();userAct()};
    btnPrev.onclick=function(){prev();userAct()};

    book.addEventListener("click",function(e){
      var open=e.target.closest("[data-open]");
      if(open){e.stopPropagation();if(opts.onOpen)opts.onOpen(Number(open.dataset.open));userAct();return}
      var r=stage.getBoundingClientRect();
      var leftSide=mode==="spread"?e.clientX<r.left+r.width/2:e.clientX<r.left+r.width*.3;
      if(leftSide&&pos>0)prev();else next();
      userAct();
    });
    stage.addEventListener("keydown",function(e){
      if(e.key==="ArrowRight"){next();userAct();e.preventDefault()}
      if(e.key==="ArrowLeft"){prev();userAct();e.preventDefault()}
    });
    var sx=0,sy=0;
    stage.addEventListener("touchstart",function(e){var t=e.touches[0];sx=t.clientX;sy=t.clientY},{passive:true});
    stage.addEventListener("touchend",function(e){
      var t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2){(dx<0?next:prev)();userAct();stage._swiped=Date.now()}
    },{passive:true});
    // A swipe also fires a click; ignore that click.
    book.addEventListener("click",function(e){if(stage._swiped&&Date.now()-stage._swiped<400){e.stopImmediatePropagation()}},true);

    if("IntersectionObserver" in window){
      new IntersectionObserver(function(entries){
        entries.forEach(function(en){inView=en.isIntersecting&&en.intersectionRatio>=.45;schedule()});
      },{threshold:[0,.45,.8]}).observe(stage);
    }else{inView=true;schedule()}
    document.addEventListener("visibilitychange",schedule);

    var rt=0;
    window.addEventListener("resize",function(){clearTimeout(rt);rt=setTimeout(function(){layout();render(true)},120)});
    layout();if(!leaves.length)build();
    return {next:next,prev:prev,flipTo:flipTo};
  }

  window.FBIPhotoBook={mount:mount};
})();
