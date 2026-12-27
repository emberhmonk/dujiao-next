export async function request(path:string,data?:unknown,token?:string){
 const r=await fetch(path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)})
 const body=await r.json();if(!r.ok||!body.ok)throw new Error(body.error||'service_unavailable');return body.data
}
export function history():Record<string,string>{try{return JSON.parse(localStorage.getItem('dujiao.orders')||'{}')}catch{return {}}}
export function remember(id:string,token:string){localStorage.setItem('dujiao.orders',JSON.stringify({...history(),[id]:token}))}
