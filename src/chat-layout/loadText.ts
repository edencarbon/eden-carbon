export async function loadText(file:File){
 if(file.size>1_000_000)throw Error('Scegli un file di testo entro 1 MB')
 const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
 if(!text.trim()||text.includes('\0'))throw Error('Il file è vuoto o non contiene testo UTF-8')
 return text
}
