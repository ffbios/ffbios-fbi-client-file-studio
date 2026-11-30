// FBI Live: notifications for viewers who tapped "Notify me when FBI Live is
// trending" on a watch page. Push + click only; no caching (the main
// FBI Live service worker handles that).
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  let p={};try{p=event.data?event.data.json():{}}catch{}
  const title=String(p.title||"FBI Live is trending").slice(0,120);
  event.waitUntil(self.registration.showNotification(title,{
    body:String(p.body||"Tap to watch now.").slice(0,240),
    icon:String(p.icon||"/official-logo.png"),badge:"/official-logo.png",
    tag:String(p.tag||"fbi-live-trending").slice(0,128),renotify:false,
    data:{url:String(p.url||"/")}
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  let dest=new URL(String(event.notification.data&&event.notification.data.url||"/"),self.location.origin);
  if(dest.origin!==self.location.origin)dest=new URL("/",self.location.origin);
  event.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const c of all){if(c.url.startsWith(self.location.origin)&&typeof c.navigate==="function"){await c.navigate(dest.href).catch(()=>{});return c.focus();}}
    return self.clients.openWindow(dest.href);
  })());
});
