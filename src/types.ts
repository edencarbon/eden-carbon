export type View='home'|'chat'|'spaces'|'system'|'hub'|'downloads'|'components'|'noca'|'library'|'graph'|'map'|'nodes'|'agents'|'reports'|'search'|'settings'|'arena'|'studio'|'canvas'|'backup'|'connections'|'remote'|'live'|'automations'|'bench'|'storage'|'extensions'|'voice'|'desktop'|'research'
export interface Model {id:string; name:string; bytes:number; source:string; installed:number; architecture:string; context:number; tested:number}
export interface Catalog {origin?:'hf'|'vendor';code?:string;source?:string;container?:string;ticket?:string;external?:boolean;quant?:string;context?:number;scanned?:boolean;blocked?:string;component?:'cuda'|'package'|'comfypack';weightkit?:boolean;url?:string;id:string; name:string; repo:string; file:string; revision:string; bytes:number; license:string; format:string; ram:string; verified:boolean}
export interface Settings {model:string;backend?:string;task:string;context:number;limit:number;temperature:number;mode:string;preset:string;instructions:string;budget:number;seed?:number}
export interface Profile {id:string; name:string; greeting:string; locale:string; start:View; zoom:number; density:string; mode:string; energy:string;timezone:string;offline:boolean;gpuMonitor?:boolean;avatar?:string;motion?:boolean;motionOverride?:boolean;wavePaused?:boolean;backdrop?:'interactive'|'still'|'off';initials?:string;notifications?:boolean;theme?:string;accent?:import('./accent').Accent;modules?:string[];chatPanel?:number;chatDetails?:boolean;simpleChatDetails?:boolean;dateStyle?:'medium'|'short'|'long'}
export interface Space {id:string; name:string; icon:string; private:number}
export interface Project {id:string; name:string; space:string; modified:number; favorite:number;archived:number; data:{goal?:string;next?:string;deadline?:string}}
// A provider is a constraint on this draft, never text to attach to a prompt.
export interface Ref {id:string; name:string;type:'file'|'note'|'chat'|'provider';bytes?:number;model?:string}
export interface Note {id:string; title:string; kind:string;modified:number;rev:number;excluded:number;favorite:number;archived:number;excerpt:string;content:string}
export interface Chat {id:string;title:string;modified:number;draft:string;refs:Ref[];hasDraft?:boolean;temporaryDraft?:boolean}
export interface Metrics {memory?:MemorySample;threads?:number;cloud?:boolean;external?:boolean;total?:number;output?:number;prompt?:number;ttft?:number;loadMs?:number;thinkingMs?:number;thinkingOnly?:boolean;tps?:number;prefill?:number;duration?:number;model?:string;backend?:string;context?:number;skipped?:number;finish?:string;estimated?:boolean;budgetTokens?:number;partialUsage?:boolean;cacheRead?:number;cacheWrite?:number;managed?:boolean;cachedPrompt?:number|null;reasoning?:number|null}
export interface Message {seq:number;id:string;role:string;text:string;status:string;created:number;meta:Metrics&{reason?:string;refs?:Ref[];edenTool?:string}}
export interface Job {id:string;kind:string;title:string;status:string;priority:number;created:number;modified:number;parent?:string;attempt:number;chatDeleted?:boolean;spec:{connection?:string;voiceCall?:boolean;user?:string;message?:string;settings:Settings;prompt?:string;agent?:string;refs?:Ref[];flow?:string;destination?:string;name?:string;group?:string};result:{service?:ServiceBench;benchmark?:Benchmark;metrics?:Metrics;text?:string;error?:string;note?:string;chat?:string}}
export interface ObjectRow<T=Record<string,unknown>> {id:string;kind:string;name:string;rev:number;modified:number;data:T}
export interface Asset {id:string;name:string;bytes:number;kind:string;created:number}
export interface Transfer {id:string;size:number;done:number;updated:number;reason:string;state:string;meta:Catalog;speed?:number;historyEntry?:number|null}
export interface System {
  managedStartup?:{phase:'runtime'|'model'|'loading'|'connecting';elapsedMs:number;done?:number;total?:number}
  gpuMonitor?:boolean;gpuMonitorSuspended?:boolean;
  commitAvailable?:number|null
  commitLimit?:number|null
  memoryReserve4k?:number
  memoryCheck?:{model:string;context:number;required:number;state:'ok'|'ram'|'commit'|'both'}|null
  threadProfiles:Record<string,number>;at:number;total:number;available:number;used:number;cpu:number|null;cores:number;threads:number;diskFree:number;diskTotal:number;engine:null|{backend:string;model:string;generation?:string;pid:number;threads:number;context:number;idle:number};portable:boolean;engineAvailable:boolean;runtime:string;os:string;version:string;webview:string;gpu?:{name:string;used:number;total:number;load:number;driver:string;temperature?:number;watts?:number};adapters:Array<{name:string;vendor:string;dedicated:number;shared:number;driver?:string;compute?:string;index:number}>}
