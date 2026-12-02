import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import argon2 from 'argon2';

process.env.NODE_ENV='test';
process.env.SESSION_SECRET='qa-test-session-secret';
process.env.PORT='0';
process.env.GOOGLE_TRANSLATE_API_KEY='';
process.env.LIBRETRANSLATE_URL='';
process.env.TRANSLATE_LOCAL_DISABLED='1';
process.env.COOKIE_SECURE='false';
process.env.CORS_ORIGIN='http://localhost:5173';

const password='correct horse battery staple';
const book={id:'openlibrary:OL1W:testarchive',source:'Open Library · Internet Archive',sourceUrl:'https://openlibrary.org/works/OL1W',title:'QA Test Book',authors:'Test Author',language:'en',year:1900,license:'Public domain',rightsBasis:'Public access',countryRestrictions:'Varies by country',attribution:'QA fixture',formats:[{type:'HTML',url:'https://archive.org/stream/testarchive?ui=embed'}],categories:['Fiction']};
const shelf={slug:'trending',title:'Trending',topic:'',language:'all',books:[book],stale:false};
const sessions=new Map<string,{data:string;expiresAt:Date}>();
let server:any,base='',token='',mod:any,user:any;

before(async()=>{
 user={id:'qa-user',email:'qa@example.com',role:'MEMBER',active:true,passwordHash:await argon2.hash(password)};
 mod=await import('../src/index');
 const {app,prisma,adapters}=mod;
 (prisma as any).$queryRaw=async()=>[1];
 (prisma.user as any).findUnique=async({where}:any)=>{
  if(where.email)return where.email===user.email?user:null;
  if(where.id)return where.id===user.id?{id:user.id,email:user.email,role:user.role,active:user.active}:null;
  return null;
 };
 (prisma.session as any).findUnique=async({where}:any)=>{
  const row=sessions.get(where.sid);
  if(!row||row.expiresAt.getTime()<=Date.now())return null;
  return {sid:where.sid,data:row.data,expiresAt:row.expiresAt};
 };
 (prisma.session as any).upsert=async({where,create,update}:any)=>{
  const record={data:update?.data??create.data,expiresAt:update?.expiresAt??create.expiresAt};
  sessions.set(where.sid,record);
  return {sid:where.sid,...record};
 };
 (prisma.session as any).updateMany=async()=>({count:1});
 (prisma.session as any).delete=async({where}:any)=>{sessions.delete(where.sid);return {sid:where.sid}};
 (prisma.session as any).deleteMany=async({where}:any)=>{sessions.delete(where.sid);return {count:1}};
 (prisma.apiCache as any).findUnique=async({where}:any)=>({key:where.key,value:JSON.stringify(shelf),expiresAt:new Date(Date.now()+60*60_000)});
 (prisma.apiCache as any).upsert=async()=>({});
 (prisma.apiCache as any).deleteMany=async()=>({count:0});
 const adapter={id:'openlibrary',async search(){return {books:[book],total:1,next:null}},async discover(){return {books:[book],total:1,next:null}},async getDetails(){return book},getReadableFormats:()=>book.formats,async health(){return true}};
 adapters.splice(0,adapters.length,adapter,{...adapter,id:'gutenberg'},{...adapter,id:'wikisource'},{...adapter,id:'projectmadurai'});
 server=createServer(app);
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 base=`http://127.0.0.1:${server.address().port}`;
});

after(async()=>{
 if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));
 if(mod)await mod.prisma.$disconnect();
});

async function request(path:string,init:RequestInit={},withToken=true){
 const headers=new Headers(init.headers||{});
 if(withToken&&token)headers.set('Authorization',`Bearer ${token}`);
 const response=await fetch(`${base}${path}`,{...init,headers,redirect:'manual'});
 const text=await response.text();
 let body:any=text;
 try{body=JSON.parse(text)}catch{}
 return {status:response.status,body};
}
function json(body:unknown):RequestInit{return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}}

test('login succeeds',async()=>{
 const response=await request('/api/auth/login',json({email:user.email,password}),false);
 assert.equal(response.status,200);
 assert.equal(response.body.email,user.email);
 assert.equal(response.body.role,'MEMBER');
 assert.ok(typeof response.body.token==='string'&&response.body.token.length>=10);
 token=response.body.token;
});

test('wrong password returns 401 with the approved message',async()=>{
 const response=await request('/api/auth/login',json({email:user.email,password:'wrong password'}),false);
 assert.equal(response.status,401);
 assert.equal(response.body.error,'Email or password is incorrect');
});

test('health endpoint reports service and database',async()=>{
 const response=await request('/api/health',{},false);
 assert.equal(response.status,200);
 assert.equal(response.body.ok,true);
 assert.equal(response.body.database,true);
 assert.equal(response.body.service,'for-you-books-api');
 assert.ok(Array.isArray(response.body.sources));
});

test('app update endpoint returns published metadata',async()=>{
 const latest=JSON.parse(await readFile(new URL('../data/updates/latest.json',import.meta.url),'utf8'));
 const response=await request('/api/app/update',{},false);
 assert.equal(response.status,200);
 assert.equal(response.body.versionCode,latest.versionCode);
 assert.equal(response.body.versionName,latest.versionName);
 assert.ok(typeof response.body.sha256==='string'&&response.body.sha256.length>0);
});

test('translate without a provider returns clean JSON',async()=>{
 const response=await request('/api/translate',json({text:'Hello',source:'en',target:'ta'}));
 assert.equal(response.status,503);
 assert.match(response.body.error,/not configured|temporarily unavailable/i);
 assert.doesNotMatch(response.body.error,/GOOGLE|LIBRE|\.venv|api[_ -]?key/i);
});

test('books search returns catalog books',async()=>{
 const response=await request('/api/books/search?q=test&language=en&page=1');
 assert.equal(response.status,200);
 assert.ok(Array.isArray(response.body.results));
 assert.equal(response.body.results[0].title,'QA Test Book');
});

test('shelves endpoint returns shelf books',async()=>{
 const response=await request('/api/shelves');
 assert.equal(response.status,200);
 assert.ok(Array.isArray(response.body));
 assert.equal(response.body[0].books[0].title,'QA Test Book');
});
