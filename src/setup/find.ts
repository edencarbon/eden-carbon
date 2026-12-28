import type {Inventory} from '../package-state'

// Keep punctuation that disambiguates C++ and runtime versions. Magnifying
// accents and word order here would make the local search harder to use.
const fold=(s:string)=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[_-]/g,' ')
export function componentMatcher(query:string){
 const terms=fold(query).trim().split(/\s+/).filter(Boolean)
 return (...words:(string|undefined)[])=>{
  if(!terms.length)return true
  const text=fold(words.join(' '))
  return terms.every(term=>text.includes(term))
 }
}

export function dependencyMatch(inv:Inventory|undefined,code:string,matches:ReturnType<typeof componentMatcher>){
 return inv?.groups[code]?.some(key=>{
  if(key===code)return false
  const part=inv.items.find(item=>item.code===key)
  return !!part&&matches(key,part.name,part.file,part.repo)
 })??false
}

// Search aliases only. No packages or links come from a typed query.
export const setupAliases={
 windows:'Microsoft Windows WebView2 Edge Web View 2 Visual C++ x64 VC++ vcruntime vcruntime140.dll vc_redist redistributable runtime msvcp140.dll Vulkan SQLite OCR SAPI TTS drivers',
 noca:'NOCA NVIDIA WSL2 Linux Ubuntu Docker OpenShell Cosign Desktop virtual desktop virtuali',
 comfy:'ComfyUI Windows portable AMD NVIDIA Intel ROCm XPU CUDA 12.6 13.0 7z 7-Zip',
 cuda:'CUDA 13.5 NVIDIA llama.cpp b13665 GPU',
 voice:'Whisper Large v3 Turbo Kokoro 82M CarbonVoice voice audio speech microfono microphone STT TTS dictation eSpeak NG lexicon',
 whisper:'Whisper Tiny voice voce speech microfono microphone STT',
 vision:'OmniVision-2 OmniParser V2 ONNX Runtime CPU HUD',
 imageModels:'Qwen Qwen3 VL Qwen3VL mmproj OmniParser HUD vision GGUF ONNX icons buttons',
 memory:'E5 GGUF semantic memory embedding embeddings',
}
