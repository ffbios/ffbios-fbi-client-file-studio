"use strict";
const net=require("node:net");

// Forwards each connection to the gateway's data port. A broken connection on
// one side is passed on as a reset, never as a normal end: FTP treats a normal
// end as "file complete", so a dropped camera must not look like a finished file.
function start(opts={}){
  const listenPort=Number(opts.port||process.env.RELAY_PORT||2122);
  const host=opts.targetHost||process.env.RELAY_TARGET_HOST;
  const port=Number(opts.targetPort||process.env.RELAY_TARGET_PORT||2122);
  if(!host)throw new Error("RELAY_TARGET_HOST is missing");
  const server=net.createServer({allowHalfOpen:true,noDelay:true,keepAlive:true},client=>{
    const upstream=net.connect({host,port,allowHalfOpen:true,noDelay:true,keepAlive:true});
    const reset=()=>{client.resetAndDestroy();upstream.resetAndDestroy()};
    client.on("error",reset);upstream.on("error",reset);
    client.on("close",bad=>{if(bad||!client.readableEnded)upstream.resetAndDestroy()});
    upstream.on("close",bad=>{if(bad||!upstream.readableEnded)client.resetAndDestroy()});
    client.pipe(upstream);upstream.pipe(client);
  });
  server.listen(listenPort,"::",()=>console.log("FTP data relay listening on port "+listenPort));
  return server;
}
module.exports={start};
