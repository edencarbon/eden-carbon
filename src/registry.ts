import {House,MessagesSquare,PanelsTopLeft,Box,Download,Puzzle,Monitor,Workflow,Library,Network,Layers3,Search,Activity,FolderOpen,NotebookText,Settings2,Boxes,GitCompareArrows,HardDrive,SquareUser,BookOpen,ListChecks,ChartSpline,Plug,FileBox,FileText,LifeBuoy,Command,Square,Pause,CirclePlus,SquareTerminal,Mic,Image,Languages,Clapperboard,AudioLines,Globe,Eye,CopyPlus,ScanText,Sparkles,Smartphone} from 'lucide-react'
import type {LucideIcon} from 'lucide-react'
import {commandRoute,draftShortcut} from './launch/intent'
import {serviceShortcut} from './triggers'
import {cardRoute,nocaCommand,nocaSuggestions,offerControl,type NocaCommand,type NocaControl} from './noca/command'
import {openNocaPanel} from './noca/SetupReturn'
import {guideDestination,phraseMatches,type PreferenceTarget} from './command-phrases'
import type {View,State,DialogName,Message} from './types'
import {tr} from './i18n'
import {go,open,action,newChat,current,setSettings,getChat,api,exportText,change,notify,confirmAction,route} from './client'
export const pages:Record<View,[string,LucideIcon,string]>={
 home:['Home',House,'Torna alle azioni rapide e alle attività del progetto corrente.'],
 chat:['Chat',MessagesSquare,'Con GGUF o Basalt gestito, «Usa la cronologia» include gli scambi recenti che entrano nel contesto. Premi Invio per inviare o aprire la conferma. Maiusc + Invio va a capo. Esc interrompe la risposta o la chiamata.'],
 spaces:['Spazi',PanelsTopLeft,'Seleziona un progetto. Le sue chat e le sue note restano separate dagli altri progetti.'],
 hub:['Model Hub',Box,'Prima di scaricare un modello controlla il profilo in Installati. Qui puoi anche importare un GGUF o aprire un modello Basalt in Connessioni.'],
 downloads:['Download',Download,'Per una voce, scegli «Rimuovi dalla cronologia». Se resta un file parziale, scegli «Nascondi dalla cronologia» e ritrovalo in «File parziali da recuperare». «Svuota cronologia» e «Rimuovi risultati» conservano i file. «Elimina file parziale» scarta i dati dopo la conferma.'],
 noca:['NVIDIA NOCA',SquareTerminal,'Segui «Prossima azione». Con Basalt pronto, scegli «Esamina collegamento» e poi «Collega e avvia NOCA». Il piano è solo testo. «Questo PC» mostra le finestre di Windows. «Schermi virtuali NOCA» apre i desktop Linux. «Ferma NOCA» chiude i desktop ed elimina i loro file temporanei.'],
 components:['Componenti',Puzzle,'Configura motori, CUDA, NVIDIA NOCA e strumenti creativi. Trovi i modelli in Model Hub.'],
 system:['Sistema',Monitor,'Controlla le risorse del PC. EDEN scarica dalla memoria il GGUF di chat dopo 15 minuti di inattività. Per liberare memoria subito, digita /libera in chat e scegli il modello.'],
 agents:['Agenti',Boxes,'In Profili scegli un ruolo, premi Assegna e prova Inserisci esempio. Trovi i risultati GGUF in Lavori e quelli di Basalt gestito in Profili → Risposte Basalt. Dopo la configurazione cerca Riprendi incarico nella stessa chat. Per un agente personalizzato, Elimina richiede conferma e conserva lavori e risposte. Per un agente integrato usa Nascondi. Per rivederlo scegli Mostra nascosti → Mostra in elenco.'],
 library:['Biblioteca',Library,'Scrivi e cerca note Markdown. Le versioni precedenti rimangono recuperabili.'],
 search:['Ricerca',Search,'Trova note, documenti e conversazioni nel progetto attivo.'],
 graph:['Grafo note',Network,'Esplora i collegamenti espliciti tra le note del progetto, per esempio [[Appunti]].'],
 map:['Mappa llama.cpp',Layers3,'Controlla quali parti del servizio sono attive e quali modelli sono disponibili.'],
 nodes:['Studio nodi',Workflow,'Collega una richiesta al modello e alla destinazione. Verifica prima di avviare.'],
 reports:['Report',NotebookText,'Ritrova risultati e prove salvati in Markdown.'],
 settings:['Impostazioni',Settings2,'Apri Generali per cambiare lingua. In Interfaccia scegli Essenziale o Avanzata. In Aspetto scegli tema, colore e Sfondo EDEN (Interattivo, Statico o Spento). In Chat e risposte regola contesto, limite di risposta e istruzioni del progetto.'],
 arena:['Model Arena',GitCompareArrows,'Confronta risposte locali sullo stesso input e verifica i tempi misurati.'],
 canvas:['Canvas',FileBox,'Disponi schede e collegamenti manuali su una tela indipendente dalle note.'],
 studio:['Studio creativo',Sparkles,'Genera immagini e video da testo, modifica file e crea scene 3D.'],
 backup:['Backup',HardDrive,'Salva progetti e ripristina una copia separata.'],
 connections:['Connessioni',Plug,'Per cambiare servizio, apri la connessione attiva e premi Scollega servizio. Con Basalt gestito da EDEN, Scollega chat lascia il modello in memoria. Ferma Basalt libera la memoria. Premi Scegli un servizio per collegare Basalt sul PC, un server già avviato o una chiave API.'],
 remote:['EDEN Remote',Smartphone,'Collega un dispositivo con HTTPS e autorizza ogni richiesta dal PC.'],
 live:['Live View',Eye,'Monitora l’output dei lavori autorizzati senza catturare il desktop.'],
 automations:['Automazioni',ListChecks,'Scegli i passaggi e approva il piano. Gli agenti lavorano in sequenza sul PC.'],
 bench:['Motori e GPU',ChartSpline,'Scegli CPU, Vulkan o CUDA e confronta le prestazioni. Trova Basalt, Strata e le connessioni locali.'],
 storage:['Archiviazione',HardDrive,'Verifica lo spazio richiesto dai dati dell’app.'],
 extensions:['Plugin e skill',Puzzle,'Gestisci plugin e skill locali o collega strumenti MCP al progetto.'],
 desktop:['Assistente desktop',ScanText,'Ritaglia una finestra o un’immagine e leggi il testo sul PC.'],
 voice:['Voce locale',Mic,'Detta con Whisper o Windows e ascolta il testo con Kokoro o Windows. Per parlare con un modello locale, apri Chat → Chiamata.'],
 research:['Ricerca web',Globe,'Cerca su Wikipedia e Crossref e salva le fonti che scegli.']
}
export const top:View[]=['home','chat','automations','studio','agents','spaces','hub','components','downloads']
export const extra:View[]=['library','search','graph','canvas','system','nodes','noca','map','bench','arena','voice','desktop','research','extensions','connections','remote','reports','storage','backup','settings']
export type CommandItem={id:string;name:string;icon:LucideIcon;category:string;help:string;aliases?:string;view?:View;run?:()=>unknown;task?:string;disabled?:string;usage?:string;control?:NocaControl;example?:string}
function pageCmd(v:View,id:string=v):CommandItem{const [name,icon,help]=pages[v];return {id,name,icon,help,view:v,category:'Sezioni',aliases:v}}
function dialogCmd(id:string,name:string,icon:LucideIcon,which:DialogName,help:string):CommandItem{return {id,name,icon,help,category:'Azioni',run:()=>open(which)}}
const task=(id:string,name:string,icon:LucideIcon,kind:string,help:string):CommandItem=>({id,name,icon,category:'Chat',task:kind,help})
const optional=(id:string,name:string,icon:LucideIcon,reason:string):CommandItem=>({id,name,icon,category:'Da configurare',help:reason,disabled:reason})
const networkRequired='La ricerca online con questo provider non è attiva. Puoi importare il testo dalla Biblioteca o cercare tra i documenti locali.'
export const toolsDirectoryEvent='eden:tools-directory'
export const registry:CommandItem[]=[
 {id:'nuova',name:'Nuova chat',icon:CirclePlus,category:'Chat',help:'Apre una conversazione vuota nel progetto attivo e conserva la precedente nella cronologia.',run:()=>newChat(),aliases:'new'},
 {id:'schermi',name:'Schermi',icon:Monitor,category:'Sezioni',aliases:'screens desktop display monitor lock schermo',help:'Seleziona un monitor e premi Mostra finestre per passare a un’app in Windows. Per l’anteprima premi Scegli cosa mostrare. Il mouse regola la vista. Esc interrompe il video. Gli agenti non ricevono accesso allo schermo.',run:()=>go('desktop','screens')},
 {id:'space-bin',name:'Cestino spazi',aliases:'folder workspace deleted spaces recover restore',icon:PanelsTopLeft,category:'Progetti',help:'Ripristina o elimina interi spazi e i relativi progetti.',run:()=>go('spaces','space-bin')},
 {id:'cestino',name:'Cestino progetti',aliases:'trash bin restore delete remove project',icon:PanelsTopLeft,category:'Progetti',help:'Ripristina o elimina i progetti rimossi dallo spazio corrente.',run:()=>go('spaces','trash')},
 pageCmd('home'),pageCmd('chat'),pageCmd('spaces','spazi'),pageCmd('library','biblioteca'),pageCmd('search','cerca'),pageCmd('graph','grafo'),pageCmd('canvas'),
 pageCmd('hub','modello'),
 {id:'installati',name:'I miei modelli',icon:FolderOpen,category:'Sezioni',help:'Cerca per nome in Model Hub → Installati. Se manca un file, controlla il profilo con Cambia profilo, ricollega il disco e premi Controlla i file locali. Se disponibile, usa Verifica e recupera. Per un file esterno scegli Importa GGUF.',run:()=>go('hub','installed')},
 pageCmd('downloads','download'),pageCmd('components','componenti'),pageCmd('system','sistema'),pageCmd('map','mappa'),pageCmd('bench','benchmark'),
 {...dialogCmd('libera','Libera memoria',HardDrive,'modelMemory','Scegli un modello in memoria e premi Libera VRAM o Libera RAM. Le chat e i file restano sul PC.'),example:'/libera',aliases:'unload release gguf basalt vram ram'},
 {id:'aggiornamenti',name:'Aggiornamenti',icon:Download,category:'Sistema',aliases:'updates version github',help:'Controlla le versioni pubblicate su GitHub.',run:()=>go('settings','updates')},
 {...pageCmd('automations'),aliases:'automatizza automate routine plan goal task agents pipeline sequence automatizar automatiser automatisieren'},
 pageCmd('nodes','nodi'),pageCmd('noca'),pageCmd('agents','agente'),pageCmd('reports','report'),pageCmd('settings','impostazioni'),{...pageCmd('backup'),example:'/backup'},pageCmd('storage'),
 dialogCmd('profilo','Profilo',SquareUser,'profile','Modifica solo il profilo locale. Il nome non rinomina i progetti.'),
 dialogCmd('cambia-profilo','Cambia profilo',SquareUser,'profiles','Ogni profilo ha i suoi modelli, le sue chat e i suoi progetti.'),
 {...dialogCmd('storia','Cronologia',MessagesSquare,'history','Cerca una chat del progetto. Per eliminarla usa il cestino accanto al titolo o il menu «…» della chat aperta. Controlla il titolo prima di confermare. Messaggi e bozza vengono eliminati definitivamente. Note, file, registro delle attività e backup restano disponibili.'),example:'/storia'},
 dialogCmd('preset','Preset',Settings2,'presets','Applica o salva un insieme di parametri per le richieste successive.'),
 dialogCmd('contesto','Contesto',Settings2,'settings','Apri Impostazioni avanzate per cambiare il contesto. Più token richiedono più memoria.'),
 dialogCmd('token','Limite risposta',Activity,'settings','In Impostazioni avanzate scegli il limite di risposta in token. Se disponibile, puoi regolare anche il ragionamento.'),
 dialogCmd('aiuto','Guida offline',LifeBuoy,'guide','Premi F1 su un controllo per leggerne la guida. Da 1110 px la barra laterale si apre per impostazione predefinita. Il pulsante in alto a sinistra la riduce o la espande. EDEN ricorda la scelta per profilo anche alla riapertura. Nelle finestre più strette o con la chat espansa il pulsante apre un menu temporaneo. Puoi anche premere Ctrl + Maiusc + B.'),
 {...dialogCmd('lavoro','Nuovo lavoro',CopyPlus,'delegate','Scegli un agente e scrivi l’obiettivo. Con un GGUF scegli Avvia. Per Basalt gestito da EDEN collega il modello, premi Controlla la richiesta e poi Conferma e avvia. Una chiave API della chat non alimenta gli agenti locali.'),example:'/lavoro'},
 {...dialogCmd('coordina','Coordina',Network,'coordinator','Scrivi un obiettivo dopo /coordina. Controlla il percorso suggerito e scegli come procedere.'),
  example:'/coordina',aliases:'coordinatore coordinator coordinate coordinar coordinador coordonner coordinateur koordinieren koordinator A01'},
 {id:'vault',name:'Scambio cartelle',icon:FolderOpen,category:'Biblioteca',aliases:'obsidian markdown import export cartella vault',help:'Controlla nomi, allegati e file esclusi prima di copiare.',run:()=>go('library','vault')},
 {id:'nota',name:'Nuova nota',icon:FileText,category:'Biblioteca',help:'Crea una bozza Markdown nel progetto.',run:()=>go('library','new')},
 {id:'file',name:'Allega file',icon:FileBox,category:'Chat',help:'Scegli un file di testo UTF-8 fino a 1 MB. L’app ne salva una copia nel progetto.',run:()=>go('chat','attach')},
 {id:'memoria',name:'Riferimenti',icon:Library,category:'Chat',help:'Digita @ per cercare note, allegati, chat e risorse del progetto. Premi Tab per confermare un riferimento. Esc chiude il menu.',run:()=>go('chat','refs')},
 {id:'trova-chat',name:'Trova nella chat',icon:Search,category:'Chat',aliases:'Ctrl+F F3 find in chat cerca messaggi',
  help:'Ctrl + F cerca nel testo visibile della chat. Puoi selezionare una frase prima di aprire la ricerca. Invio o F3 passano al risultato successivo. Con Maiusc torni indietro. Esc chiude la ricerca e lascia proseguire la risposta. Per estendere la ricerca carica i messaggi precedenti.',
  run:()=>{
   const page=route.get()
   if(page.view!=='chat')return go('chat','find')
   // Keep the current chat route, including an outstanding history jump.
   // Let the command dialog release focus before opening the find field.
   requestAnimationFrame(()=>{
    if(route.get()===page&&!document.querySelector('dialog[open]'))window.dispatchEvent(new Event('eden:find-chat'))
   })
  }},
 {id:'esporta',name:'Esporta chat',icon:Download,category:'Chat',help:'Salva la conversazione aperta come file Markdown in una destinazione scelta.',run:()=>exportChat()},
 {id:'pausa',name:'Pausa globale',icon:Pause,category:'Controllo',help:'Sospendi la coda e il lavoro in corso. Riprendendo il lavoro, il testo viene rigenerato.',run:()=>action('global',{action:'pause'})},
 {id:'stop',name:'Arresta tutto',icon:Square,category:'Controllo',help:'Ferma il motore, annulla le richieste in coda e mette in pausa i trasferimenti. Riabilita manualmente le attività.',run:()=>action('global',{action:'stop'})},
 {id:'offline',name:'Solo locale',icon:Monitor,category:'Controllo',help:'Blocca cataloghi e trasferimenti via Internet e scollega gli altri servizi. Le risposte locali continuano a funzionare.',run:()=>{
  const {profile}=current()
  if(profile.offline)return notify('Solo locale attivo')
  confirmAction(tr('Solo locale'),tr('Blocca cataloghi e trasferimenti via Internet e scollega gli altri servizi. Le risposte locali continuano a funzionare.'),tr('Attiva'),()=>{
   const next=current().profile
   if(next.id===profile.id&&!next.offline)return change('profile',{value:{...next,offline:true}},'Solo locale attivo')
  })
 }},
 task('riassumi','Riassumi',NotebookText,'Sintesi','Richiedi una sintesi del testo allegato.'),
 task('traduci','Traduci',Languages,'Traduzione','Indica la lingua di destinazione nel messaggio.'),
 task('studio','Tutor',BookOpen,'Studio','Ricevi spiegazioni con esempi dalle basi.'),
 task('codice','Codice',SquareTerminal,'Codice','Esamina codice o differenze testuali senza eseguirli.'),
 task('analizza','Analizza file',FileText,'Analisi file','Allega i dati e specifica quali informazioni vuoi estrarre.'),
 task('verifica','Verifica',Search,'Ricerca','Controlla i documenti allegati e segnala eventuali incertezze.'),
 {id:'flusso',name:'Nuovo flusso',icon:Workflow,category:'Studio',help:'Apri una tela per progettare un flusso locale.',run:()=>go('nodes','new')},
 {...pageCmd('research','fonti'),aliases:'web research sources search articoli papers wikipedia crossref'},
 {id:'deepresearch',name:'Ricerca approfondita',icon:BookOpen,category:'Biblioteca',aliases:'deep research sources evidence citations fonti citazioni verifica confronto report',help:'Confronta fonti e note del progetto e scrivi un report con riferimenti.',run:()=>go('research','deep')},
 ...['google','scrape','monitora'].map((id,i)=>optional(id,['Ricerca Google','Estrai dati web','Monitora fonti'][i],Globe,networkRequired)),
 {...pageCmd('connections','connessioni'),aliases:'api connetti connections conexiones connexions verbindungen servizio locale basalt strata ollama vllm lm studio'},
 {id:'basalt',name:'Gestisci Basalt',icon:Layers3,category:'Sezioni',example:'/basalt',
  help:'Apri Basalt in Connessioni. Se manca il motore gestito, apri la scheda di installazione in Componenti.',
  run:()=>current().managedInstalled?go('connections','managed'):go('components','basalt')},
 {id:'api-keys',name:'Chiavi API',icon:Plug,category:'Azioni',help:'Scegli il fornitore e inserisci la chiave solo nel campo dedicato. Leggi le condizioni. Se accetti, premi Carica modelli o Verifica accesso per Azure. Scegli il modello e premi Usa nella chat. Il fornitore può applicare costi.',aliases:'api keys anthropic claude chatgpt openai gemini google azure openrouter',run:()=>go('connections','api')},
 {id:'api-usage',name:'Utilizzo API',icon:ChartSpline,category:'Azioni',help:'Controlla i token di Chat e Arena per servizio e modello.',aliases:'api usage costi costs token budget consumo riepilogo costes costos coûts kosten',run:()=>go('connections','activity')},
 {id:'strumenti',name:'Strumenti',icon:Layers3,category:'Azioni',help:'Scegli una sezione o cerca uno strumento in tutte le sezioni. Premi Esc per tornare alla schermata precedente.',aliases:'tutti gli strumenti tools directory all tools sections directory elenco sezioni',run:()=>window.dispatchEvent(new Event(toolsDirectoryEvent))},
 {id:'gpu-monitor',name:'Monitoraggio GPU',icon:Monitor,category:'Azioni',help:'Gestisci le letture periodiche della GPU.',aliases:'gpu monitoring hardware nvml monitoraggio',run:()=>go('settings','hardware')},
 {...pageCmd('remote'),aliases:'remote phone telefono mobile pairing abbinamento https lan'},
 pageCmd('studio','studio-creativo'),
 {id:'genera',name:'Genera',icon:Sparkles,category:'Studio',help:'Usa un’istanza locale di ComfyUI. Potrai controllare il prompt prima di inviarlo.',aliases:'AI generate image video film comfyui wan stable diffusion',run:()=>go('studio','generation')},
 {id:'genera-immagine',name:'Genera immagine',icon:Image,category:'Studio',help:'Dal testo a un’immagine con Stable Diffusion e ComfyUI sul PC.',aliases:'text to image AI create image picture photo foto SD15',run:()=>go('studio','generate-image')},
 {id:'genera-video',name:'Genera video',icon:Clapperboard,category:'Studio',help:'Dal testo a un breve video con Wan 2.1 e ComfyUI sul PC.',aliases:'text to video AI generate create clip film video wan',run:()=>go('studio','generate-video')},
 {id:'immagine',name:'Modifica immagini',icon:Image,category:'Studio',help:'Componi ed esporta immagini e livelli.',aliases:'disegna ritocco image photo draw edit-image modifica-immagini',run:()=>go('studio','images')},
 {id:'video',name:'Modifica video e audio',icon:Clapperboard,category:'Studio',help:'Modifica una clip locale ed esporta una copia.',aliases:'montaggio film clip subtitles sottotitoli editor edit-video modifica-video',run:()=>go('studio','media')},
 {id:'audio',name:'Audio',icon:AudioLines,category:'Studio',help:'Apri Modifica video e audio per lavorare su una clip ed esportare una copia.',run:()=>go('studio','media')},
 {id:'3d',name:'3D',icon:Box,category:'Studio',help:'Componi una scena 3D ed esporta il risultato.',aliases:'mesh render glb obj stl',run:()=>go('studio','three')},
 {...pageCmd('desktop'),aliases:'desktop assistant text recognition screenshot OCR finestra riconoscimento ritaglia immagine'},
 {id:'visione',name:'Visione locale',icon:Eye,category:'Sezioni',help:'In Assistente desktop apri Visione locale. Scegli Descrivi l’immagine per Qwen3-VL o Rileva icone e indicatori per OmniParser. Copri i dati riservati e conferma l’analisi di una sola immagine sul PC.',run:()=>go('desktop','vision')},
 {...pageCmd('voice','voce'),aliases:'voice microphone microfono dictation dettatura whisper sapi speech ascolta'},
 {id:'plugin',name:'Plugin',icon:Puzzle,category:'Plugin e skill',help:pages.extensions[2],aliases:'estensioni extensions install plugins',run:()=>go('extensions','plugins')},
 {id:'skill',name:'Skill',icon:BookOpen,category:'Plugin e skill',help:'Aggiungi istruzioni riutilizzabili alle bozze.',aliases:'skills instructions markdown prompt',run:()=>go('extensions','skills')},
 {id:'mcp',name:'MCP',icon:Plug,category:'Plugin e skill',help:'Collega un server MCP e autorizza ogni chiamata.',aliases:'model context protocol server strumenti tools',run:()=>go('extensions','mcp')},
 {id:'squadra',name:'Squadra',icon:Boxes,category:'Agenti',example:'/squadra',
  help:'Scegli i ruoli e l’ordine dei passaggi della squadra con un modello GGUF.',aliases:'team hierarchy gerarchia delega dipendenze',run:()=>go('agents','team')},
 {id:'parallela',name:'Squadra parallela',icon:Network,category:'Agenti',example:'/parallela',
  help:'Configura più ruoli in parallelo su Basalt. Se manca il motore gestito, si apre la scheda in Componenti.',
  run:()=>current().managedInstalled?go('agents','parallel'):go('components','basalt')},
 {id:'incarichi',name:'Lavori',icon:ListChecks,category:'Agenti',example:'/incarichi',
  help:'Apri i lavori del progetto per verificare lo stato, leggere i risultati e rivedere le richieste di approvazione.',
  aliases:'jobs incarichi lavori tareas tâches aufträge',run:()=>go('agents','jobs')},
 {id:'live',name:'Live View',icon:Eye,category:'Agenti',help:pages.live[2],aliases:'job queue monitor log stato attività lavori coda registro',run:()=>go('agents','live')},
 {...pageCmd('arena','confronta'),example:'/confronta'}
]
const nocaGuide='In Chat digita /noca aiuto e premi Invio per scegliere un esempio modificabile. Per consultare lo stato usa /noca stato. Per vedere gli otto desktop usa /noca schermi.'
const controlLabels={
 status:['Stato NOCA','/noca stato','Controlla lo stato di NOCA nella chat.'],
 setup:['Configura NOCA','/noca setup','Controlla i requisiti e i pacchetti di NOCA prima di confermare.'],
 start:['Avvia NOCA','/noca avvia','Rivedi e conferma l’avvio di NOCA.'],
 stop:['Ferma NOCA','/noca ferma','Rivedi e conferma l’arresto di NOCA.'],
 plan:['Piano NOCA','/noca piano','Aggiungi un obiettivo dopo il comando. Potrai rivederlo prima di confermare.'],
}
function nocaItem(request:NocaCommand):CommandItem{
 const base=registry.find(item=>item.id==='noca')!
 if(request.kind==='open'||request.kind==='invalid')return base
 const common={icon:SquareTerminal,category:'NVIDIA NOCA'}
 if(request.kind==='help')return {...common,id:'noca-help',name:'Comandi NOCA',usage:tr('/noca aiuto'),help:nocaGuide,
  run:()=>open('help',{title:tr('Comandi NOCA'),text:tr(nocaGuide)})}
 if(request.kind==='pc')return {...common,id:'noca-pc',name:'Questo PC',icon:Monitor,usage:tr('/noca pc'),example:'/noca pc',
  help:'Apri Schermi per organizzare le finestre di Windows. Nessuna cattura automatica.',
  run:()=>go('desktop','screens')}
 if(request.kind==='screens'){
  const suffix=request.number ? ':'+request.number : ''
  return {...common,id:'noca-screens'+suffix,name:request.number?tr('Schermi virtuali NOCA')+' · '+request.number:'Schermi virtuali NOCA',
   usage:tr('/noca schermi')+(request.number?' '+request.number:''),
   help:'Apri gli schermi virtuali NOCA. Aggiungi un numero da 1 a 8 per sceglierne uno.',
   run:()=>openNocaPanel('screens',request.number)}
 }
 const {action,goal}=request.control
 if(action==='desk-start'||action==='desk-stop'){
  const start=action==='desk-start'
  return {...common,id:'noca-'+action+':'+goal,control:request.control,
   name:tr(start?'Avvia desktop {n}':'Ferma desktop {n}',{n:goal}),
   usage:tr(start?'/noca schermi {n} avvia':'/noca schermi {n} ferma',{n:goal}),
   help:start?'Controlla il numero e conferma l’avvio di un solo desktop Linux.':
    'Controlla il numero prima di confermare. Fermando il desktop perdi i suoi file temporanei.'}
 }
 const [name,usage,help]=controlLabels[action]
 return {...common,id:'noca-'+request.control.action,name,usage:tr(usage),help,control:request.control}
}
type LocalAction={command:CommandItem;extra:boolean;issue?:string;noca?:boolean}
export function serviceAction(text:string):LocalAction|undefined{
 const noca=nocaCommand(text)
 if(noca)return {command:nocaItem(noca),noca:true,extra:noca.kind==='invalid',issue:noca.kind==='invalid'?noca.issue:undefined}
 const shortcut=serviceShortcut(text)
 if(!shortcut)return
 const command=registry.find(item=>item.id===shortcut.id)
 if(command?.id==='coordina'){
  // Keep the text inside the explicit dialog callback, never in the command
  // id, a search result label, a native preference or a chat request.
  const goal=text.trim().replace(/^\S+\s*/u,'')
  const extra=goal.length>20000
  return {command:{...command,usage:tr('/coordina'),run:goal&&!extra?()=>open('coordinator',{goal}):command.run},
   extra,issue:extra?'Bozza troppo lunga':undefined}
 }
 if(command)return {command,extra:shortcut.extra,issue:shortcut.extra?
  ['api-keys','api-usage','connessioni','offline'].includes(command.id)
   ?'Usa il comando da solo. Inserisci le chiavi solo nel campo dedicato.'
   :'Usa il comando da solo. Per le istruzioni digita /aiuto.':undefined}
}
// Search-only vocabulary. These phrases find existing destinations. They must
// never turn a free-form chat message into a command or bypass confirmation.
const searchGoals: Record<string, string[]> = {
 chat: ['memoria della chat','usa la cronologia','chat memory','use chat history','memoria del chat','usar el historial','mémoire de la discussion','utiliser l’historique','chat-gedächtnis','chatverlauf verwenden'],
 nuova: ['inizia una chat','new conversation','nueva conversación','nouvelle conversation','neues gespräch'],
 storia: ['le mie chat','riapri chat','my chats','reopen chat','mis chats','historial de chat','mes discussions','historique des discussions','meine chats','chatverlauf'],
 modello: ['scarica un modello','cerca un modello','find a model','descargar un modelo','buscar un modelo','télécharger un modèle','chercher un modèle','modell herunterladen','modell suchen'],
 installati: ['trova i miei modelli','modelli locali','local models','mis modelos','modelos instalados','mes modèles','modèles installés','meine modelle','installierte modelle'],
 componenti: ['installa cuda','installa pytorch','install cuda','install pytorch','instalar cuda','installer cuda','cuda installieren','dipendenze','dependencies','dependencias','dépendances','abhängigkeiten'],
 libera: ['libera la memoria','scarica il modello dalla vram','unload a model','liberar memoria','libérer la mémoire','speicher freigeben'],
 download: ['lista download','historial de descargas','historique des téléchargements','downloadverlauf'],
 connessioni: ['collega un modello','connect a model','conectar un modelo','connecter un modèle','modell verbinden'],
 'api-keys': ['aggiungi chiave api','add api key','clave api','clé api','api-schlüssel'],
 voce: ['chiamata','parla con il modello','voice call','talk to the model','llamada de voz','appel vocal','sprachanruf'],
 token: ['ragionamento','livello di ragionamento','thinking effort','reasoning effort','razonamiento','raisonnement','denkaufwand'],
 lavoro: ['assegna un lavoro','delegate a job','asignar una tarea','confier une tâche','aufgabe zuweisen'],
 noca: ['desktop virtuali','virtual desktops','escritorios virtuales','bureaux virtuels','virtuelle desktops','configurar noca','configurer noca','noca einrichten'],
 schermi: ['questo pc','finestre del pc','this pc','pc windows','este equipo','mostrar ventanas','ce pc','afficher les fenêtres','dieser pc','fenster anzeigen'],
 'genera-immagine': ['crea un’immagine','crea immagine','generate an image','crear una imagen','créer une image','bild erstellen'],
 'genera-video': ['crea un video','crea video','generate a video','crear un vídeo','créer une vidéo','video erstellen'],
 impostazioni: ['cambia lingua','cambia colore','tema','change language','change theme','colors','cambiar idioma','cambiar tema','changer de langue','changer de thème','sprache ändern','design ändern'],
}
const fold=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').replace(/’/g,"'").toLowerCase()
const goals=Object.entries(searchGoals).flatMap(([id,phrases])=>phrases.map(phrase=>({id,phrase:fold(phrase)})))

