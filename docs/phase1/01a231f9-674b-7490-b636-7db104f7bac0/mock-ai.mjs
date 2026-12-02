// Isolated browser-test fixture. This is not an AI model or an application proxy.
// All output is deliberately synthetic; it cannot demonstrate recognition accuracy.
import http from 'node:http'
const allowed=new Set(['http://127.0.0.1:4173','http://127.0.0.1:4180'])
const candidate={name:'Mock 包装豆（合成）',roaster:'本地测试夹具',country:'埃塞俄比亚',region:'古吉',farm:null,altitude:'1800-2000m',variety:null,process:'水洗',roast:null,merchantFlavor:null,roastDate:'2026-02-30',purchaseDate:null,weightG:'250',price:'not-visible',currency:'CNY',unapprovedField:'ignored fixture field'}
const server=http.createServer(async(req,res)=>{
 const origin=req.headers.origin
 if(!allowed.has(origin)){res.writeHead(403);res.end();return}
 res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','authorization, content-type');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Cache-Control','no-store')
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
 if(req.method!=='POST'||req.url!=='/gateway/v1/chat/completions'){res.writeHead(404);res.end();return}
 if(req.headers.authorization!=='Bearer phase1-local-dummy'){res.writeHead(401);res.end();return}
 let body='';for await(const part of req){body+=part;if(body.length>2*1024*1024){res.writeHead(413);res.end();return}}
 let request;try{request=JSON.parse(body)}catch{res.writeHead(400);res.end();return}
 const parts=request.messages?.flatMap(m=>Array.isArray(m.content)?m.content:[])||[]
 const image=parts.some(p=>p.type==='image_url'&&p.image_url?.url?.startsWith('data:image/'))
 // Log request shape only. Never log headers, message text or image data.
 console.log(JSON.stringify({event:'fixture-request',image,model:request.model,types:parts.map(p=>p.type)}))
 res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{role:'assistant',content:image?JSON.stringify(candidate):'OK'}}]}))
})
server.listen(4174,'127.0.0.1',()=>console.log('Synthetic AI fixture on loopback port 4174; no real inference.'))
