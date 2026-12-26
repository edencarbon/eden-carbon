// Optional, explicitly provisioned interoperability fixture. Copy this file
// into the isolated QA directory described in docs/MCP.md before using it.
// No installer, external host, credentials, application runtime or WebView.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

if(process.argv.length!==4 || process.argv[2]!=='--run' || process.platform!=='win32'){
  throw Error('Explicit isolated Windows QA run and Rust test binary required. See docs/MCP.md.')
}
const root=await realpath(process.cwd())
const inside=(dir,file)=>{
  const path=relative(dir,file)
  return !!path&&!isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
}
assert.equal(basename(root),'mcp-sdk-1323')
assert.equal(basename(dirname(root)),'qa')
assert.equal(basename(dirname(dirname(root))),'.local')
assert.equal(dirname(await realpath(fileURLToPath(import.meta.url))),root)
const repo=resolve(root,'../../..')
const binary=await realpath(resolve(process.argv[3]))
assert(inside(repo,binary),'Expected a prebuilt local test binary')
assert.match(basename(binary),/^eden_carbon-[0-9a-f]{16}\.exe$/i)
const layout=relative(repo,binary).split(sep)
assert(!layout.includes('..'))
const fingerprint=basename(binary).slice('eden_carbon-'.length,-4)
// Support both target layouts printed by cargo test --no-run. Never
// accept the packaged application or a binary outside this checkout.
const legacy=layout.at(-2)==='deps' && ['debug','release'].includes(layout.at(-3))
const split=layout.at(-2)==='out' && layout.at(-3)===fingerprint &&
  layout.at(-4)==='eden-carbon' && layout.at(-5)==='build' &&
  ['debug','release'].includes(layout.at(-6))
assert(legacy || split,'Select a Cargo test executable')
const artifacts=resolve(dirname(binary),split?'../../../..':'..')
assert(inside(repo,artifacts) && !artifacts.includes(delimiter))
const loader=join(artifacts,'WebView2Loader.dll')
assert.equal(await realpath(loader),loader,'Expected the local Cargo runtime')

// Resolve only modules in this fixture. Do not silently use the project's
// dependencies, a globally installed SDK, or an adjacent workspace.
async function pinned(name,version,entry){
  const dir=await realpath(join(root,'node_modules',name))
  assert(inside(root,dir))
  const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
  assert.equal(pkg.name,name)
  assert.equal(pkg.version,version)
  const specifier=name+'/'+entry
  const path=await realpath(fileURLToPath(import.meta.resolve(specifier)))
  assert(inside(dir,path))
  return import(specifier)
}
const {McpServer}=await pinned('@modelcontextprotocol/sdk','1.32.3','server/mcp.js')
const {StreamableHTTPServerTransport}=await pinned('@modelcontextprotocol/sdk','1.32.3','server/streamableHttp.js')
const z=await pinned('zod','4.3.6','v4')
const host='127.0.0.1', suffix=randomUUID().replaceAll('-',''), session='sdk-session-'+randomUUID()
const expected=['tools/list','initialize','notifications/initialized','tools/list','tools/call']
const received=[], faults=[]
let echoes=0
const sdk=new McpServer({name:'eden-fixture',version:'1.0.0'})
sdk.registerTool('fixture_echo',{
  description:'Return one short synthetic string.',
  inputSchema:{text:z.string().min(1).max(16)},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
},async ({text})=>{
  assert.equal(text,'sample')
  assert.equal(++echoes,1)
  return {content:[{type:'text',text:'Echo '+text}]}
})
const transport=new StreamableHTTPServerTransport({sessionIdGenerator:()=>session,enableJsonResponse:false})
const server=createServer({maxHeaderSize:8192,requestTimeout:5000,headersTimeout:4000},async(req,res)=>{
  try{
    const index=received.length
    assert(index<expected.length)
    assert.equal(req.method,'POST')
    assert.equal(req.socket.remoteAddress,host)
    assert.equal(req.headers.host,host+':'+server.address().port)
    assert.equal(req.url,'/mcp-'+suffix)
    for(const key of ['origin','cookie','authorization','proxy-authorization'])assert.equal(req.headers[key],undefined)
    assert.equal(req.headers['mcp-session-id'],index>=2?session:undefined)
    assert.equal(req.headers['mcp-protocol-version'],index===0?'2026-07-28':index===1?undefined:'2025-11-25')
    assert.equal(req.headers['mcp-method'],index===0?'tools/list':undefined)
    assert.equal(req.headers.accept,'application/json, text/event-stream')
    const chunks=[]
    let size=0
    for await(const chunk of req){
      size+=chunk.length
      assert(size<=8192)
      chunks.push(chunk)
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    assert.equal(body.jsonrpc,'2.0')
    assert.equal(body.method,expected[index])
    if(index===1)assert.equal(body.params.protocolVersion,'2025-11-25')
    if(index===4)assert.deepEqual(body.params,{name:'fixture_echo',arguments:{text:'sample'}})
    received.push(body.method)
    // The pinned SDK itself creates the HTTP 400, negotiates the version and
    // session, advertises the tool, handles the call and emits the SSE reply.
    await transport.handleRequest(req,res,body)
  }catch{
    faults.push(received.length)
    if(!res.headersSent)res.writeHead(400)
    res.end()
  }
})
server.maxConnections=4
server.setTimeout(8000,socket=>socket.destroy())
let child,timer
try{
  await sdk.connect(transport)
  server.listen({host,port:0,exclusive:true})
  await once(server,'listening')
  const address=server.address()
  assert.equal(address.address,host)
  assert(address.port>=1024)
  const systemRoot=process.env.SystemRoot
  assert.ok(systemRoot)
  child=spawn(binary,['--exact','mcp::tests::guided::official_sdk','--ignored','--test-threads=1'],{
    shell:false,windowsHide:true,cwd:artifacts,stdio:'ignore',
    env:{
      SystemRoot:systemRoot,WINDIR:systemRoot,PATH:[join(systemRoot,'System32'),artifacts].join(delimiter),
      EDEN_MCP_QA:'ts-1.32.3',EDEN_MCP_QA_PORT:String(address.port),EDEN_MCP_QA_SUFFIX:suffix,
    },
  })
  timer=setTimeout(()=>{if(child.exitCode==null)child.kill()},30000)
  const [code]=await once(child,'close')
  assert.deepEqual(faults,[],'The bridge rejected a request or the SDK failed')
  assert.equal(code,0,'The isolated native test failed or timed out')
  assert.deepEqual(received,expected,'Expected exactly one reviewed handshake and one tool call')
  assert.equal(echoes,1)
  console.log('Official MCP SDK 1.32.3, guided handshake, SSE, scoped grant and one synthetic echo passed')
}finally{
  clearTimeout(timer)
  if(child?.pid&&child.exitCode==null&&child.signalCode==null)child.kill()
  if(server.listening){
    const closed=once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  await sdk.close()
}
