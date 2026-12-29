import {Trash2} from 'lucide-react'
import {confirmAction, current, date, deleteConversation, getProject, route, selectChat, useStateData} from '../client'
import {localTitle, tr} from '../i18n'
import type {Chat} from '../types'
import {Button} from '../ui'
import './delete-chat.css'

export function DeleteChat({chat,menu,displayTitle}:{chat:Chat;menu?:()=>void;displayTitle?:string}){
  const s=useStateData()
  const title=displayTitle??localTitle(chat.title)
  function request(button:HTMLButtonElement){
    const page=route.get()
    const chatList=button.closest('.shelf-list,.history-chats,.easy-recents')
    const row=button.closest('.chat-list-item')
    const index=row&&chatList?Array.from(chatList.querySelectorAll('.chat-list-item')).indexOf(row):-1
    // Give identical titles enough context without exposing any draft text.
    const scope=[localTitle(getProject(s).name)]
    if(chat.modified>0)scope.push(tr('Ultima modifica')+' · '+date(chat.modified))
    confirmAction(tr('Eliminare la chat «{title}»?',{title}),
      scope.join(' · ')+'\n\n'+tr('I messaggi e la bozza verranno eliminati definitivamente. Note, file, registro delle attività e backup restano disponibili.'),
      tr('Elimina chat'),async()=>{
        await deleteConversation(s,chat)
        menu?.()
        if(page===route.get()&&page.view==='chat'&&s.chat===chat.id&&page.target?.startsWith('message:'))
          route.set({view:'chat'})
        requestAnimationFrame(()=>{
          const now=current()
          if(!document.hasFocus()||!now||
             now.profile.id!==s.profile.id||now.project!==s.project||route.get().view!==page.view)return
          const dialog=document.querySelector<HTMLDialogElement>('dialog[open][data-front]')
          if(dialog&&!dialog.querySelector('.history-chats'))return
          // Closing a nested dialog may leave focus on History itself. In
          // either case only restore focus if no other control has claimed it.
          if(document.activeElement!==document.body&&document.activeElement!==dialog)return
          // Keep the keyboard in the same part of a long filtered list. Never
          // land on the delete button for the next conversation.
          if(index>=0&&chatList?.isConnected&&(!dialog||dialog.contains(chatList))){
            const rows=chatList.querySelectorAll('.chat-list-item')
            const next=rows[Math.min(index,rows.length-1)]
              ?.querySelector<HTMLButtonElement>('button:not([data-delete-chat]):enabled')
            if(next){
              next.focus({preventScroll:true})
              next.scrollIntoView({block:'nearest',inline:'nearest'})
              return
            }
          }
          if(dialog)dialog.querySelector<HTMLInputElement>('input')?.focus()
          else document.querySelector<HTMLElement>('.shelf-search input, .chat-heading [data-chat-focus], .easy-recents header .button, .goal textarea')?.focus()
        })
      },message=>{
        if(message!=='La chat ha una richiesta in corso. Attendi o interrompila prima di eliminarla.')return
        return {
          title:tr('La chat «{title}» è ancora in uso',{title}),
          details:tr(message),ok:tr('Apri chat'),
          onAccept:async()=>{
            const now=current()
            if(!now||now.profile.id!==s.profile.id||now.project!==s.project||route.get()!==page||
               !now.chats.some(c=>c.id===chat.id))
              throw Error(tr('La chat è cambiata. Riapri la cronologia e riprova.'))
            await selectChat(chat.id)
            menu?.()
          },
        }
      })
  }
  return <Button className={menu?'delete-chat-action':'plain delete-chat-action'}
    label={menu?tr('Elimina chat'):tr('Elimina chat · {title}',{title})}
    hint={tr('Elimina chat')} aria-haspopup="dialog" data-delete-chat="" onClick={e=>request(e.currentTarget)}>
    <Trash2 size={16} aria-hidden/>{menu&&tr('Elimina chat')}
  </Button>
}
