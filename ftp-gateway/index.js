"use strict";
// One image, two roles. Railway gives each service a single public TCP port and
// FTP needs two (commands and file data), so the second port lives on a tiny
// relay service that forwards to this gateway over the private network.
if(String(process.env.FTP_ROLE||"").toLowerCase()==="relay")require("./relay").start();
else require("./gateway").start();
