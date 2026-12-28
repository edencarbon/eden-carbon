const profile='sample'
const qRev='1cd86afb9a95c410a6038ab3b40d8b578c892266'
const oRev='fb003f610597ceb7acf111fe29c8289e4e3ee8e7'
const gguf='66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a'
const mmproj='256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331'
const omni='cd605c0633d50be46dba060a763840a065b00bcf9d7ab47e8753e91428109357'
const qTicket='4'.repeat(32),oTicket='6'.repeat(32)
function visionSample(owner=profile){
 function group(engine,repo,revision,license,ticket,rows){
  const root='https://huggingface.co/'+repo
  return {engine,repo,revision,license,ticket,page:root+'/tree/'+revision,
   licensePage:engine==='qwen'?'https://www.apache.org/licenses/LICENSE-2.0':root+'/blob/'+revision+'/icon_detect/LICENSE',
   files:rows.map(([id,file,bytes,container,external])=>({id,file,bytes,container,external,
    page:root+'/blob/'+revision+'/'+file,state:'missing'}))}
 }
 return {profile:owner,groups:[
  group('qwen','Qwen/Qwen3-VL-4B-Instruct-GGUF',qRev,'apache-2.0',qTicket,[
   [gguf,'Qwen3VL-4B-Instruct-Q4_K_M.gguf',2497281664,'GGUF',false],
   [mmproj,'mmproj-Qwen3VL-4B-Instruct-F16.gguf',836180256,'GGUF',true],
  ]),
  group('omni','hjc4869/OmniParser-v2.0-ONNX',oRev,'other',oTicket,[
   [omni,'icon_detect/model.onnx',116430055,'ONNX',true],
  ]),
 ]}
}

export {profile,qRev,oRev,gguf,mmproj,omni,qTicket,oTicket,visionSample}

export function visionReceipt(id,state='done'){
 const group=visionSample().groups.find(g=>g.files.some(f=>f.id===id))
 const {repo,license,revision}=group
 const {file,container,bytes,external}=group.files.find(f=>f.id===id)
 const done=['done','checking'].includes(state)?bytes:['queued','cancelled','removed'].includes(state)?0:Math.floor(bytes/2)
 return {id,state,done,size:bytes,reason:'',updated:1735689600010,historyEntry:10+[gguf,mmproj,omni].indexOf(id),
  meta:{id,repo,file,revision,license,container,bytes,external,name:file,format:container,origin:'hf',blocked:'',verified:false}}
}
