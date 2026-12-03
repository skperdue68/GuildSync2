import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createSystemLogger,systemLogSettings,installConsoleCapture} from './system-log-core.js';

const root=fileURLToPath(new URL('../',import.meta.url));
let logger;
export function getSystemLogger(){
 if(!logger){let version='';try{version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;}catch{}
  logger=createSystemLogger({service:'discord-bot',version,settings:systemLogSettings(process.env,root)});
 }
 return logger;
}
export function Log(message,...details){getSystemLogger().info(message,...details);}
for(const level of ['trace','debug','info','warn','error','fatal'])Log[level]=(message,...details)=>getSystemLogger()[level](message,...details);
export function captureSystemConsole(){return installConsoleCapture(getSystemLogger());}
export function configureSystemLogger(settings){return getSystemLogger().updateSettings(settings);}
