import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./public/',import.meta.url)).replace(/[\\/]$/,'');
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8'};
createServer(async(req,res)=>{
res.setHeader('X-Content-Type-Options','nosniff');
res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
res.setHeader('Referrer-Policy','no-referrer');
if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}
try{const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
let file=resolve(root,'.'+path);
if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403);res.end();return}
if((await stat(file)).isDirectory()){if(!path.endsWith('/')){res.writeHead(308,{Location:path+'/'});res.end();return}file=resolve(file,'index.html')}
const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'});res.end(req.method==='HEAD'?undefined:data)
}catch{res.writeHead(404);res.end('Not found')}
}).listen(8080,'127.0.0.1',()=>console.log('http://localhost:8080'));
