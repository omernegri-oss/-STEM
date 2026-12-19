import fs from 'node:fs';
import {spawn} from 'node:child_process';
import path from 'node:path';
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(path.dirname(fileURLToPath(import.meta.url)));
const dir=path.resolve('private'), root=path.resolve('dist');
fs.mkdirSync(dir,{recursive:true});
const key=path.join(dir,'owner.txt');
if(!fs.existsSync(key))fs.writeFileSync(key,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
process.env.ADMIN_KEY=fs.readFileSync(key,'utf8').trim();
process.env.SESSION_SECRET=process.env.ADMIN_KEY;
process.env.MARKET_DATA=path.join(dir,'counts.json');
process.env.BLOB_READ_WRITE_TOKEN='local';
const {default:api}=await import('./tools/parkside-local/t.js');
const host='127.0.0.1',port=18224,base='http://'+host+':'+port;
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.jpg':'image/jpeg'};
http.createServer(async(req,res)=>{
 try{
 const u=new URL(req.url,base);
 if(req.headers.host!==host+':'+port || (req.headers.origin && req.headers.origin!==base)){res.writeHead(403);res.end();return}
 if(u.pathname==='/admin'||u.pathname==='/api/t'){
 req.query=Object.fromEntries(u.searchParams);
 if(u.pathname==='/admin')req.query.r='page';
 let body='';req.setEncoding('utf8');
 for await(const chunk of req){body+=chunk;if(body.length>65536){res.writeHead(413);res.end();return}}
 req.body=body;
 res.status=c=>{res.statusCode=c;return res};
 res.json=o=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(o))};
 return await api(req,res)
 }
 const file=path.resolve(root,'.'+decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname));
 if(!file.startsWith(root+path.sep)||!mime[path.extname(file)]||!fs.existsSync(file)){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',mime[path.extname(file)]);
 res.setHeader('Cache-Control','no-store');
 if(file===path.join(root,'index.html'))return res.end(fs.readFileSync(file,'utf8').replace('<head>',"<head><script>window.ST_STATS_URL=location.origin+'/api/t';window.ST_NO_ONLINE=true;</script>"));
 res.end(fs.readFileSync(file))
 }catch{res.writeHead(400);res.end()}
}).listen(port,host,()=>{ if(process.argv.includes('--open')) spawn('explorer.exe',[base],{windowsHide:true});console.log('Build 24   '+base+'   Owner: '+base+'/admin   First login key: private/owner.txt')});
