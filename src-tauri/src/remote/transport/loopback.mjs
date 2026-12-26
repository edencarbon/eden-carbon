// Private helper embedded in the ignored Rust test. Node supplies a normal
// TLS engine over a Duplex. Rust owns the only listener and both ends of the
// HTTP exchange. There is no plaintext TCP endpoint.
import {spawnSync} from 'node:child_process'
import {X509Certificate, createPrivateKey} from 'node:crypto'
import {Agent, request} from 'node:https'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {Duplex} from 'node:stream'
import {setImmediate as turn} from 'node:timers/promises'
import {TLSSocket, createSecureContext} from 'node:tls'

const role = process.env.EDEN_REMOTE_QA_ROLE
if (!['tls', 'clients'].includes(role) || process.stdin.isTTY || process.stdout.isTTY) process.exit(2)
setTimeout(() => process.exit(3), 45_000).unref()
const host = '127.0.0.1'
const minVersion = 'TLSv1.2'
const limit = 192 * 1024
function check(value) { if (!value) throw Error() }

function identity() {
  const cmd = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const script = String.raw`/*EPHEMERAL_IDENTITY*/`
  const p = spawnSync(cmd, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide:true, shell:false, stdio:['ignore','pipe','ignore'], timeout:10_000, maxBuffer:16*1024,
  })
  const raw = p.stdout
  let key
  try {
    check(p.status === 0 && raw && raw.length > 4)
    const n = raw.readUInt32LE(0)
    check(n > 0 && n < raw.length - 4)
    const cert = new X509Certificate(raw.subarray(4,4+n))
    check(cert.checkIP(host) === host && !cert.ca)
    const ephemeral = createPrivateKey({key:raw.subarray(4+n), type:'pkcs8', format:'der'})
    check(cert.checkPrivateKey(ephemeral))
    key = Buffer.from(ephemeral.export({type:'pkcs8',format:'pem'}))
    return {context:createSecureContext({minVersion,cert:cert.toString(),key}), cert:cert.toString()}
  } finally {
    raw?.fill(0)
    key?.fill(0)
  }
}

let context, channel
function openTLS() {
  channel?.socket.destroy()
  const io = {out:[], plain:[], failed:false}
  io.pipe = new Duplex({
    read() {},
    write(bytes, _, done) { io.out.push(Buffer.from(bytes)); done() },
  })
  io.socket = new TLSSocket(io.pipe, {isServer:true, secureContext:context})
  io.socket.on('error', () => { io.failed = true })
  io.socket.on('data', bytes => io.plain.push(Buffer.from(bytes)))
  channel = io
}

function encoded(list) {
  const data = Buffer.concat(list.splice(0))
  check(data.length <= limit)
  return data.toString('base64')
}
async function tlsStep(msg) {
  if (msg.op === 'init') {
    check(!context)
    const result = identity()
    context = result.context
    return {cert:result.cert}
  }
  check(context)
  if (msg.op === 'begin') openTLS()
  else if (msg.op === 'feed') channel.pipe.push(Buffer.from(msg.data,'base64'))
  else if (msg.op === 'write') await new Promise((resolve,reject) => {
    channel.socket.write(Buffer.from(msg.data,'base64'), error => error ? reject(error) : resolve())
  })
  else if (msg.op === 'finish') channel.socket.end()
  else throw Error()
  // Let the Duplex and TLS callbacks deliver complete and partial records.
  await turn()
  await turn()
  check(!channel.failed)
  return {out:encoded(channel.out), plain:encoded(channel.plain)}
}

let cert, port, clients
async function mobile(msg) {
  if (msg.op === 'init') {
    check(!clients && Number.isInteger(msg.port) && msg.port >= 1024 && msg.port <= 65535)
    port = msg.port
    cert = new X509Certificate(msg.cert)
    check(cert.checkIP(host) === host && !cert.ca)
    // An explicit trust anchor replaces the system roots only in these two
    // agents. Node's chain, validity and IP SAN checks all remain enabled.
    clients = [0,1].map(() => new Agent({
      ca:cert.toString(), minVersion, rejectUnauthorized:true,
      keepAlive:false, maxSockets:1, maxCachedSessions:0,
    }))
    return {}
  }
  if (msg.op === 'untrusted') {
    check(clients)
    // An empty trust set applies only to this request. A TCP failure, a
    // timeout or an HTTP response is not a successful trust rejection.
    return new Promise((resolve,reject) => {
      const req = request({
        host, port, family:4, path:'/', agent:false, minVersion,
        ca:[], rejectUnauthorized:true, signal:AbortSignal.timeout(6000),
      }, res => { res.destroy(); reject(Error()) })
      req.on('error', error => {
        if (error.code === 'DEPTH_ZERO_SELF_SIGNED_CERT') resolve({rejected:true})
        else reject(Error())
      })
      req.end()
    })
  }
  check(msg.op === 'request' && clients && (msg.client === 0 || msg.client === 1))
  check(['/', '/app.js', '/app.css', '/api/pair', '/api/state', '/api/propose', '/api/disconnect'].includes(msg.path))
  const post = msg.path.startsWith('/api/')
  const body = post ? Buffer.from(JSON.stringify(msg.body)) : undefined
  const headers = {Connection:'close'}
  if (post) {
    Object.assign(headers, {
      Origin:'https://'+host+':'+port, 'X-EDEN-Remote':'1', 'Content-Type':'application/json',
      'Content-Length':String(body.length), 'Sec-Fetch-Site':'same-origin',
    })
    if (msg.token) headers.Authorization = 'Bearer '+msg.token
  }
  return new Promise((resolve,reject) => {
    const req = request({
      host, port, family:4, path:msg.path, method:post?'POST':'GET',
      agent:clients[msg.client], headers, signal:AbortSignal.timeout(6000),
    }, res => {
      const sock = res.socket
      if (!sock?.authorized || !['TLSv1.2','TLSv1.3'].includes(sock.getProtocol())
          || !sock.getPeerCertificate().raw?.equals(cert.raw)) {
        res.destroy()
        return reject(Error())
      }
      const chunks = []
      let size = 0
      res.on('data',chunk => {
        if ((size += chunk.length) > limit) res.destroy(Error())
        else chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end',() => {
        try {
          check(res.complete && res.headers['cache-control'] === 'no-store')
          check(Number(res.headers['content-length']) === size)
          const data = Buffer.concat(chunks)
          const result = post ? JSON.parse(data.toString('utf8')) : {bytes:size,type:res.headers['content-type']}
          resolve({status:res.statusCode, result})
        } catch { reject(Error()) }
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

try {
  for await (const line of createInterface({input:process.stdin, crlfDelay:Infinity})) {
    check(line.length < 512*1024)
    const command = JSON.parse(line)
    const result = await (role === 'tls' ? tlsStep(command) : mobile(command))
    process.stdout.write(JSON.stringify(result)+'\n')
  }
} catch {
  // No TLS material, bearer, prompt, response body or exception text in logs.
  process.exit(4)
} finally {
  channel?.socket.destroy()
  for (const agent of clients || []) agent.destroy()
}
