import type {Plan, Run, Step} from '../plan'
import {bytes} from '../plan.ts'
import {sensitive} from '../saved.ts'

// Keep these instructions static. Locale selection cannot interpolate any
// user text, project data, file contents or untrusted model response.
const prompts = {
  en: 'Plan the goal above in English. Return only a JSON array of 1–8 steps, usually 2 or 3. Give each step one short, specific task. Each step sees only the goal and the previous result. Use only A01 planning, A02 supplied facts, A03 code review, A04 visual descriptions, A05 verification, A06 writing. No tools, web, files or credentials. Example [{"agent":"A02","task":"List the known facts."},{"agent":"A05","task":"Identify gaps in the list."}]',
  it: 'Pianifica l’obiettivo in italiano. Rispondi solo con un array JSON di 1–8 passaggi, di solito 2 o 3. Assegna un compito breve e concreto a ogni passaggio. Ogni agente vede solo l’obiettivo e il risultato precedente. Usa solo A01 pianificazione, A02 dati forniti, A03 revisione codice, A04 descrizioni visive, A05 verifica, A06 scrittura. Escludi strumenti, web, file e credenziali. Esempio [{"agent":"A02","task":"Elenca i fatti noti."},{"agent":"A05","task":"Individua le lacune nell’elenco."}]',
  es: 'Planifica el objetivo en español. Devuelve solo un array JSON de 1–8 pasos, normalmente 2 o 3. Asigna una tarea breve y concreta a cada paso. Cada agente ve solo el objetivo y el resultado anterior. Usa solo A01 planificación, A02 datos aportados, A03 revisión de código, A04 descripciones visuales, A05 verificación, A06 redacción. Excluye herramientas, web, archivos y credenciales. Ejemplo [{"agent":"A02","task":"Enumera los hechos conocidos."},{"agent":"A05","task":"Identifica qué falta en la lista."}]',
  fr: 'Prépare le plan en français. Renvoie uniquement un tableau JSON de 1 à 8 étapes, en général 2 ou 3. Attribue une tâche courte et précise à chaque étape. Chaque agent voit seulement l’objectif et le résultat précédent. Utilise uniquement A01 planification, A02 faits fournis, A03 revue de code, A04 descriptions visuelles, A05 vérification, A06 rédaction. Exclus les outils, le web, les fichiers et les identifiants. Exemple [{"agent":"A02","task":"Liste les faits connus."},{"agent":"A05","task":"Repère les lacunes de la liste."}]',
  de: 'Plane das Ziel auf Deutsch. Gib nur ein JSON-Array mit 1–8 Schritten aus, meist 2 oder 3. Formuliere je Schritt eine kurze, konkrete Aufgabe. Jeder Agent sieht nur das Ziel und das vorige Ergebnis. Nutze nur A01 Planung, A02 vorliegende Fakten, A03 Codeprüfung, A04 Bildbeschreibungen, A05 Prüfung, A06 Text. Keine Werkzeuge, Internetzugriffe, Dateien oder Zugangsdaten. Beispiel [{"agent":"A02","task":"Liste die bekannten Fakten auf."},{"agent":"A05","task":"Finde Lücken in der Liste."}]',
}
const invalid = 'Il modello non ha restituito un piano valido. Riprova o crea i passaggi a mano.'
const unsafe = 'La proposta contiene credenziali o caratteri invisibili. Nessun passaggio importato.'
const maxResponse = 200_000 // 8 × 4,000 bytes even with verbose JSON escapes, plus framing.

function suspect(text:string) {
  return sensitive(text) || /[\ud800-\udfff]/u.test(text) ||
    sensitive(text.normalize('NFKC').replace(/[\u200c\u200d\ufe00-\ufe0f]/gu,''))
}

export function proposal(project:string, goal:string, locale:string):Plan {
  if (typeof goal !== 'string' || !goal.trim()) throw Error('Scrivi un obiettivo per preparare l’anteprima.')
  if (bytes(goal.trim()) > 8000) throw Error('L’obiettivo supera 8.000 byte.')
  if (suspect(goal)) throw Error('Rimuovi le credenziali e i caratteri invisibili dall’obiettivo.')
  const lang = typeof locale === 'string' ? locale.toLowerCase().split(/[-_]/,1)[0] : ''
  const task = Object.hasOwn(prompts,lang) ? prompts[lang as keyof typeof prompts] : prompts.en
  return {project,goal,note:null,saveNote:false,steps:[{agent:'A01',task}]}
}

// A history display hint, never a proof of approval or a reason to run a task.
export function isProposalRun(run:Run):boolean {
  return run?.note === null && run.noteId === null && run.saveNote === false &&
    Array.isArray(run.steps) && run.steps.length === 1 && run.steps[0]?.agent === 'A01' &&
    Object.values(prompts).includes(run.steps[0].task)
}

