import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
export class BlobNotFoundError extends Error {}
export async function head(path) {
 if(!process.env.MARKET_DATA || !existsSync(process.env.MARKET_DATA)) throw new BlobNotFoundError();
 return {localDoc: JSON.parse(readFileSync(process.env.MARKET_DATA,'utf8'))};
}
export async function put(path,body){
 const f=process.env.MARKET_DATA;if(!f)throw Error('No local file configured');
 writeFileSync(f+'.tmp',body);renameSync(f+'.tmp',f);
}
export async function del(){throw Error('No remote deletion in local mode');}
