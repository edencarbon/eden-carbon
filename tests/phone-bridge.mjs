// Optional isolated browser fixture. The three unmodified client assets come from
// the same paths used by remote/http.rs. All "server" state is in this process.
import { realpath, readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

export const phoneOrigin = 'https://127.0.0.1:45455'
const clients = new WeakMap()
export const phoneHost = page => clients.get(page)

const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'",
  "img-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')
const headers = {
  'Content-Security-Policy':policy,'Cache-Control':'no-store','Referrer-Policy':'same-origin',
  'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), display-capture=(), usb=()',
}
const files = [
  ['/','index.html','text/html; charset=utf-8','document'],
  ['/app.js','app.js','text/javascript; charset=utf-8','script'],
  ['/app.css','app.css','text/css; charset=utf-8','stylesheet'],
]
const methods = ['/api/pair','/api/state','/api/propose','/api/disconnect']
const sameKeys = (obj,keys) => obj && Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' ')
function check(ok){if(!ok)throw Error('Rejected phone fixture operation')}

export async function phoneBridge(page,problems) {
  const context=page.context()
  const assets=new Map()
  for(const [path,file,type,resource] of files){
    const target=resolve('src/remote/mobile',file)
    check(await realpath(target)===target)
    const info=await stat(target)
    check(info.isFile()&&info.size>0&&info.size<192*1024)
    assets.set(path,{type,resource,body:await readFile(target)})
  }
  const calls=[]
  let serial=0, invitation, client, token, grant, until, request, expected, next, hold, held, documents=0
  const host={
    calls,
    get pending(){return !!held},
    get connected(){return !!client},
    async invite(scopes) {
      check(!client&&!invitation)
      const code=String(++serial).padStart(32,'c')
      const at=await page.evaluate(()=>Date.now())
      invitation={label:'Pocket 7',code,scopes,expires:at+180000}
      return code.toUpperCase().match(/.{4}/g).join(' ')
    },
    async approve(scopes,seconds=1800){
      check(client&&!grant&&scopes.every(x=>client.requested.includes(x)))
      until=(await page.evaluate(()=>Date.now()))+seconds*1000
      grant=scopes
    },
    expect(kind,text=''){check(!expected);expected={kind,text}},
    phase(state,reply){
      check(request)
      request={...request,state}
      if(reply!==undefined)request.reply=reply
    },
    next(value){check(!next);next=value},
    suspendNextCheck(){check(!hold&&!held);hold=true},
    resumeCheck(){check(held);const done=held;held=undefined;done()},
    clean(){return !client&&!token&&!expected&&!invitation&&!next&&!held&&!hold},
  }
  clients.set(page,host)
  function clear(){
    client=token=grant=until=request=undefined
  }
  async function action(path,params,auth){
    if(path==='/api/pair'){
      check(invitation&&!client&&!auth&&sameKeys(params,'code label scopes')&&
        params.code===invitation.code&&params.label===invitation.label&&
        JSON.stringify(params.scopes)===JSON.stringify(invitation.scopes))
      token=String(serial).padStart(64,'e')
      client={id:'a0b1c2d3e4f5'+String(serial).padStart(20,'0'),requested:params.scopes}
      until=invitation.expires
      invitation=undefined
      return {id:client.id,token}
    }
    check(!!client&&auth==='Bearer '+token)
    if(path==='/api/propose'){
      check(expected&&sameKeys(params,'kind text')&&params.kind===expected.kind&&params.text===expected.text&&
        grant?.includes(params.kind==='chat'?'chat':'queue'))
      check(!request)
      request={id:String(serial).padStart(32,'b'),kind:params.kind,state:'pending'}
      expected=undefined
      return {id:request.id}
    }
    check(sameKeys(params,''))
    if(path==='/api/disconnect'){
      clear()
      return {ok:true}
    }
    check(path==='/api/state')
    const raw={
      id:client.id,state:grant?'connected':'pending',expires:until,scopes:grant||[],
      summary:grant?.includes('status')?{running:2,queued:7,paused:false}:null,
      requests:request?[request]:[],
    }
    if(hold){
      hold=false
      await new Promise(resolve=>{held=resolve})
    }
    return raw
  }

  // This route supersedes the shared harness interceptor on this one page.
  // Never continue a request, follow a redirect, bind a socket or relax TLS.
  await page.route('**/*',async route=>{
    const req=route.request()
    try{
      const url=new URL(req.url()), path=url.pathname
      check(url.origin===phoneOrigin&&req.url()===phoneOrigin+path&&!req.redirectedFrom())
      const fields=await req.allHeaders()
      check(!fields.cookie&&!fields['proxy-authorization'])
      if(req.method()==='GET'){
        check(!fields.authorization)
        if(path==='/favicon.ico')return await route.fulfill({status:204,headers})
        const file=assets.get(path)
        check(file&&file.resource===req.resourceType())
        if(path==='/')check(++documents===1)
        return await route.fulfill({status:200,headers,contentType:file.type,body:file.body})
      }
      check(req.method()==='POST'&&methods.includes(path)&&req.resourceType()==='fetch')
      check(fields.origin===phoneOrigin&&fields['x-eden-remote']==='1'&&fields['content-type']==='application/json')
      check(!fields['sec-fetch-site']||fields['sec-fetch-site']==='same-origin')
      const params=req.postDataJSON()
      check(params&&typeof params==='object'&&!Array.isArray(params))
      calls.push(path.slice(5))
      const code=next
      next=undefined
      const value=await action(path,params,fields.authorization)
      if(code==='unconfirmed'){
        check(path==='/api/disconnect')
        return await route.abort('internetdisconnected')
      }
      if(code==='revoked'){
        check(path==='/api/state')
        clear()
        return await route.fulfill({status:401,headers,json:{error:'unauthorized'}})
      }
      if(code==='redirect'){
        check(path==='/api/state')
        // redirect:error must prevent a second request. Any such request
        // is independently blocked by this interceptor and counted as a failure.
        return await route.fulfill({status:307,headers:{...headers,Location:'https://outside.invalid/'}})
      }
      check(!code)
      await route.fulfill({status:200,headers,json:value})
    }catch{
      // Do not include supplied URLs, headers, pairing codes or tokens in errors.
      problems.push('Blocked or invalid phone request')
      await route.abort('blockedbyclient').catch(()=>{})
    }
  })
  await page.setViewportSize({width:320,height:640})
  await page.emulateMedia({colorScheme:'dark'})
  await page.clock.install({time:new Date('2030-01-03T10:00:00Z')})
}
