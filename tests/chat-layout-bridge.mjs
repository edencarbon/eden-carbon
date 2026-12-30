// Plain, in-memory sample data. The browser test never opens a user profile.
export function layoutFixture({replyUsage=false}={}){
  const profile={mode:'advanced',locale:'it',name:'Andrea',zoom:100,theme:'dark',accent:'default',offline:true}
  const answers=[
    'Vorrei confrontare due profili prima di registrare il podcast. Quali dati devo raccogliere?',
    'Usa lo stesso testo e lo stesso microfono per entrambi. Misura il tempo di risposta e la memoria usata, poi ascolta le due registrazioni allo stesso volume.',
    'Il profilo A usa 24 GB e genera 185 token al secondo. B ne usa 22 e genera 210. Quale tengo?',
    '**Sceglierei il profilo B.** Libera 2 GB di memoria e genera 25 token in più al secondo.\n\n| Profilo | Velocità | Memoria |\n| --- | ---: | ---: |\n| A | 185 token/s | 24 GB |\n| **B** | **210 token/s** | **22 GB** |\n\nSe la voce ti sembra naturale anche in B, salvalo come profilo principale.',
  ]
  return {
    project:'Podcast',model:'Qwen3-VL 4B',profile,
    names:['Confronto dei profili','Domande per gli ospiti','Musica e pause','Idee per la copertina','Calendario editoriale','Intervista in studio','Nuovo microfono','Checklist di registrazione','Test della voce','Episodio pilota','Scaletta della prima stagione','Appunti sulle tracce','Scegliere una sigla','Idee per il lancio','Impostazioni del mixer','Note del produttore','Esempi di introduzione','Intervista con la redazione','Prima bozza','Verifica dei livelli','Riepilogo','Lista delle cose da ricontrollare prima di pubblicare',...Array.from({length:52},(_,i)=>'Episodio '+(52-i))],
    messages:answers.map((text,i)=>({id:(411+i).toString(16).padStart(32,'0'),seq:i,role:i%2?'assistant':'user',text,
      status:'done',created:Date.now()-1e5*(4-i),meta:i===1&&replyUsage?{
        managed:true,external:true,cloud:false,backend:'Basalt',model:'Mistral 5 Nano MXFP4',
        prompt:2345,cachedPrompt:1234,output:512,reasoning:75,total:2857,duration:4768,ttft:620
      }:i%2?{backend:'CPU',total:191,prompt:98,output:93}:{}})),
    variants:{base:profile,light:{theme:'light',accent:'ocean',locale:'en',mode:'simple'},
      leaf:{theme:'dark',accent:'leaf',locale:'it',mode:'simple'},de:{theme:'light',accent:'amber',locale:'de',mode:'advanced'},
      fr:{theme:'dark',accent:'amethyst',locale:'fr',mode:'simple'},es:{theme:'dark',accent:'rose',locale:'es',mode:'advanced'}},
  }
}
