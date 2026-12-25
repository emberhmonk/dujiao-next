import { storefront } from './storefront.mjs'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import worker from './worker.mjs'
export function database(){
  const sql=new DatabaseSync(':memory:')
  for(const file of ['migrations/001.sql','migrations/002.sql','migrations/003.sql','demo.sql']) sql.exec(readFileSync(file,'utf8'))
  return {sql,prepare(q){
    const s=sql.prepare(q)
    let args=[]
    return {bind(...a){args=a;return this},first:()=>s.get(...args)||null,all:()=>({results:s.all(...args)}),run:()=>s.run(...args)}
  },batch(list){
    sql.exec('BEGIN')
    try{list.forEach(s=>s.run());sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}
  }}
}
if(import.meta.main){
  const env={DB:database(),RATE:'6.70'}
  createServer(async(req,res)=>{
    try{
      const chunks=[]
      for await(const c of req)chunks.push(c)
      const request=new Request('http://localhost'+req.url,{method:req.method,headers:req.headers,
        body:chunks.length?Buffer.concat(chunks):undefined})
      const r=storefront(request,readFileSync('public/index.html','utf8')) ?? await worker.fetch(request,env)
      res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text())
    }catch{res.writeHead(500);res.end()}
  }).listen(8787,'127.0.0.1',()=>console.log('http://127.0.0.1:8787'))
}