// JSON.parse keeps just the last occurrence of a duplicate key. In the closed
// schema every valid row has exactly two string fields, so any extra member
// separator outside a JSON string means a duplicate or a nested object.
function memberCount(text:string) {
  let quoted = false
  let count = 0
  for (let i=0; i<text.length; i++) {
    if (quoted && text[i] === '\\') i++
    else if (text[i] === '"') quoted = !quoted
    else if (!quoted && text[i] === ':') count++
  }
  return count
}

// Filter obvious executable payloads, not ordinary discussion of code.
// The real capability boundary is the text-only result plus fresh review.
function machineInput(text:string) {
  const s = text.normalize('NFKC').replace(/[\u200c\u200d\ufe00-\ufe0f]/gu,'')
  if (/^(?:\{|\[|#!|[$%>]\s+|PS\s+[^>]*>\s*)|```|~~~|<\/?(?:tool(?:_call)?|function(?:_call)?|mcp|script|iframe|a|img)\b/i.test(s)) return true
  if (/(?:^|[\s|,{])["']?(?:tools?|tool_calls?|function_call|arguments|command|mcp|saveNote|consent)["']?\s*[:=]/i.test(s)) return true
  if (/\b(?:javascript|vbscript|ms-appinstaller)\s*:\s*\S|\b(?:file|shell|mcp|powershell|cmd)\s*:\/\/|\bdata\s*:[^,\s]*,/i.test(s)) return true
  if (/(?:^|https?:\/\/|[a-z]:[\\/]|\\\\)\S+\.(?:exe|msi|msix|bat|cmd|ps1|vbs|scr|lnk|hta|sh)\b/i.test(s)) return true
  if (/^(?:powershell|pwsh|cmd|bash|sh|zsh|wscript|cscript|mshta|curl|wget|sudo|iex|iwr|irm|invoke-expression|invoke-webrequest|start-process|remove-item)(?:\.exe)?(?:\s|$)/i.test(s)) return true
  if (/^(?:rm|chmod|chown|rmdir|echo|cat|ls|mkdir|reg|schtasks|del)\s+(?:--?\S|[~./\\$]|[a-z]:[\\/])|^(?:get|set|invoke|new|write|start|stop|remove)-[a-z]+\b/i.test(s)) return true
  if (/^(?:python[\d.]*|py|node|ruby|perl|php|dotnet)(?:\.exe)?\s+(?:--?\S|["']?\S+\.(?:py|js|mjs|rb|pl|php|dll)\b)/i.test(s)) return true
  return /^(?:git|npm|npx|pnpm|yarn|pip3?|cargo|docker|winget|choco)\s+(?:--?\S|install|add|run|exec|clone|status|checkout|fetch|pull|push|build|test|start|publish|remove|update|upgrade)\b/i.test(s)
}

function step(agent:unknown, task:unknown):Step {
  if (typeof agent !== 'string' || !/^A0[1-6]$/.test(agent) || typeof task !== 'string') throw Error(invalid)
  if (suspect(task)) throw Error(unsafe)
  const clean = task.trim()
  if (!clean || bytes(clean) > 4000 || /[\r\n\u2028\u2029]/.test(task)) throw Error(invalid)
  if (machineInput(clean)) throw Error(invalid)
  return {agent,task:clean}
}

// Small models sometimes return one plain assignment per line. Only the exact
// A01: task shape is accepted, without bullets, comments or partial recovery.
function lines(text:string):Step[] {
  const list = text.split(/\r?\n/)
  if (list.length > 8) throw Error(invalid)
  return list.map(line=>{
    const row = /^(A0[1-6]): (.+)$/.exec(line)
    if (!row || /\bA0[1-6]:/.test(row[2])) throw Error(invalid)
    return step(row[1],row[2])
  })
}

export function parseProposal(text:string):Step[] {
  if (typeof text !== 'string' || text.length > maxResponse || bytes(text) > maxResponse) throw Error(invalid)
  if (sensitive(text)) throw Error(unsafe)
  const body = text.trim()
  if (!body) throw Error(invalid)
  if (body.startsWith('A')) return lines(body)
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(body)
  const raw = fence ? fence[1].trim() : body
  if (!raw.startsWith('[')) throw Error(invalid)
  let data:unknown
  try { data = JSON.parse(raw) } catch { throw Error(invalid) }
  if (!Array.isArray(data) || data.length < 1 || data.length > 8 || memberCount(raw) !== data.length*2) {
    throw Error(invalid)
  }
  return data.map((item:unknown)=>{
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).length !== 2 ||
        !Object.hasOwn(item,'agent') || !Object.hasOwn(item,'task')) throw Error(invalid)
    const row = item as Record<string,unknown>
    return step(row.agent,row.task)
  })
}
