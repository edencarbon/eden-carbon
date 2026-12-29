import {tr} from '../i18n'

// Static help only. The warning belongs to Docker Desktop. Never infer
// a distribution name or a change to the live NOCA session from it.
export function DockerDesktopHelp(){
 return <details className="noca-log" data-noca="docker-help">
  <summary>{tr('Docker Desktop segnala un errore WSL?')}</summary>
  <div className="column">
   <p>{tr('Se l’avviso indica EDEN-NOCA-…, puoi scegliere «{skip}» solo per quella distribuzione.',{skip:'Skip EDEN-NOCA-… WSL distro'})}</p>
   <p>{tr('Se ricompare, apri {path} in Docker Desktop. Disattiva solo l’integrazione della distribuzione «EDEN-NOCA-…» indicata.',{path:'Settings → Resources → WSL Integration'})}
    {' '}{tr('Se WSL la usa come distribuzione predefinita, controlla anche la casella di integrazione automatica.')}</p>
   <p>{tr('L’avviso riguarda l’integrazione WSL. NOCA usa il proprio Docker Engine. Per lo stato consulta «{session}» in EDEN. Non occorre inviare dati diagnostici o modificare altri sistemi.',{session:tr('Sessione NOCA')})}</p>
  </div>
 </details>
}
