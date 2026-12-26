// Pure review checks. No SDK, browser, installation, service or network.
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {compatibleReview} from '../src/mcp/model.ts'

const initial={ticket:'1'.repeat(32),action:'connect',guided:true,compatibility:false,server:'id',
  url:'http://127.0.0.1:8123/mcp',name:'Fixture',auth:false,local:true,version:'2026-07-28',
  client:{name:'eden-carbon',version:'test'},methods:['tools/list']}
const next={...initial,ticket:'2'.repeat(32),guided:false,compatibility:true,version:'2025-11-25',
  methods:['initialize','notifications/initialized','tools/list']}
const check=(patch={},first={},receipt={})=>compatibleReview({...initial,...first},
  {server:'id',retry:{...next,...patch},...receipt})

test('only a new same-origin review is accepted',()=>{
  assert.equal(check(),true)
  const remote={url:'https://mcp.example.org/fixture',auth:true,local:false}
  assert.equal(check(remote,remote),true)
  for(const field of ['name','url','server','auth','local','client']){
    const value={name:'other',url:initial.url+'2',server:'other',auth:true,local:false,
      client:{...initial.client,version:'changed'}}[field]
    assert.equal(check({[field]:value}),false,field)
  }
  assert.equal(check({},{},{server:'other'}),false)
  assert.equal(check({},{},{output:{text:'data'}}),false)
  assert.equal(check({},{},{retry:null}),false)
})

test('a call, explicit version, repeated ticket or extra step never becomes a compatibility approval',()=>{
  for(const patch of [{guided:false},{compatibility:true},{action:'call'},{version:'2025-11-25'},
    {methods:['tools/call']},{methods:['tools/list','tools/list']}]){
    assert.equal(check({},patch),false)
  }
  for(const patch of [{ticket:initial.ticket},{ticket:''},{ticket:'Z'.repeat(32)},{compatibility:false},
    {guided:true},{version:'2026-07-28'},{action:'call'},{methods:[]},{methods:null},{tool:'name'},
    {headers:[['Mcp-Param-Test','value']]},{payload:'{}'},{methods:[...next.methods,'tools/call']}]){
    assert.equal(check(patch),false)
  }
})
