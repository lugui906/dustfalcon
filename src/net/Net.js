// 尘隼行动 — WebSocket 联机封装
export class Net {
constructor(){this.ws=null;this.handlers=new Map();this.rtt=0;this.clockOffset=0;this.connected=false;this.pingTimer=null;}
on(type,fn){if(!this.handlers.has(type))this.handlers.set(type,[]);this.handlers.get(type).push(fn);return this;}
emit(type,data){const l=this.handlers.get(type);if(l)for(const fn of l)fn(data);}
connect(){return new Promise((resolve,reject)=>{const url=(location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws';let ws;
try{ws=new WebSocket(url);}catch(e){reject(e);return;}this.ws=ws;
ws.onopen=()=>{this.connected=true;this.emit('open');this.ping();this.pingTimer=setInterval(()=>this.ping(),2000);resolve();};
ws.onmessage=(ev)=>{let m;try{m=JSON.parse(ev.data);}catch{return;}if(m.type==='pong'){this.rtt=Math.max(0,Math.round(performance.now()-m.t));this.clockOffset=m.serverTime-(performance.now()+this.rtt/2);this.emit('pong',m);return;}this.emit(m.type,m);};
ws.onclose=()=>{this.connected=false;clearInterval(this.pingTimer);this.emit('close');};
ws.onerror=()=>{if(this.ws===ws&&!this.connected)reject(new Error('无法连接服务器'));};});}
ping(){if(this.connected)this.send({type:'ping',t:performance.now()});}
send(o){if(this.ws&&this.ws.readyState===1){this.ws.send(JSON.stringify(o));return true;}return false;}
join(action,name,code){this.send({type:'join',action,name,code});}
leave(){this.send({type:'leave'});}
serverNow(){return performance.now()+this.clockOffset;}
}