export type ChatReasoning = import('./managed/logic').Reasoning | 'max'
export interface ServiceConnection {managed?:true;hybrid?:boolean;reasoning?:ChatReasoning|null;residentContext?:number|null;requestLimits?:{context:number;limit:number}|null;cloud?:boolean;resource?:string;host?:string;models?:string[];id:string;engine:string;port:number;model:string;authenticated:boolean;latency:number;tested:number;active:boolean;pending:boolean}
export interface DownloadSettings {parallel:number;mbps:number;binary:boolean;defer:boolean}
export interface PublishedRelease {
  version:string; tag:string; date:string; notes:string; preview:boolean; receipt:string
  installer?:import('./updates/installer').Installer|null
}
export interface UpdateInfo {
  auto:boolean; available:boolean; stale?:boolean; needsCheck?:boolean; dismissed:boolean
  version:string; checked?:number|null; latest?:PublishedRelease|null; guide?:PublishedRelease|null
}
export interface State {previousManaged?:{ticket:string;model:string};lightLaunch?:boolean;personalProfile?:boolean;personalCount?:number;startupFallback?:boolean;managedInstalled?:boolean;managedBusy?:boolean;contextSummary?:import('./chatcontext/logic').Marker|null;removedSpaces?:number;restored?:boolean;update:UpdateInfo;downloads:{waiting:string[];active:string[];settings?:DownloadSettings};hubFavorites?:string[];connection?:ServiceConnection;project:string;chat:string;profile:Profile;intro:boolean;settings:Settings;favorites:string[]|null;recent:string[]|null;spaces:Space[];projects:Project[];chats:Chat[];models:Model[];messages:Message[];hasEarlier?:boolean;notes:Note[];objects:ObjectRow[];assets:Asset[];jobs:Job[];stopped:boolean;paused:boolean;portable:boolean;catalog:Catalog[];usage:number;usageEstimated?:boolean;transfers:Transfer[]}
export interface EventData {received?:number;flushed?:number;kind:string;id:string;chat:string;project:string;message:string;text:string;offset?:number;savedThrough?:number;attempt?:number;phase?:'start'|'end';thinkingMs?:number;thinkingOnly?:boolean;done:number;size:number;speed:number;state:string;reason:string;time:number}
export type DialogName='intro'|'modelMemory'|'removeModel'|'profiles'|'profile'|'settings'|'newProject'|'newSpace'|'chooseProject'|'palette'|'history'|'help'|'confirm'|'renameChat'|'job'|'saveNote'|'import'|'download'|'delegate'|'coordinator'|'editAgent'|'guide'|'presets'|'viewNote'|'projects'|'chatPreview'|'backup'|'commands'
export interface Dialog {name:DialogName;data?:any}
export interface MemorySample {ramUsed:number;vramUsed?:number;watts?:number;gpu?:string}
export interface ServiceBench {at:number;hardware:Record<string,unknown>;model:string;variant:string;version:string;engine:string;context:number;maxTokens:number;prompt:string;samples:number;summary:{valid:boolean;elapsed:number;ttft:number;input:number;tps?:number};runs:Metrics[]}
export interface Trial {memory?:MemorySample[];id:string;elapsed:number;tps:number;ttft:number;prefill?:number;input:number;output:number;coldMs:number;error?:string;runs:Metrics[]}
export interface Benchmark {at:number;model:string;threads:number;context:number;engine:string;seed:number;samples:number;maxTokens:number;prompt:string;rows:Trial[];best?:string;used:number}
export interface Device {id:string;name:string;kind:'CPU'|'Vulkan'|'CUDA';free?:number;total?:number}
export interface DeviceList {prompt:string;items:Device[];issues:string[];cuda:boolean;cudaIncomplete?:boolean;packages:Catalog[];adapters:System['adapters'];advice?:Benchmark;effective:string}