export function searchCommands(s:State,q:string,enabledOnly=false){
 if(serviceShortcut(q)?.id==='coordina'){
  const action=serviceAction(q)
  return action&&!action.extra?[action.command]:[]
 }
 const noca=nocaCommand(q)
 if(noca){
  if(noca.kind!=='open'&&noca.kind!=='invalid'&&!(noca.kind==='screens'&&noca.number))return [nocaItem(noca)]
  const options=nocaSuggestions(q).map(verb=>nocaItem(typeof verb==='object'
   ? {kind:'control',control:verb} : verb==='help'||verb==='screens'||verb==='pc'
   ? {kind:verb} : {kind:'control',control:{action:verb,goal:''}}))
  // Enter on a number alone always selects the desktop, even when actions
  // for that slot are also offered by the command list.
  return noca.kind==='invalid'?options:[nocaItem(noca),...options]
 }
 const ids=[...(s.favorites||[]),...(s.recent||[])]
 const query=q.toLowerCase().trim().replace(/^\//,'')
 const shortcut=draftShortcut('/'+query)?.kind
 const service=serviceShortcut('/'+query)
 if(service?.extra&&q.trimStart().startsWith('/'))return []
 const terms=phraseMatches(query)
 // Keep the original query here. A leading slash belongs to the chat parser.
 const destination=guideDestination(q)
 if(destination){
  terms.partial.add(destination)
  terms.exact=destination
 }
 const plain=fold(query).replace(/\s+/gu,' ').replace(/[?!.,]+$/u,'').trim()
 if(plain.length>=2)for(const {id,phrase} of goals){
  if(phrase.startsWith(plain))terms.partial.add(id)
  if(phrase===plain)terms.exact??=id
 }
 const matches=(c:CommandItem)=>service?.id===c.id&&!service.extra || !!shortcut && commandRoute(c.id)===shortcut
 const rank=(c:CommandItem)=>{
  if(matches(c))return -4
  if(c.id===query)return -3
  if(c.id===terms.exact)return -2
  if(plain&&[c.name,tr(c.name)].some(title=>fold(title)===plain))return -1
  const i=ids.indexOf(c.id)
  return i<0?100:i
 }
 return registry.filter(c=>(!enabledOnly||!c.disabled)&&(matches(c)||terms.partial.has(c.id)||
   !query||!!plain&&fold([c.id,c.name,tr(c.name),c.aliases,c.help,tr(c.help)].join(' ')).includes(plain)))
   .sort((a,b)=>rank(a)-rank(b))
}
export function runCommand(c:CommandItem,preference?:PreferenceTarget){
 if(c.disabled)return open('help',{title:tr(c.name),text:tr(c.disabled)})
 // A card only exposes local controls. Do not retain its goal in favorites,
 // recent commands, route strings or any request to the native bridge.
 if(c.control){
  const owner=current(),control=c.control
  go('chat',cardRoute,page=>{
   const now=current()
   if(now?.project===owner.project&&now.chat===owner.chat&&now.profile.id===owner.profile.id)
    offerControl(page,owner,control)
  })
  return
 }
 if(c.usage)return c.run?.()
 if(c.id==='pausa'||c.id==='stop'){
  const owner=current().profile.id
  return confirmAction(tr(c.name),tr(c.help),tr(c.name),()=>{
   if(current().profile.id===owner)void c.run?.()
  })
 }
 void api('preferences',{key:'recent',value:[c.id,...(current().recent||[]).filter(s=>s!==c.id)].slice(0,8)}).catch(()=>{})
 if(c.view==='noca')return openNocaPanel()
 if(c.view==='settings'&&preference)return go('settings',preference)
 if(c.view)return go(c.view)
 if(c.task)return setSettings({task:c.task}).then(()=>{go('chat');notify(tr('Compito attivo · {name}',{name:tr(c.name)}))})
 return c.run?.()
}
// The snapshot is only the tail of the chat. Walk earlier pages without
// changing the visible conversation or the context sent to a model.
type HistoryPage={messages:Message[];hasEarlier:boolean}
const chatExportLimit=16_000_000 // UTF-8 bytes accepted by native export.text
const incompleteExport='Impossibile leggere tutta la conversazione. Riapri la chat e riprova.'
const changedExport='La chat è cambiata durante la lettura. Avvia di nuovo l’esportazione.'
let exportingChat=false
export async function exportChat(){
 if(exportingChat)return notify('Esportazione in corso')
 const s=current(), source=s&&getChat(s), origin=route.get()
 if(!source)throw Error(tr(changedExport))
 if(!s.messages.length)return notify('Nessun messaggio da esportare. La bozza resta nella chat.')
 const {project,chat}=s, {title,modified}=source
 const user=tr('Utente')
 function checkOwner(){
  const now=current(), active=now&&getChat(now)
  if(route.get()!==origin||!active||now.profile.id!==s.profile.id||now.project!==project||
     now.chat!==chat||active.title!==title||active.modified!==modified||now.hasEarlier!==s.hasEarlier||
     now.messages.length!==s.messages.length||now.messages.some((m,i)=>{
      const before=s.messages[i]
      return m.id!==before.id||m.seq!==before.seq||m.role!==before.role||m.status!==before.status||m.text!==before.text
     }))throw Error(tr(changedExport))
 }
 const encoder=new TextEncoder()
 const header='# '+title
 let bytes=encoder.encode(header).length
 let cursor=Infinity
 const seen=new Set<string>()
 const sections:string[]=[]
 function collect(messages:Message[]){
  // seq is global, so gaps are legitimate. Overlaps, duplicates and backwards
  // pages would make an export misleading or prevent the cursor advancing.
  for(let i=messages.length-1;i>=0;i--){
   const m=messages[i]
   if(!m||!Number.isSafeInteger(m.seq)||m.seq<=0||m.seq>=cursor||!m.id||seen.has(m.id)||
      !['user','assistant'].includes(m.role)||typeof m.text!=='string'||m.text.includes('\0'))
    throw Error(tr(incompleteExport))
   if(['queued','starting','running','streaming'].includes(m.status))
    throw Error(tr('Attendi la fine della risposta prima di esportare la chat.'))
   const author=m.role==='assistant'?'EDEN Carbon':user
   const status=m.status==='done'?'':' · '+tr('Messaggio incompleto')
   const section='\n\n## '+author+status+'\n\n'+m.text
   bytes+=encoder.encode(section).length
   if(bytes>chatExportLimit)throw Error(tr('La chat supera i 16 MB consentiti per il file Markdown. Nessun file esportato.'))
   sections.push(section)
   cursor=m.seq
   seen.add(m.id)
  }
 }
 exportingChat=true
 try{
  collect(s.messages)
  // A full snapshot from a client without hasEarlier is ambiguous. Probe
  // once instead of treating its 200 rows as the entire conversation.
  let probe=s.hasEarlier===undefined&&s.messages.length>=200
  let earlier=s.hasEarlier??probe
  if(earlier)notify('Esportazione in corso')
  while(earlier){
   if(!Number.isFinite(cursor))throw Error(tr(incompleteExport))
   checkOwner()
   const page=await api<HistoryPage>('chat.history',{project,chat,before:cursor})
    .catch(()=>{throw Error(tr(incompleteExport))})
   checkOwner()
   if(!Array.isArray(page?.messages)||typeof page.hasEarlier!=='boolean'||
      (!page.messages.length&&(!probe||page.hasEarlier)))throw Error(tr(incompleteExport))
   collect(page.messages)
   probe=false
   earlier=page.hasEarlier
  }
  checkOwner()
  // Only the native save dialog can choose a destination. Do not write a
  // partial file or report success if a page failed or the user cancels.
  await exportText(header+sections.reverse().join(''))
 }finally{exportingChat=false}
}
export const paletteIcon=Command
