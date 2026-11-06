process.on('message',message=>{if(message==='stop'){process.emit('SIGTERM');if(process.connected)process.disconnect();}});
