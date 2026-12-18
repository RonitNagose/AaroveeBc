import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarDays, Check, ChevronRight, ClipboardList, Edit3, Eye, EyeOff,
  ExternalLink, KeyRound, LayoutDashboard, LockKeyhole, LogOut, Menu, Plus, Search, Trophy,
  Trash2, UserRoundPlus, Users, X
} from 'lucide-react'
import { api, type AdminUser, type BCGroup, type Member } from './lib/api'

let wheelAudioContext:AudioContext|null=null
function unlockWheelSound(){
  if(typeof window==='undefined'||!window.AudioContext)return
  try{
    wheelAudioContext??=new window.AudioContext()
    if(wheelAudioContext.state!=='running'){
      const oscillator=wheelAudioContext.createOscillator()
      const gain=wheelAudioContext.createGain()
      gain.gain.value=0
      oscillator.connect(gain);gain.connect(wheelAudioContext.destination)
      oscillator.start();oscillator.stop(wheelAudioContext.currentTime+0.01)
      void wheelAudioContext.resume().catch(()=>{})
    }
  }catch{}
}
function playWheelTick(){
  const context=wheelAudioContext
  if(!context||context.state!=='running')return
  const now=context.currentTime
  const oscillator=context.createOscillator()
  const gain=context.createGain()
  oscillator.type='triangle'
  oscillator.frequency.setValueAtTime(1450,now)
  oscillator.frequency.exponentialRampToValueAtTime(720,now+0.028)
  gain.gain.setValueAtTime(0.0001,now)
  gain.gain.exponentialRampToValueAtTime(0.075,now+0.003)
  gain.gain.exponentialRampToValueAtTime(0.0001,now+0.035)
  oscillator.connect(gain);gain.connect(context.destination)
  oscillator.start(now);oscillator.stop(now+0.04)
}
function playWinnerCelebration(){
  const context=wheelAudioContext
  if(!context||context.state!=='running')return
  const notes=[523.25,659.25,783.99,1046.5,1318.5]
  const now=context.currentTime
  notes.forEach((frequency,index)=>{
    const start=now+index*0.11
    const oscillator=context.createOscillator()
    const gain=context.createGain()
    oscillator.type='sine'
    oscillator.frequency.setValueAtTime(frequency,start)
    gain.gain.setValueAtTime(0.0001,start)
    gain.gain.exponentialRampToValueAtTime(0.11,start+0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001,start+0.42)
    oscillator.connect(gain);gain.connect(context.destination)
    oscillator.start(start);oscillator.stop(start+0.44)
  })
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'}).format(new Date(`${value}T12:00:00`))
}
function toLocalDateTimeInput(value?:string|null) {
  if(!value)return ''
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))return ''
  const local=new Date(date.getTime()-date.getTimezoneOffset()*60000)
  return local.toISOString().slice(0,16)
}
function groupEndDate(startDate:string,duration:number) {
  const start=new Date(`${startDate}T00:00:00.000Z`)
  return new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+duration,0)).toISOString().slice(0,10)
}
function formatAmount(value:number) {
  return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value)
}

export default function App() {
  const adminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
  const [groups,setGroups] = useState<BCGroup[]>([])
  const [authStatus,setAuthStatus] = useState<'loading'|'signed-out'|'ready'>('loading')
  const [admin,setAdmin] = useState<AdminUser|null>(null)
  const [view,setView] = useState<'dashboard'|'group'|'member'>('dashboard')
  const [selectedId,setSelectedId] = useState('')
  const [activeTab,setActiveTab] = useState('Overview')
  const [modal,setModal] = useState<'create'|'edit'|'member'|'delete'|'password'|null>(null)
  const [memberToEdit,setMemberToEdit] = useState<Member|null>(null)
  const [search,setSearch] = useState('')
  const [toast,setToast] = useState('')
  const [mobileNav,setMobileNav] = useState(false)
  const [rulesSaving,setRulesSaving] = useState(false)

  useEffect(()=>{
    if(!adminRoute||authStatus!=='loading')return
    api.session()
      .then(async({user})=>{
        if(!user){setAuthStatus('signed-out');return}
        const data=await api.groups()
        setAdmin(user);setGroups(data);setAuthStatus('ready')
      })
      .catch(()=>setAuthStatus('signed-out'))
  },[adminRoute,authStatus])

  const selected=groups.find(g=>g.id===selectedId)
  const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(''),2600)}
  const openGroup=(id:string)=>{setSelectedId(id);setActiveTab('Overview');setView('group')}
  const openMemberView=(id:string)=>{setSelectedId(id);setView('member')}

  const saveGroup=async(event:React.FormEvent<HTMLFormElement>,existing?:BCGroup)=>{
    event.preventDefault();const data=new FormData(event.currentTarget)
    const payload={name:String(data.get('name')),amount:Number(data.get('amount')),winningAmount:Number(data.get('winningAmount')||0),type:String(data.get('type')),startDate:String(data.get('startDate')),duration:Number(data.get('duration')),description:String(data.get('description')||''),rules:existing?.rules||[],groupPassword:String(data.get('groupPassword')||'')}
    try {
      if(existing){
        const updated=await api.updateGroup(existing.id,payload)
        setGroups(gs=>gs.map(g=>g.id===existing.id?updated:g))
        notify('Group information updated')
      } else {
        const created=await api.createGroup(payload)
        setGroups(gs=>[created,...gs])
        notify('BC group created')
      }
      setModal(null)
    } catch(error) { notify(error instanceof Error?error.message:'Could not save group') }
  }
  const deleteGroup=async()=>{if(!selected)return;try{await api.deleteGroup(selected.id);setGroups(gs=>gs.filter(g=>g.id!==selected.id));setModal(null);setView('dashboard');notify('Group deleted')}catch(error){notify(error instanceof Error?error.message:'Could not delete group')}}
  const saveMember=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!selected)return
    const data=new FormData(event.currentTarget), name=memberToEdit?.isSystemMember?'Altraverse':String(data.get('name')).trim(), phone=String(data.get('phone')||''), sponsorMemberId=String(data.get('sponsorMemberId')||''), rankValue=String(data.get('manualRank')||'').trim(), manualRank=rankValue?Number(rankValue):null
    if(!name)return
    try {
      const updated=memberToEdit?await api.updateMember(selected.id,memberToEdit.id,{name,phone,sponsorMemberId,manualRank}):await api.createMember(selected.id,{name,phone,sponsorMemberId,manualRank})
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      setModal(null);setMemberToEdit(null);notify(memberToEdit?'Member updated':'Member added')
    }catch(error){notify(error instanceof Error?error.message:'Could not save member')}
  }
  const removeMember=async(memberId:string)=>{try{const updated=await api.deleteMember(selectedId,memberId);setGroups(gs=>gs.map(g=>g.id===selectedId?updated:g));notify('Member removed')}catch(error){notify(error instanceof Error?error.message:'Could not remove member')}}
  const selectWinnerDraft=async(memberId:string)=>{
    if(!selected)return
    try{
      const updated=await api.selectWinner(selected.id,memberId)
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      notify('Winner draft saved privately')
    }catch(error){notify(error instanceof Error?error.message:'Could not select winner');throw error}
  }
  const scheduleWinner=async(scheduledAt:string|null)=>{
    if(!selected)return
    try{
      const updated=await api.scheduleWinner(selected.id,scheduledAt)
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      notify(scheduledAt?'Live winner spin scheduled':'Live winner spin schedule cleared')
    }catch(error){notify(error instanceof Error?error.message:'Could not schedule the winner spin');throw error}
  }
  const checkWinnerSchedule=useCallback(async()=>{
    const updated=await api.groups()
    setGroups(updated)
  },[])
  const correctWinner=async(winnerId:string,replacementMemberId:string,reason:string)=>{
    if(!selected)return
    try{
      const updated=await api.correctWinner(selected.id,{winnerId,replacementMemberId,reason})
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      notify('Winner correction saved to audit history')
    }catch(error){notify(error instanceof Error?error.message:'Could not record winner correction');throw error}
  }
  const removeWinner=async(winnerId:string)=>{
    if(!selected)return
    try{
      const updated=await api.deleteWinner(selected.id,winnerId)
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      notify('Winner removed from history')
    }catch(error){notify(error instanceof Error?error.message:'Could not remove winner');throw error}
  }
  const saveRules=async(rules:string[])=>{
    if(!selected)return
    setRulesSaving(true)
    try{
      const updated=await api.updateGroupRules(selected.id,rules)
      setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      notify('Group rules saved')
    }catch(error){notify(error instanceof Error?error.message:'Could not save group rules')}
    finally{setRulesSaving(false)}
  }
  const signOut=()=>{
    api.logout().catch(error=>notify(error instanceof Error?error.message:'Could not sign out'))
      .finally(()=>{setAdmin(null);setGroups([]);setAuthStatus('signed-out')})
  }
  const changePassword=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    const data=new FormData(event.currentTarget)
    try {
      await api.changePassword(String(data.get('currentPassword')),String(data.get('newPassword')))
      setModal(null);setAdmin(null);setGroups([]);setAuthStatus('signed-out')
    }catch(error){notify(error instanceof Error?error.message:'Could not change password')}
  }

  if(!adminRoute)return <MemberPasswordLogin/>
  if(authStatus==='loading')return <div className="flex min-h-screen items-center justify-center text-sm text-[#7d8798]">Connecting to Altraverse BC Service…</div>
  if(authStatus==='signed-out')return <MemberPasswordLogin/>

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-[#172033]">
      {view==='member' ? null : (
        <>
          <aside className={`${mobileNav?'translate-x-0':'-translate-x-full'} fixed inset-y-0 left-0 z-40 w-[248px] bg-[#10182b] text-white transition-transform lg:translate-x-0`}>
            <div className="flex h-20 items-center px-6"><div className="mr-3 flex h-9 w-9 items-center justify-center rounded-xl bg-[#5d5fef] font-bold">BC</div><div><div className="font-semibold">Altraverse BC Service</div><div className="text-[11px] text-slate-400">Committee workspace</div></div><button className="ml-auto lg:hidden" onClick={()=>setMobileNav(false)}><X size={20}/></button></div>
            <nav className="mt-5 px-3">
              <button onClick={()=>setView('dashboard')} className="mb-1 flex h-11 w-full items-center rounded-lg bg-[#242d42] px-3 text-sm"><LayoutDashboard size={18} className="mr-3"/>Dashboard</button>
              <button onClick={()=>setModal('password')} className="mb-1 flex h-11 w-full items-center rounded-lg px-3 text-sm text-slate-400 hover:bg-[#1a2336] hover:text-white"><KeyRound size={18} className="mr-3"/>Password</button>
            </nav>
            <div className="absolute bottom-5 left-3 right-3"><div className="mb-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"><div className="mb-2 text-xs text-slate-400">Admin workspace</div><button onClick={()=>groups[0]&&openMemberView(groups[0].id)} className="flex w-full items-center text-sm text-slate-200">Preview member view<ExternalLink size={14} className="ml-auto"/></button></div>
              <div className="flex items-center px-2"><div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1b76b] text-xs font-bold text-[#5c3a11]">{(admin?.name||'Administrator').split(' ').map(x=>x[0]).slice(0,2).join('')}</div><div className="ml-3 min-w-0 flex-1"><div className="truncate text-sm">{admin?.name||'Administrator'}</div><div className="text-xs text-slate-400">Administrator</div></div></div>
            </div>
          </aside>
          <main className="lg:ml-[248px]">
            <header className="flex h-20 items-center border-b border-[#e8ecf3] bg-white px-5 lg:px-8"><button className="mr-3 lg:hidden" onClick={()=>setMobileNav(true)}><Menu size={22}/></button>
              <div className="relative hidden max-w-[360px] flex-1 sm:block"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9ba5b7]"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search groups or members..." className="h-10 w-full rounded-lg border border-[#e3e7ef] bg-[#fafbfc] pl-10 pr-4 text-sm outline-none focus:border-[#7779ef]"/></div>
              <div className="ml-auto flex items-center gap-3"><button onClick={signOut} aria-label="Sign out" title="Sign out" className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-100 text-red-600 hover:bg-red-50"><LogOut size={18}/></button><button onClick={()=>setModal('create')} className="flex h-10 items-center rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white shadow-sm"><Plus size={17} className="mr-2"/>Create New Group</button></div>
            </header>

      {view==='dashboard' && (
        <div className="p-5 lg:p-8">
          <div className="mb-7"><h1 className="text-[26px] font-bold tracking-tight">Good morning, {admin?.name.split(' ')[0]||'there'}</h1><p className="mt-1 text-sm text-[#7d8798]">Here’s what’s happening with your BC groups.</p></div>
          <Stats groups={groups}/>
          <div className="mt-8 flex items-end justify-between"><div><h2 className="text-lg font-bold">My BC Groups</h2><p className="mt-1 text-sm text-[#8a94a5]">{groups.length} groups in your workspace</p></div></div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {groups.filter(g=>g.name.toLowerCase().includes(search.toLowerCase())).map(group=>(
              <GroupCard key={group.id} group={group} onOpen={()=>openGroup(group.id)} onEdit={()=>{setSelectedId(group.id);setModal('edit')}} onDelete={()=>{setSelectedId(group.id);setModal('delete')}}/>
            ))}
          </div>
        </div>
      )}

      {view==='group' && selected && (
        <div className="p-5 lg:p-8">
          <button onClick={()=>setView('dashboard')} className="mb-4 flex items-center text-sm text-[#7d8798]"><ChevronRight size={16} className="mr-1 rotate-180"/>Back to dashboard</button>
          <div className="rounded-2xl border border-[#e5e9f0] bg-white p-5 shadow-[0_2px_12px_rgba(16,24,43,.03)] lg:p-6">
            <div className="flex flex-col justify-between gap-5 sm:flex-row">
              <div><div className="flex items-center gap-3"><h1 className="text-2xl font-bold">{selected.name}</h1><Status status={selected.status}/></div>
                <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm md:grid-cols-4 xl:grid-cols-8"><Info label="Participation amount" value={formatAmount(selected.amount)}/><Info label="Winning price" value={formatAmount(selected.winningAmount)}/><Info label="Group password" value={selected.groupPassword||'Set by editing group'}/><Info label="Group type" value={selected.type}/><Info label="Start date" value={formatDate(selected.startDate)}/><Info label="End date" value={formatDate(groupEndDate(selected.startDate,selected.duration))}/><Info label="Duration" value={`${selected.duration} months`}/><Info label="Members" value={`${selected.members.length} people`}/></div>
              </div><button onClick={()=>setModal('edit')} className="h-10 self-start rounded-lg border border-[#dde2ea] px-3 text-sm font-semibold"><Edit3 size={15} className="mr-2 inline"/>Edit Group</button>
            </div>
            <div className="mt-6 flex flex-wrap gap-1 border-t border-[#edf0f4] pt-3">{['Overview','Members','Winner Management','Rules','Settings'].map(tab=><button key={tab} onClick={()=>setActiveTab(tab)} className={`rounded-md px-3 py-2 text-sm ${activeTab===tab?'bg-[#eef0ff] font-semibold text-[#6264df]':'text-[#7e8797] hover:text-[#172033]'}`}>{tab}</button>)}</div>
          </div>
          {activeTab==='Overview'&&<OverviewTab group={selected}/>}
          {activeTab==='Members'&&<div className="mt-5 rounded-xl border border-[#e5e9f0] bg-white"><div className="flex items-center justify-between border-b border-[#edf0f4] p-5"><div><h3 className="font-bold">Group Members</h3><p className="mt-1 text-sm text-[#8a94a5]">{selected.members.length} members</p></div><button onClick={()=>{setMemberToEdit(null);setModal('member')}} className="flex h-10 items-center rounded-lg bg-[#6264df] px-3 text-sm font-semibold text-white"><UserRoundPlus size={16} className="mr-2"/>Add Member</button></div><MembersTable members={selected.members} winnerMemberIds={selected.excludedMemberIds??[]} onEdit={m=>{setMemberToEdit(m);setModal('member')}} onRemove={removeMember}/></div>}
          {activeTab==='Winner Management'&&<WinnerManagementTab group={selected} onSelect={selectWinnerDraft} onSchedule={scheduleWinner} onCheckSchedule={checkWinnerSchedule} onCorrect={correctWinner} onRemoveWinner={removeWinner}/>}
          {activeTab==='Rules'&&<RulesTab group={selected} saving={rulesSaving} save={saveRules}/>}
          {activeTab==='Settings'&&<SettingsTab edit={()=>setModal('edit')} remove={()=>setModal('delete')} memberView={()=>openMemberView(selected.id)}/>}
        </div>
      )}
          </main>
        </>
      )}

      {view==='member'&&selected&&<MemberView group={selected} onExit={()=>setView('dashboard')}/>}
      {view==='member'&&!selected&&<div className="flex min-h-screen items-center justify-center">Select a group to preview its member view.</div>}

      {view!=='member'&&modal&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#10182b]/40 p-4 backdrop-blur-[2px]" onMouseDown={e=>e.target===e.currentTarget&&setModal(null)}>
          {modal==='delete'?<div className="w-full max-w-[420px] rounded-2xl bg-white p-6 shadow-xl"><div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600"><Trash2 size={20}/></div><h2 className="text-lg font-bold">Delete {selected?.name}?</h2><p className="mt-2 text-sm text-[#7d8798]">This permanently removes the group and all its member information.</p><div className="mt-6 flex justify-end gap-2"><button onClick={()=>setModal(null)} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button onClick={deleteGroup} className="h-10 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white">Delete Group</button></div></div>
          :modal==='member'?<form onSubmit={saveMember} className="max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold">{memberToEdit?'Edit member':'Add member'}</h2><button type="button" onClick={()=>setModal(null)}><X size={20}/></button></div><label className="mb-2 block text-sm font-semibold">Member name</label><input required name="name" defaultValue={memberToEdit?.name} placeholder="Enter member name" disabled={memberToEdit?.isSystemMember} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df] disabled:bg-[#f7f8fa]"/><label className="mb-2 mt-4 block text-sm font-semibold">Phone number <span className="font-normal text-[#9aa3b2]">(optional)</span></label><input name="phone" defaultValue={memberToEdit?.phone} placeholder="+91 98765 43210" className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/>{!memberToEdit?.isSystemMember&&<SponsorMembersInput key={memberToEdit?.id??'new-member'} members={selected?.members??[]} currentMemberId={memberToEdit?.id} initialSponsorId={selected?.members.find(member=>member.id!==memberToEdit?.id&&member.sponsorMemberNames?.includes(memberToEdit?.name??''))?.id}/>} {memberToEdit?.isSystemMember?<p className="mt-4 rounded-lg bg-[#fafbfc] p-3 text-sm text-[#7d8798]">Altraverse’s name and Rank 1 are fixed.</p>:<><label htmlFor="manual-rank" className="mb-2 mt-4 block text-sm font-semibold">Rank from 2 <span className="font-normal text-[#9aa3b2]">(optional)</span></label><input id="manual-rank" name="manualRank" type="number" min="2" max="999999" step="1" defaultValue={memberToEdit?.manualRank?Math.max(2,memberToEdit.manualRank):''} placeholder="Auto by referred-member count" className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/><p className="mt-1 text-xs text-[#8a94a5]">Manual ranks start at 2. Leave blank to calculate rank from referred members.</p></>}<div className="mt-6 flex justify-end gap-2"><button type="button" onClick={()=>setModal(null)} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">{memberToEdit?'Save Changes':'Add Member'}</button></div></form>
          :modal==='password'?<PasswordForm onSubmit={changePassword} onClose={()=>setModal(null)}/>
          :<GroupForm existing={modal==='edit'?selected:undefined} onSubmit={saveGroup} onClose={()=>setModal(null)} />}
        </div>
      )}
      {toast&&<div className="toast fixed bottom-5 right-5 z-[60] flex items-center rounded-lg bg-[#172033] px-4 py-3 text-sm text-white shadow-xl"><Check size={16} className="mr-2 text-[#80d5ad]"/>{toast}</div>}
    </div>
  )
}

function Status({status}:{status:BCGroup['status']}) {
  const styles={Active:'bg-emerald-50 text-emerald-700',Upcoming:'bg-amber-50 text-amber-700',Completed:'bg-slate-100 text-slate-600'}
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${styles[status]}`}>{status}</span>
}
function Info({label,value}:{label:string,value:string}) {
  return <div><div className="text-[11px] text-[#98a1b1]">{label}</div><div className="mt-0.5 font-semibold text-[#313b50]">{value}</div></div>
}
function Stats({groups}:{groups:BCGroup[]}) {
  const cards=[
    {label:'Total BC Groups',value:groups.length,icon:Users,color:'bg-[#eceeff] text-[#6264df]',change:'+2 this month'},
    {label:'Total Members',value:groups.reduce((n,g)=>n+g.members.length,0),icon:UserRoundPlus,color:'bg-[#eaf8f3] text-[#43a67b]',change:'+5 this month'},
    {label:'Active Groups',value:groups.filter(g=>g.status==='Active').length,icon:CalendarDays,color:'bg-[#fff4e7] text-[#dc8b36]',change:'Currently running'},
    {label:'Completed Groups',value:groups.filter(g=>g.status==='Completed').length,icon:Check,color:'bg-[#eef5fb] text-[#5788ad]',change:'All settled'},
  ]
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">{cards.map(c=>{const Icon=c.icon;return <div key={c.label} className="rounded-xl border border-[#e7ebf2] bg-white p-3 shadow-[0_2px_10px_rgba(16,24,43,.025)] sm:p-5"><div className="flex items-start justify-between gap-1"><div className="min-w-0"><p className="text-[11px] leading-tight text-[#8993a4] sm:text-sm">{c.label}</p><p className="mt-2 text-2xl font-bold leading-none sm:text-[28px]">{c.value}</p></div><div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-10 sm:w-10 ${c.color}`}><Icon size={16} className="sm:hidden"/><Icon size={19} className="hidden sm:block"/></div></div><p className="mt-3 text-[10px] text-[#a0a7b4] sm:mt-4 sm:text-xs">{c.change}</p></div>})}</div>
}
function GroupCard({group,onOpen,onEdit,onDelete}:{group:BCGroup,onOpen():void,onEdit():void,onDelete():void}) {
  return <div className="rounded-xl border border-[#e5e9f0] bg-white p-5 shadow-[0_2px_10px_rgba(16,24,43,.025)]">
    <div className="flex items-start justify-between"><button onClick={onOpen} className="text-left"><h3 className="font-bold">{group.name}</h3><p className="mt-1 text-sm text-[#6264df]">{formatAmount(group.amount)}</p></button><Status status={group.status}/></div>
    <div className="mt-5 grid grid-cols-2 gap-3 rounded-lg bg-[#fafbfc] p-3 text-xs"><div><span className="text-[#9aa3b2]">Members</span><b className="block mt-1">{group.members.length}</b></div><div><span className="text-[#9aa3b2]">Duration</span><b className="block mt-1">{group.duration} months</b></div><div><span className="text-[#9aa3b2]">Start date</span><b className="block mt-1">{formatDate(group.startDate)}</b></div></div>
    <div className="mt-4 flex gap-2 border-t border-[#edf0f4] pt-4"><button onClick={onOpen} className="h-9 flex-1 rounded-lg bg-[#6264df] text-xs font-semibold text-white">View Group</button><button onClick={onEdit} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e1e5ec]" title="Edit"><Edit3 size={15}/></button><button onClick={onDelete} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e1e5ec] text-red-500" title="Delete"><Trash2 size={15}/></button></div>
  </div>
}
function MembersTable({members,winnerMemberIds,onEdit,onRemove}:{members:Member[];winnerMemberIds:string[];onEdit(m:Member):void;onRemove(id:string):void}) {
  if(!members.length)return <Empty icon={<Users size={22}/>} title="No members yet" text="Add the first member to this BC group."/>
  const orderedMembers=sortMembersBySponsorCount(members)
  return <div className="p-3 sm:p-4"><div className="overflow-hidden rounded-xl border border-[#e8ecf3] bg-white shadow-[0_2px_10px_rgba(16,24,43,.025)]"><div className="hidden grid-cols-[minmax(220px,1.1fr)_minmax(200px,1fr)_auto] items-center gap-5 border-b border-[#edf0f4] bg-[#fafbfe] px-5 py-3 text-[10px] font-bold uppercase tracking-[.12em] text-[#929bad] sm:grid"><span>Member</span><span>Sponsor &amp; standing</span><span className="pr-1 text-right">Actions</span></div>{orderedMembers.map((m,index)=>{
    const rank=memberRank(members,m), sponsors=m.sponsorMemberNames??[], hasWon=winnerMemberIds.includes(m.id)
    return <div key={m.id} className="grid gap-3 border-b border-[#f0f2f6] px-4 py-4 transition-colors last:border-0 hover:bg-[#fcfcff] sm:grid-cols-[minmax(220px,1.1fr)_minmax(200px,1fr)_auto] sm:items-center sm:gap-5 sm:px-5">
      <div className="flex min-w-0 items-center"><div className={`mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-4 ring-white ${m.isSystemMember?'bg-[#fff2d8] text-[#956b21]':'bg-[#eef0ff] text-[#5659cf]'}`}>{m.name.split(' ').map(x=>x[0]).slice(0,2).join('')}</div><div className="min-w-0"><div className="flex min-w-0 items-center gap-2"><b className="block truncate text-sm font-semibold text-[#202a3e]">{m.name}</b>{m.isSystemMember&&<span className="rounded-full border border-[#f2e2bd] bg-[#fff9ec] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#9a712c]">Host</span>}{hasWon&&<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700" title="Winner" aria-label="Winner"><Check size={13}/></span>}</div><span className="mt-1 block truncate text-xs text-[#8993a4]">{m.phone||(m.isSystemMember?'Default group member':'No phone number')}</span></div></div>
      <div className="min-w-0 rounded-lg bg-[#f8f9fc] px-3 py-2.5 sm:bg-transparent sm:px-0 sm:py-0"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#929bad]">Referred by <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[10px] text-[#687286] sm:bg-[#f3f4f8]">{sponsors.length}</span></span><span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${rank?'bg-[#eeefff] text-[#5e60d8]':'bg-slate-100 text-slate-500'}`}>{rank?`Rank ${rank}`:'No rank'}</span></div>{sponsors.length?<ol className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1">{sponsors.map((sponsor,sponsorIndex)=><li key={`${sponsorIndex}-${sponsor}`} className="max-w-full break-words text-xs text-[#465168]">{sponsorIndex>0&&<span className="mr-2 text-[#c1c7d2]">·</span>}{sponsor}</li>)}</ol>:<span className="mt-1 block text-xs text-[#9aa3b2]">No sponsor assigned</span>}</div>
      <div className="flex items-center justify-between border-t border-[#f0f2f6] pt-3 sm:justify-end sm:border-0 sm:pt-0"><span className="text-[10px] font-semibold uppercase tracking-wide text-[#a0a8b5] sm:hidden">Member {String(index+1).padStart(2,'0')}</span><div className="flex gap-2"><button onClick={()=>onEdit(m)} className="rounded-lg border border-[#e3e7ef] px-3 py-2 text-xs font-semibold text-[#6264df] transition hover:border-[#c9cbfa] hover:bg-[#f7f7ff]">Edit</button>{!m.isSystemMember&&<button onClick={()=>onRemove(m.id)} className="rounded-lg border border-[#f1dddd] px-3 py-2 text-xs font-semibold text-[#cf6262] transition hover:border-[#e8bcbc] hover:bg-[#fff8f8]">Remove</button>}</div></div>
    </div>
  })}</div></div>
}

function SponsorMembersInput({initialSponsorId,members,currentMemberId}:{initialSponsorId?:string;members:Member[];currentMemberId?:string}) {
  const [sponsorId,setSponsorId]=useState(initialSponsorId??'')
  const [draft,setDraft]=useState('')
  const [isOpen,setIsOpen]=useState(false)
  const matches=members.filter(member=>member.id!==currentMemberId&&(!draft.trim()||member.name.toLocaleLowerCase().includes(draft.trim().toLocaleLowerCase())))
  return <div className="mt-4">
    <label htmlFor="sponsor-member-entry" className="mb-2 block text-sm font-semibold">Referred By</label>
    <div className="relative">{!sponsorId?<>
      <input id="sponsor-member-entry" value={draft} onFocus={()=>setIsOpen(true)} onChange={event=>{setDraft(event.target.value);setIsOpen(true)}} onKeyDown={event=>{if(event.key==='Escape')setIsOpen(false);if(event.key==='Enter'&&isOpen&&matches.length){event.preventDefault();setSponsorId(matches[0].id);setDraft('');setIsOpen(false)}}} maxLength={120} placeholder="Search existing members" autoComplete="off" className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/>
      {isOpen&&<ul className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-[#dde2ea] bg-white py-1 shadow-lg">{matches.length>0?matches.map(member=><li key={member.id}><button type="button" onClick={()=>{setSponsorId(member.id);setDraft('');setIsOpen(false)}} className="w-full px-3 py-2 text-left text-sm hover:bg-[#f5f7fb]">{member.name}</button></li>):<li className="px-3 py-2 text-sm text-[#8a94a5]">{members.length===0?'No existing members in this group yet.':'No matching members.'}</li>}</ul>}
    </>:<div className="flex h-11 items-center justify-between rounded-lg border border-[#dde2ea] bg-[#fafbfc] px-3 text-sm"><span className="font-medium text-[#30384b]">{members.find(member=>member.id===sponsorId)?.name}</span><button type="button" onClick={()=>{setSponsorId('');setIsOpen(false)}} aria-label="Remove sponsor" className="text-[#8a94a5] hover:text-red-500"><X size={16}/></button></div>}
    </div>
    <p className="mt-1 text-xs text-[#8a94a5]">Choose who referred this member. The new member will be listed under them.</p>
    {sponsorId&&<input type="hidden" name="sponsorMemberId" value={sponsorId}/>}
    <p className="mt-3 rounded-lg border border-dashed border-[#dde2ea] px-3 py-3 text-center text-xs text-[#98a1b1]">{sponsorId?'The new member will appear under the selected sponsor.':'No sponsor selected'}</p>
  </div>
}

function sortMembersBySponsorCount(members:Member[]) {
  return [...members].sort((a,b)=>{
    const rankDifference=(memberRank(members,a)??Infinity)-(memberRank(members,b)??Infinity)
    return rankDifference||((b.sponsorMemberNames?.length??0)-(a.sponsorMemberNames?.length??0))
  })
}

function memberRank(members:Member[],member:Member) {
  if(member.isSystemMember||member.name.toLocaleLowerCase()==='altraverse')return 1
  if(Number.isInteger(member.manualRank)&&Number(member.manualRank)>0)return Math.max(2,Number(member.manualRank))
  const sponsorCount=member.sponsorMemberNames?.length??0
  if(sponsorCount<=0)return null
  return 2+members.filter(other=>!other.isSystemMember&&other.name.toLocaleLowerCase()!=='altraverse'&&(other.sponsorMemberNames?.length??0)>sponsorCount).length
}

function WinnerManagementTab({group,onSelect,onSchedule,onCheckSchedule,onCorrect,onRemoveWinner}:{group:BCGroup,onSelect(id:string):Promise<void>,onSchedule(scheduledAt:string|null):Promise<void>,onCheckSchedule():Promise<void>,onCorrect(winnerId:string,replacementMemberId:string,reason:string):Promise<void>,onRemoveWinner(winnerId:string):Promise<void>}) {
  const [query,setQuery]=useState('')
  const [showOptions,setShowOptions]=useState(false)
  const [isSelecting,setIsSelecting]=useState(!group.winnerDraft||!group.members.some(member=>member.id===group.winnerDraft?.memberId))
  const [saving,setSaving]=useState(false)
  const [savingSchedule,setSavingSchedule]=useState(false)
  const [scheduleDate,setScheduleDate]=useState(()=>toLocalDateTimeInput(group.winnerScheduleAt))
  const [scheduleMode,setScheduleMode]=useState<'none'|'scheduled'>(()=>group.winnerScheduleAt?'scheduled':'none')
  const [countdownNow,setCountdownNow]=useState(Date.now())
  const [correctionTarget,setCorrectionTarget]=useState<BCGroup['currentWinner']>(null)
  const [winnerToRemove,setWinnerToRemove]=useState<BCGroup['currentWinner']>(null)
  const [replacementMemberId,setReplacementMemberId]=useState('')
  const [correctionReason,setCorrectionReason]=useState('')
  const [correcting,setCorrecting]=useState(false)
  const [removingWinner,setRemovingWinner]=useState(false)
  const [error,setError]=useState('')
  const members=group.members
  const winners=group.winners||[]
  const corrections=group.winnerCorrections||[]
  useEffect(()=>{if(!group.winnerDraft&&!group.activeWinnerSpin)setIsSelecting(true)},[group.winnerDraft,group.activeWinnerSpin])
  const selectedMember=group.winnerDraft?members.find(member=>member.id===group.winnerDraft?.memberId):undefined
  const currentWinner=group.currentWinner
  const currentMonthWinners=winners.filter(winner=>winner.monthNumber===group.currentMonthNumber).sort((a,b)=>a.publishedAt.localeCompare(b.publishedAt))
  const excludedIds=new Set(group.excludedMemberIds||winners.flatMap(winner=>[winner.originalMemberId,winner.memberId]))
  const eligible=members.filter(member=>!excludedIds.has(member.id))
  const matches=eligible.filter(member=>member.name.toLowerCase().includes(query.trim().toLowerCase()))
  const previousWinners=[...winners].filter(winner=>winner.monthNumber!==group.currentMonthNumber).sort((a,b)=>b.monthNumber-a.monthNumber||b.publishedAt.localeCompare(a.publishedAt))
  const draftIsCurrent=group.winnerDraft?.monthNumber===group.currentMonthNumber
  useEffect(()=>setScheduleDate(toLocalDateTimeInput(group.winnerScheduleAt)),[group.winnerScheduleAt])
  useEffect(()=>setScheduleMode(group.winnerScheduleAt?'scheduled':'none'),[group.winnerScheduleAt])
  useEffect(()=>{
    if(!group.winnerScheduleAt)return
    const timer=window.setInterval(()=>setCountdownNow(Date.now()),1000)
    return()=>window.clearInterval(timer)
  },[group.winnerScheduleAt])
  useEffect(()=>{
    const scheduledAt=group.winnerScheduleAt
    const refreshAt=scheduledAt?Date.parse(scheduledAt):group.activeWinnerSpin?Date.parse(group.activeWinnerSpin.startedAt)+group.activeWinnerSpin.durationMs:null
    if(refreshAt===null)return
    const timer=window.setTimeout(()=>{void onCheckSchedule().catch(()=>{})},Math.max(0,refreshAt-Date.now()))
    return()=>window.clearTimeout(timer)
  },[group.winnerScheduleAt,group.winnerDraft?.memberId,group.activeWinnerSpin?.id,group.activeWinnerSpin?.startedAt,group.activeWinnerSpin?.durationMs,onCheckSchedule])

  const changeSelection=()=>{setQuery('');setShowOptions(true);setIsSelecting(true)}
  const selectMember=async(member:Member)=>{
    setSaving(true);setError('')
    try{await onSelect(member.id);setQuery('');setShowOptions(false);setIsSelecting(false)}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not save the draft selection')}
    finally{setSaving(false)}
  }
  const saveSchedule=async(value:string)=>{
    setSavingSchedule(true);setError('')
    try{await onSchedule(new Date(value).toISOString())}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not schedule the live spin')}
    finally{setSavingSchedule(false)}
  }
  const chooseScheduleMode=async(mode:'none'|'scheduled')=>{
    setScheduleMode(mode)
    if(mode==='scheduled')return
    setScheduleDate('')
    if(!group.winnerScheduleAt)return
    setSavingSchedule(true);setError('')
    try{await onSchedule(null)}
    catch(reason){setScheduleMode('scheduled');setScheduleDate(toLocalDateTimeInput(group.winnerScheduleAt));setError(reason instanceof Error?reason.message:'Could not clear the live spin schedule')}
    finally{setSavingSchedule(false)}
  }
  const recordCorrection=async()=>{
    if(!correctionTarget)return
    setCorrecting(true);setError('')
    try{
      await onCorrect(correctionTarget.id,replacementMemberId,correctionReason.trim())
      setCorrectionTarget(null);setReplacementMemberId('');setCorrectionReason('')
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not record correction')}
    finally{setCorrecting(false)}
  }
  const removeWinner=async()=>{
    if(!winnerToRemove)return
    setRemovingWinner(true);setError('')
    try{
      await onRemoveWinner(winnerToRemove.id)
      if(winnerToRemove.id===currentWinner?.id){setIsSelecting(true);setQuery('');setShowOptions(false)}
      setWinnerToRemove(null)
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not remove winner')}
    finally{setRemovingWinner(false)}
  }

  return <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
    {group.activeWinnerSpin&&<div className="lg:col-span-2"><WinnerWheel members={group.members} winner={null} spin={group.activeWinnerSpin}/></div>}
    <section className="rounded-xl border border-[#e5e9f0] bg-white p-5 shadow-[0_2px_12px_rgba(16,24,43,.03)] lg:p-6">
      <div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff5df] text-[#a97927]"><Trophy size={21}/></div><div><h2 className="font-bold">Select This Month’s Winner</h2><p className="mt-1 text-sm text-[#8a94a5]">Choose an eligible member from {group.name}.</p></div></div>

      <div className="mt-6 border-t border-[#edf0f4] pt-5"><p className="text-sm font-semibold text-[#313b50]">Winner spin date and time</p><p className="mt-1 text-xs text-[#8a94a5]">Set the announcement time now. You can choose the winner separately.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><select aria-label="Winner spin schedule" value={scheduleMode} disabled={Boolean(group.activeWinnerSpin)||savingSchedule} onChange={event=>void chooseScheduleMode(event.target.value as 'none'|'scheduled')} className="h-10 rounded-lg border border-[#dde2ea] bg-white px-3 text-sm"><option value="none">None</option><option value="scheduled">Set date and time</option></select>{scheduleMode==='scheduled'&&<input aria-label="Winner spin date and time" type="datetime-local" min={toLocalDateTimeInput(new Date().toISOString())} value={scheduleDate} disabled={Boolean(group.activeWinnerSpin)||savingSchedule} onChange={event=>{const value=event.target.value;setScheduleDate(value);if(value&&new Date(value).getTime()>Date.now())void saveSchedule(value)}} className="h-10 rounded-lg border border-[#dde2ea] px-3 text-sm disabled:bg-[#f7f8fa]"/>}</div>{savingSchedule&&<p className="mt-2 text-xs text-[#8a94a5]">Saving schedule…</p>}{group.winnerScheduleAt&&scheduleMode==='scheduled'&&<p className="mt-2 text-xs font-medium text-emerald-700">Scheduled for {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(group.winnerScheduleAt))} · {Date.parse(group.winnerScheduleAt)>countdownNow?`starts in ${formatWinnerCountdown(Date.parse(group.winnerScheduleAt)-countdownNow)}`:'starting now'}</p>}{!selectedMember&&group.winnerScheduleAt&&Date.parse(group.winnerScheduleAt)<=countdownNow&&<p className="mt-1 text-xs font-medium text-amber-700">Select the winner to start the live spin.</p>}</div>

      {selectedMember&&<div className="mt-6 rounded-xl border border-[#ead9ae] bg-[linear-gradient(120deg,#fffaf0,#f8f6ff)] p-4"><div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#94702f]"><LockKeyhole size={14}/>Private selection · Admin only</div><div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f4e8c8] font-bold text-[#8b6724]">{selectedMember.name.split(' ').map(part=>part[0]).slice(0,2).join('')}</div><div className="min-w-0 flex-1"><p className="truncate text-lg font-bold text-[#263047]">{selectedMember.name}</p><p className="text-xs text-[#8a94a5]">Selected for Month {group.winnerDraft?.monthNumber}</p></div><span className="rounded-full bg-[#f3e7c7] px-2.5 py-1 text-xs font-bold text-[#8b6724]">Draft</span></div><button type="button" disabled={saving} onClick={changeSelection} className="mt-4 h-9 rounded-lg border border-[#ded6c0] bg-white px-3 text-sm font-semibold text-[#6e5b35] hover:bg-[#fffdf7] disabled:cursor-not-allowed disabled:opacity-50">Change Selection</button></div>}

      {!group.activeWinnerSpin&&isSelecting&&eligible.length>0&&<div className="mt-6"><label htmlFor="winner-member-search" className="mb-2 block text-sm font-semibold">Search eligible members</label><div className="relative"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9ba5b7]"/><input id="winner-member-search" value={query} disabled={saving} onFocus={()=>setShowOptions(true)} onChange={event=>{setQuery(event.target.value);setShowOptions(true)}} placeholder="Type a member’s name…" autoComplete="off" className="h-11 w-full rounded-lg border border-[#dde2ea] bg-white pl-10 pr-3 text-sm outline-none focus:border-[#6264df] disabled:bg-[#f7f8fa]"/></div>{showOptions&&<div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-[#e5e9f0] bg-white shadow-sm">{matches.length?matches.map(member=><button type="button" key={member.id} disabled={saving} onClick={()=>void selectMember(member)} className="flex w-full items-center gap-3 border-b border-[#f0f2f6] px-3 py-2.5 text-left last:border-0 hover:bg-[#f6f7ff] disabled:opacity-50"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#eef0ff] text-xs font-bold text-[#6264df]">{member.name.split(' ').map(part=>part[0]).slice(0,2).join('')}</span><span className="text-sm font-medium text-[#273248]">{member.name}</span></button>):<p className="px-3 py-4 text-sm text-[#8a94a5]">No matching eligible members in this group.</p>}</div>}</div>}
      {members.length>0&&eligible.length===0&&<p className="mt-6 rounded-lg border border-[#edf0f4] bg-[#fafbfc] p-4 text-sm font-medium text-[#7d8798]">No eligible members remain. Every member of this group has already won.</p>}
      {members.length===0&&<p className="mt-6 rounded-lg border border-[#edf0f4] bg-[#fafbfc] p-4 text-sm text-[#7d8798]">Add members to this group before selecting a winner.</p>}

      {error&&<p role="alert" className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>

    <div className="grid gap-5">
      <section className="rounded-xl border border-[#e5e9f0] bg-white p-5"><div className="flex items-center gap-2"><Trophy size={17} className="text-[#a97927]"/><h3 className="font-bold">This Month’s Winners ({currentMonthWinners.length})</h3></div>{currentMonthWinners.length?<div className="mt-3 divide-y divide-[#ead9ae]">{currentMonthWinners.map(winner=><div key={winner.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0 flex-1"><p className="font-semibold text-[#30384b]">{winner.name}{winner.corrected&&<span className="ml-2 rounded-full bg-[#eeeaff] px-2 py-0.5 text-[10px] font-bold text-[#6550a5]">Corrected</span>}</p><p className="mt-1 text-xs text-[#8a94a5]">Month {winner.monthNumber} · Published {formatDate(winner.publishedAt.slice(0,10))}</p></div><button type="button" onClick={()=>{setCorrectionTarget(winner);setReplacementMemberId('');setCorrectionReason('');setError('')}} className="shrink-0 text-xs font-semibold text-[#6264df]">Edit</button><button type="button" onClick={()=>setWinnerToRemove(winner)} className="shrink-0 text-xs font-semibold text-red-500">Remove</button></div>)}</div>:<p className="mt-3 rounded-lg bg-[#fafbfc] p-3 text-sm text-[#8a94a5]">No winner has been published for the current month.</p>}</section>
      <section className="rounded-xl border border-[#e5e9f0] bg-white p-5"><h3 className="font-bold">Previous Winners</h3>{previousWinners.length?<div className="mt-3 divide-y divide-[#edf0f4]">{previousWinners.map(winner=><div key={winner.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><Trophy size={16} className="shrink-0 text-[#a97927]"/><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[#30384b]">{winner.name}{winner.corrected&&<span className="ml-2 rounded-full bg-[#eeeaff] px-2 py-0.5 text-[10px] font-bold text-[#6550a5]">Corrected</span>}</p><p className="text-xs text-[#8a94a5]">Month {winner.monthNumber} · Published {formatDate(winner.publishedAt.slice(0,10))}</p></div><button type="button" onClick={()=>{setCorrectionTarget(winner);setReplacementMemberId('');setCorrectionReason('');setError('')}} className="text-xs font-semibold text-[#6264df]">Edit</button><button type="button" onClick={()=>setWinnerToRemove(winner)} className="shrink-0 text-xs font-semibold text-red-500">Remove</button></div>)}</div>:<p className="mt-3 rounded-lg bg-[#fafbfc] p-3 text-sm text-[#8a94a5]">No previous winners yet.</p>}</section>
      <section className="rounded-xl border border-[#e5e9f0] bg-white p-5"><h3 className="font-bold">Winner Announcement Status</h3><div className="mt-3 flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${currentMonthWinners.length?'bg-emerald-500':selectedMember?'bg-amber-400':'bg-slate-300'}`}/><p className="text-sm font-semibold text-[#4a5569]">{currentMonthWinners.length?`${currentMonthWinners.length} winner${currentMonthWinners.length===1?'':'s'} published this month`:selectedMember?(draftIsCurrent?'Draft selection · private to admins':`Draft from Month ${group.winnerDraft?.monthNumber} · choose again`):'No selection · not published'}</p></div><p className="mt-2 text-xs text-[#8a94a5]">Unpublished selections are visible only to admins.</p></section>
      {corrections.length>0&&<section className="rounded-xl border border-[#e5e9f0] bg-white p-5"><h3 className="font-bold">Correction Audit</h3><div className="mt-3 space-y-3">{[...corrections].reverse().map(item=><div key={item.id} className="rounded-lg bg-[#f8f7fc] p-3"><p className="text-sm font-semibold text-[#30384b]">{item.fromName} → {item.toName}</p><p className="mt-1 text-xs text-[#8a94a5]">{formatDate(item.correctedAt.slice(0,10))} · Admin correction</p><p className="mt-2 text-xs text-[#596276]">{item.reason}</p></div>)}</div></section>}
    </div>

    {winnerToRemove&&<div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#10182b]/50 p-4 backdrop-blur-[2px]" role="presentation" onMouseDown={event=>event.target===event.currentTarget&&!removingWinner&&setWinnerToRemove(null)}><div role="dialog" aria-modal="true" aria-labelledby="remove-winner-title" className="w-full max-w-[440px] rounded-2xl bg-white p-6 shadow-2xl"><div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600"><Trash2 size={20}/></div><h2 id="remove-winner-title" className="text-lg font-bold">Remove {winnerToRemove.name} from winners?</h2><p className="mt-2 text-sm text-[#7d8798]">This removes the win and its correction records. The member can participate again if no other win still excludes them. Removing the current winner will clear this month’s winner.</p>{error&&<p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}<div className="mt-6 flex justify-end gap-2"><button type="button" disabled={removingWinner} onClick={()=>setWinnerToRemove(null)} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button type="button" disabled={removingWinner} onClick={()=>void removeWinner()} className="h-10 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{removingWinner?'Removing…':'Remove Winner'}</button></div></div></div>}
    {correctionTarget&&<div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#10182b]/50 p-4 backdrop-blur-[2px]" role="presentation" onMouseDown={event=>event.target===event.currentTarget&&!correcting&&setCorrectionTarget(null)}><div role="dialog" aria-modal="true" aria-labelledby="winner-correction-title" className="max-h-[90vh] w-full max-w-[500px] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><div className="mb-4 flex items-center justify-between"><div><h2 id="winner-correction-title" className="text-lg font-bold">Edit Winner</h2><p className="mt-1 text-sm text-[#7d8798]">Winner changes are recorded in the audit history.</p></div><button type="button" disabled={correcting} onClick={()=>setCorrectionTarget(null)} aria-label="Close correction dialog"><X size={20}/></button></div><p className="mb-4 rounded-lg bg-[#fafbfc] p-3 text-sm">Editing winner <b>{correctionTarget.name}</b></p>{eligible.length?<><label htmlFor="correction-replacement" className="mb-2 block text-sm font-semibold">Replacement winner</label><select id="correction-replacement" value={replacementMemberId} onChange={event=>setReplacementMemberId(event.target.value)} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm"><option value="">Select an eligible member</option>{eligible.map(member=><option key={member.id} value={member.id}>{member.name}</option>)}</select><label htmlFor="correction-reason" className="mb-2 mt-4 block text-sm font-semibold">Correction reason</label><textarea id="correction-reason" value={correctionReason} onChange={event=>setCorrectionReason(event.target.value)} maxLength={500} placeholder="Explain why this correction is needed" className="min-h-24 w-full resize-y rounded-lg border border-[#dde2ea] px-3 py-2 text-sm outline-none focus:border-[#6264df]"/></>:<p className="rounded-lg bg-[#fafbfc] p-3 text-sm text-[#7d8798]">No eligible replacement members remain in this group.</p>}{error&&<p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}<div className="mt-6 flex justify-end gap-2"><button type="button" disabled={correcting} onClick={()=>setCorrectionTarget(null)} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button type="button" disabled={correcting||!replacementMemberId||correctionReason.trim().length<5} onClick={()=>void recordCorrection()} className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white disabled:opacity-50">{correcting?'Saving…':'Save Changes'}</button></div></div></div>}
  </div>
}

function OverviewTab({group}:{group:BCGroup}) {
  return <div className="mt-5 grid gap-5 lg:grid-cols-3"><div className="rounded-xl border border-[#e5e9f0] bg-white p-5 lg:col-span-2"><h3 className="font-bold">Timeline</h3><p className="mt-1 text-sm text-[#8a94a5]">{group.duration} month committee schedule</p><Timeline group={group}/></div><div className="rounded-xl border border-[#e5e9f0] bg-white p-5"><h3 className="font-bold">Group summary</h3><div className="mt-5 space-y-4"><Summary icon="₹" label="Participation amount" value={formatAmount(group.amount)}/><Summary icon="₹" label="Winning price" value={formatAmount(group.winningAmount)}/><Summary icon="M" label="Total members" value={String(group.members.length)}/></div></div></div>
}
function Summary({icon,label,value}:{icon:string,label:string,value:string}) {
  return <div className="flex items-center"><div className="mr-3 flex h-9 w-9 items-center justify-center rounded-lg bg-[#f1f2ff] text-sm font-bold text-[#6264df]">{icon}</div><div><p className="text-xs text-[#98a1b1]">{label}</p><p className="mt-0.5 font-semibold">{value}</p></div></div>
}
function Timeline({group}:{group:BCGroup}) {
  const start=new Date(`${group.startDate}T12:00:00`)
  const [now]=useState(()=>new Date())
  const startOffset=(now.getFullYear()-start.getFullYear())*12+(now.getMonth()-start.getMonth())
  return <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{Array.from({length:group.duration},(_,i)=>{
    const d=new Date(start);d.setMonth(start.getMonth()+i)
    const state=i<startOffset?'completed':i===startOffset?'current':'upcoming'
    return <div key={i} className={`rounded-lg border p-3 ${state==='current'?'border-[#6264df] bg-[#f5f6ff]':state==='completed'?'border-[#dcefe6] bg-[#f7fcf9]':'border-[#edf0f4]'}`}><div className="flex items-center justify-between"><span className="text-xs text-[#929bab]">Month {i+1}</span>{state==='completed'&&<Check size={13} className="text-emerald-500"/>}{state==='current'&&<span className="h-2 w-2 rounded-full bg-[#6264df]"/>}</div><p className="mt-1 text-sm font-semibold">{d.toLocaleDateString('en-IN',{month:'short'})}</p></div>
  })}</div>
}
function RulesTab({group,saving,save}:{group:BCGroup,saving:boolean,save(rules:string[]):void}) {
  const [rules,setRules]=useState<string[]>(group.rules||[])
  const [confirmDelete,setConfirmDelete]=useState(false)
  useEffect(()=>setRules(group.rules||[]),[group.id,group.rules])
  const addRule=()=>setRules(items=>[...items,''])
  const removeRule=(index:number)=>setRules(items=>items.filter((_,itemIndex)=>itemIndex!==index))
  return <div className="mt-5 rounded-2xl border border-[#e5e9f0] bg-white p-5 shadow-[0_2px_12px_rgba(16,24,43,.03)] lg:p-7"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eef0ff] text-[#6264df]"><ClipboardList size={21}/></span><div><h2 className="text-lg font-bold">Group rules</h2><p className="mt-1 text-sm text-[#8a94a5]">Add each rule separately. Members see these as numbered items.</p></div></div></div><button type="button" onClick={addRule} disabled={rules.length>=100} className="flex h-10 items-center justify-center rounded-lg border border-[#dcdfff] px-4 text-sm font-semibold text-[#6264df] hover:bg-[#f7f7ff] disabled:opacity-50"><Plus size={16} className="mr-2"/>Add a rule</button></div>{rules.length===0?<div className="mt-6 rounded-xl border border-dashed border-[#dfe4ed] bg-[#fafbfc] px-5 py-10 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#8b91e9] shadow-sm"><ClipboardList size={22}/></div><h3 className="mt-3 font-semibold">No rules added yet</h3><p className="mt-1 text-sm text-[#8a94a5]">Add the first rule for this group.</p><button type="button" onClick={addRule} className="mt-4 h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">Add first rule</button></div>:<div className="mt-6 space-y-3">{rules.map((rule,index)=><div key={index} className="flex gap-3 rounded-xl border border-[#e8ebf2] bg-[#fcfcfe] p-3 sm:p-4"><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#eef0ff] text-sm font-bold text-[#6264df]">{index+1}</span><div className="min-w-0 flex-1"><label htmlFor={`group-rule-${group.id}-${index}`} className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#8a94a5]">Rule {index+1}</label><textarea id={`group-rule-${group.id}-${index}`} value={rule} onChange={event=>setRules(items=>items.map((item,itemIndex)=>itemIndex===index?event.target.value:item))} maxLength={1000} placeholder="Write one rule..." className="min-h-20 w-full resize-y rounded-lg border border-[#dde2ea] bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-[#6264df]"/></div><button type="button" onClick={()=>removeRule(index)} aria-label={`Remove rule ${index+1}`} title="Remove rule" className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-red-50 hover:text-red-600"><X size={18}/></button></div>)}</div>}<div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f4] pt-4"><span className="text-xs text-[#8a94a5]">{rules.length} of 100 rules · 1,000 characters max per rule</span><div className="flex gap-2">{rules.length>0&&<button type="button" onClick={()=>setConfirmDelete(true)} className="h-10 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-600 hover:bg-red-50">Delete all</button>}<button type="button" disabled={saving} onClick={()=>save(rules)} className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?'Saving…':'Save rules'}</button></div></div>{confirmDelete&&<div className="mt-5 rounded-lg border border-red-100 bg-red-50 p-4"><p className="text-sm font-semibold text-red-700">Delete all rules for {group.name}?</p><p className="mt-1 text-sm text-red-600">Members will no longer see any group rules.</p><div className="mt-3 flex justify-end gap-2"><button type="button" onClick={()=>setConfirmDelete(false)} className="h-9 rounded-lg border border-[#dde2ea] bg-white px-3 text-sm">Cancel</button><button type="button" disabled={saving} onClick={()=>{save([]);setRules([]);setConfirmDelete(false)}} className="h-9 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white disabled:opacity-50">{saving?'Deleting…':'Delete all rules'}</button></div></div>}</div>
}

function SettingsTab({edit,remove,memberView}:{edit():void,remove():void,memberView():void}) {
  return <div className="mt-5 grid gap-4 md:grid-cols-2"><button onClick={edit} className="rounded-xl border border-[#e5e9f0] bg-white p-5 text-left"><Edit3 size={18} className="mb-3 text-[#6264df]"/><h3 className="font-bold">Edit group information</h3><p className="mt-1 text-sm text-[#8a94a5]">Change name, amount, date or duration.</p></button><button onClick={memberView} className="rounded-xl border border-[#e5e9f0] bg-white p-5 text-left"><ExternalLink size={18} className="mb-3 text-[#6264df]"/><h3 className="font-bold">Preview member view</h3><p className="mt-1 text-sm text-[#8a94a5]">See the private group experience.</p></button><button onClick={remove} className="rounded-xl border border-red-100 bg-white p-5 text-left md:col-span-2"><Trash2 size={18} className="mb-3 text-red-500"/><h3 className="font-bold text-red-600">Delete or archive group</h3><p className="mt-1 text-sm text-[#8a94a5]">Permanently remove this group.</p></button></div>
}
function Empty({icon,title,text}:{icon:React.ReactNode,title:string,text:string}) {
  return <div className="flex flex-col items-center px-5 py-14 text-center"><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#f1f2ff] text-[#6264df]">{icon}</div><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm text-[#8a94a5]">{text}</p></div>
}

function PasswordForm({onSubmit,onClose}:{onSubmit(e:React.FormEvent<HTMLFormElement>):void,onClose():void}) {
  return <form onSubmit={onSubmit} className="w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-xl">
    <div className="mb-5 flex items-center justify-between"><div><h2 className="text-lg font-bold">Change administrator password</h2><p className="mt-1 text-sm text-[#8a94a5]">Choose a strong password of at least 12 characters.</p></div><button type="button" onClick={onClose}><X size={20}/></button></div>
    <label className="mb-2 block text-sm font-semibold">Current password</label><PasswordInput name="currentPassword" autoComplete="current-password" required/>
    <label className="mb-2 mt-4 block text-sm font-semibold">New password</label><PasswordInput name="newPassword" minLength={12} maxLength={128} autoComplete="new-password" required/>
    <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">Update password</button></div>
  </form>
}

function GroupForm({existing,onSubmit,onClose}:{existing?:BCGroup,onSubmit(e:React.FormEvent<HTMLFormElement>,existing?:BCGroup):void,onClose():void}) {
  return <form onSubmit={e=>onSubmit(e,existing)} className="max-h-[90vh] w-full max-w-[620px] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
    <div className="mb-5 flex items-center justify-between"><div><h2 className="text-lg font-bold">{existing?'Edit BC Group':'Create new BC group'}</h2><p className="mt-1 text-sm text-[#8a94a5]">{existing?'Update the shared group information.':'Set up a private committee workspace.'}</p></div><button type="button" onClick={onClose}><X size={20}/></button></div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Group name" name="name" defaultValue={existing?.name} placeholder="e.g. Family BC 2027" required/><Field label="Participation amount (₹)" name="amount" type="number" defaultValue={existing?.amount} placeholder="2000" required/><Field label="Winning price (₹)" name="winningAmount" type="number" defaultValue={existing?.winningAmount} placeholder="50000" required/><div><label className="mb-2 block text-sm font-semibold">Group type</label><select name="type" defaultValue={existing?.type||'Family'} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm"><option>Family</option><option>Friends</option><option>Community</option><option>Business</option></select></div><Field label="Start date" name="startDate" type="date" defaultValue={existing?.startDate||'2027-01-01'} required/><Field label="Duration (months)" name="duration" type="number" defaultValue={existing?.duration||12} min="1" required/><div><label className="mb-2 block text-sm font-semibold">Group password (minimum 6 characters)</label><PasswordInput name="groupPassword" defaultValue={existing?.groupPassword} placeholder="Choose a unique group password" required minLength={6} maxLength={128}/></div><div className="sm:col-span-2"><label className="mb-2 block text-sm font-semibold">Description <span className="font-normal text-[#9aa3b2]">(optional)</span></label><textarea name="description" defaultValue={existing?.description} placeholder="Add any useful details..." className="h-20 w-full resize-none rounded-lg border border-[#dde2ea] px-3 py-2 text-sm outline-none focus:border-[#6264df]"/></div></div>
    <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">{existing?'Save Changes':'Create Group'}</button></div>
  </form>
}
function Field({label,name,type='text',defaultValue,placeholder,required,min,minLength,maxLength}:{label:string,name:string,type?:string,defaultValue?:string|number,placeholder?:string,required?:boolean,min?:string,minLength?:number,maxLength?:number}) {
  return <div><label className="mb-2 block text-sm font-semibold">{label}</label><input name={name} type={type} defaultValue={defaultValue} placeholder={placeholder} required={required} min={min} minLength={minLength} maxLength={maxLength} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/></div>
}
function PasswordInput({className='',...props}:Omit<React.InputHTMLAttributes<HTMLInputElement>,'type'>) {
  const [visible,setVisible]=useState(false)
  return <div className="relative"><input {...props} type={visible?'text':'password'} className={`h-11 w-full rounded-lg border border-[#dde2ea] px-3 pr-10 text-sm outline-none focus:border-[#6264df] ${className}`}/><button type="button" onClick={()=>setVisible(value=>!value)} aria-label={visible?'Hide password':'Show password'} aria-pressed={visible} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#8a94a5]">{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>
}

function MemberView({group,onExit,exitLabel='Admin preview',live=false}:{group:BCGroup,onExit():void,exitLabel?:string,live?:boolean}) {
  const [liveGroup,setLiveGroup]=useState(group)
  const [showRules,setShowRules]=useState(false)
  useEffect(()=>setLiveGroup(group),[group])
  useEffect(()=>{
    if(!live)return
    let active=true
    const refresh=()=>api.memberGroup().then(updated=>{if(active)setLiveGroup({...updated,groupPassword:''})}).catch(()=>{})
    const timer=window.setInterval(refresh,2500)
    return()=>{active=false;window.clearInterval(timer)}
  },[live])
  useEffect(()=>{
    if(!live||!liveGroup.winnerScheduleAt)return
    const timer=window.setTimeout(()=>{
      api.memberGroup().then(updated=>setLiveGroup({...updated,groupPassword:''})).catch(()=>{})
    },Math.max(0,Date.parse(liveGroup.winnerScheduleAt)-Date.now()))
    return()=>window.clearTimeout(timer)
  },[live,liveGroup.winnerScheduleAt])
  const shown=live?liveGroup:group
  const members=sortMembersBySponsorCount(shown.members)
  return <div className="min-h-screen bg-[#f5f7fb]">
    <header className="border-b border-[#e7ebf1] bg-white"><div className="mx-auto flex h-16 max-w-[1120px] items-center px-5"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#6264df] font-bold text-white">BC</div><span className="ml-3 font-bold">Altraverse</span>{!showRules&&<button onClick={()=>setShowRules(true)} className="ml-auto mr-4 rounded-lg border border-[#dde2ea] px-3 py-2 text-sm font-semibold text-[#6264df]">Rules</button>}<button onClick={onExit} className={`${showRules?'ml-auto':'ml-0'} text-sm text-[#7d8798]`}>{exitLabel}</button></div></header>
    <main className="mx-auto max-w-[1120px] px-5 py-7 lg:py-10">
      {showRules?<><button onClick={()=>setShowRules(false)} className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#6264df] hover:text-[#4e50c5]"><ChevronRight size={16} className="rotate-180"/>Back to group</button><section className="overflow-hidden rounded-2xl border border-[#e3e7ef] bg-white shadow-[0_8px_30px_rgba(16,24,43,.06)]"><div className="bg-[linear-gradient(135deg,#171f35,#343b70)] px-6 py-8 text-white sm:px-9 sm:py-10"><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#c4c8ff]">{shown.name}</p><div className="mt-2 flex items-center justify-between gap-4"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Group Rules</h1><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[#d5d6ff]"><ClipboardList size={24}/></div></div><p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">Please read and follow these guidelines while participating in the group.</p></div><div className="bg-[linear-gradient(180deg,#fbfbff,#fff)] p-4 sm:p-8">{shown.rules?.length?<ol className="mx-auto max-w-3xl space-y-3">{shown.rules.map((rule,index)=><li key={`${index}-${rule}`} className="group flex gap-4 rounded-xl border border-[#e8ebf4] bg-white p-4 shadow-[0_3px_12px_rgba(24,34,64,.035)] transition hover:border-[#d7d9ff] hover:shadow-[0_7px_20px_rgba(70,75,160,.08)] sm:gap-5 sm:p-5"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef0ff] text-sm font-bold text-[#6264df]">{String(index+1).padStart(2,'0')}</span><p className="whitespace-pre-wrap break-words pt-1.5 text-sm leading-7 text-[#3d475b] sm:text-[15px]">{rule}</p></li>)}</ol>:<div className="mx-auto max-w-xl rounded-2xl border border-dashed border-[#dfe4ed] bg-white px-6 py-12 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f2f3ff] text-[#7779df]"><ClipboardList size={22}/></div><h2 className="mt-4 font-semibold text-[#313b50]">No rules have been added yet</h2><p className="mt-1 text-sm text-[#8a94a5]">Please check back later for this group’s guidelines.</p></div>}</div></section></>:<>
      <div className="overflow-hidden rounded-2xl border border-[#e3e7ef] bg-white"><div className="bg-[linear-gradient(135deg,#171f35,#252d50)] p-4 text-white sm:p-6 md:p-8"><Status status={shown.status}/><h1 className="mt-2 text-xl font-bold sm:text-2xl md:text-3xl">{shown.name}</h1><p className="mt-2 text-3xl font-extrabold text-[#cfd1ff] sm:text-4xl md:text-5xl">{formatAmount(shown.winningAmount)} <span className="text-xs font-normal text-slate-300 sm:text-sm">Winning Price</span></p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-xs sm:mt-6 sm:gap-4 sm:pt-5 sm:text-sm md:grid-cols-6"><div><p className="text-slate-400">Participation amount</p><b className="mt-1 block">{formatAmount(shown.amount)}</b></div><div><p className="text-slate-400">Group type</p><b className="mt-1 block">{shown.type}</b></div><div><p className="text-slate-400">Starting date</p><b className="mt-1 block">{formatDate(shown.startDate)}</b></div><div><p className="text-slate-400">End date</p><b className="mt-1 block">{formatDate(groupEndDate(shown.startDate,shown.duration))}</b></div><div><p className="text-slate-400">Duration</p><b className="mt-1 block">{shown.duration} Months</b></div><div><p className="text-slate-400">Members</p><b className="mt-1 block">{shown.members.length} People</b></div></div></div></div>
      <WinnerWheel key={`${shown.id}-${shown.currentMonthNumber??'current'}`} members={shown.members} winner={shown.winnerScheduleAt?null:shown.latestWinner} spin={shown.activeWinnerSpin} scheduledAt={shown.winnerScheduleAt}/>
      <div className="mt-5"><section className="overflow-hidden rounded-2xl border border-[#e3e7ef] bg-white"><div className="border-b border-[#edf0f4] p-4 sm:p-5"><h2 className="font-bold">Participated Members</h2></div><div className="divide-y divide-[#f0f2f6]">{members.map((m,index)=>{const rank=memberRank(members,m), sponsors=m.sponsorMemberNames??[];return <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-5 sm:py-4"><span className="w-6 shrink-0 text-sm font-semibold text-[#8a94a5]">{index+1}.</span><div className="flex min-w-0 flex-1 basis-40 items-center"><div className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f2ff] text-xs font-bold text-[#6264df]">{m.name.split(' ').map(x=>x[0]).slice(0,2).join('')}</div><div className="flex min-w-0 items-center gap-2"><p className="truncate font-semibold">{m.name}</p>{shown.excludedMemberIds?.includes(m.id)&&<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700" title="Winner" aria-label="Winner"><Check size={13}/></span>}</div></div><div className="w-full pl-9 text-sm text-[#596276] sm:w-auto sm:max-w-[45%] sm:pl-0"><div className="flex items-center justify-between gap-2"><span className="font-semibold">Referred By · {sponsors.length}</span><span className={`ml-auto shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${rank?'bg-[#eef0ff] text-[#6264df]':'bg-slate-100 text-slate-500'}`}>{rank?`Rank ${rank}`:'No rank'}</span></div>{sponsors.length?<ol className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{sponsors.map((sponsor,sponsorIndex)=><li key={`${sponsorIndex}-${sponsor}`} className="max-w-full break-words">{sponsorIndex+1}. {sponsor}</li>)}</ol>:<span className="block">None</span>}</div></div>})}</div></section></div>
      </>}
    </main>
  </div>
}


const wheelPalette=['#6d5ce8','#263765','#bd8b35','#493bb0','#182541','#8b70ed','#d7b45c','#344a83']
function formatWinnerCountdown(milliseconds:number) {
  const seconds=Math.max(0,Math.ceil(milliseconds/1000))
  const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),remainingSeconds=seconds%60
  if(days>0)return `${days} day${days===1?'':'s'} ${hours} hour${hours===1?'':'s'} ${minutes} min ${remainingSeconds} sec Left`
  if(hours>0)return `${hours} hour${hours===1?'':'s'} ${minutes} min ${remainingSeconds} sec Left`
  if(minutes>0)return `${minutes} min ${remainingSeconds} sec Left`
  return `${remainingSeconds} sec Left`
}
function WinnerWheel({members,winner,spin,scheduledAt}:{members:Member[];winner:NonNullable<BCGroup['latestWinner']>|null|undefined;spin?:BCGroup['activeWinnerSpin'];scheduledAt?:string|null}) {
  const entries=members
  const [clock,setClock]=useState(Date.now())
  const targetMemberId=spin?.memberId??winner?.memberId
  const winnerIndex=targetMemberId?entries.findIndex(member=>member.id===targetMemberId):winner?entries.findIndex(member=>member.name===winner.name):-1
  const targetIndex=winnerIndex>=0?winnerIndex:0
  const segments=Math.max(entries.length,1)
  const angle=360/segments
  const landing=winnerIndex>=0?((360-((targetIndex+.5)*angle))%360+360)%360:0
  const [rotation,setRotation]=useState(()=>spin?0:landing)
  const lastTickRef=useRef(-1)
  const lastWinnerRef=useRef(winner?.id??winner?.memberId??null)
  const sawLiveSpinRef=useRef(Boolean(spin))
  useEffect(()=>{
    if(!scheduledAt)return
    setClock(Date.now())
    const timer=window.setInterval(()=>setClock(Date.now()),1000)
    return()=>window.clearInterval(timer)
  },[scheduledAt])
  useEffect(()=>{if(spin)sawLiveSpinRef.current=true},[spin?.id])
  useEffect(()=>{
    const winnerId=winner?.id??winner?.memberId??null
    if(!winnerId)return
    if(sawLiveSpinRef.current&&lastWinnerRef.current!==winnerId)playWinnerCelebration()
    lastWinnerRef.current=winnerId
    sawLiveSpinRef.current=false
  },[winner?.id,winner?.memberId])
  useEffect(()=>{
    if(!spin){setRotation(landing);return}
    const baseAngle=0
    const delta=((landing-baseAngle)%360+360)%360
    const finishAngle=baseAngle+360*7+delta
    lastTickRef.current=Math.floor(baseAngle/angle)
    let frame=0
    const animate=()=>{
      const progress=Math.max(0,Math.min(1,(Date.now()-Date.parse(spin.startedAt))/spin.durationMs))
      const eased=1-Math.pow(1-progress,4)
      const currentRotation=baseAngle+(finishAngle-baseAngle)*eased
      const currentTick=Math.floor(currentRotation/angle)
      if(currentTick>lastTickRef.current){
        lastTickRef.current=currentTick
        playWheelTick()
      }
      setRotation(currentRotation)
      if(progress<1)frame=window.requestAnimationFrame(animate)
    }
    frame=window.requestAnimationFrame(animate)
    return()=>window.cancelAnimationFrame(frame)
  },[spin?.id,spin?.startedAt,spin?.durationMs,landing,angle])
  const spinInProgress=Boolean(spin&&Date.now()<Date.parse(spin.startedAt)+spin.durationMs)
  const scheduledRemaining=scheduledAt?Date.parse(scheduledAt)-clock:null
  return <section className="winner-stage mt-5 overflow-hidden rounded-3xl p-5 text-white shadow-[0_18px_55px_rgba(24,27,59,.18)] sm:p-8">
    <div className="pointer-events-none absolute inset-0 winner-stage-glow"/>
    <div className="relative mx-auto max-w-3xl text-center">
      <p className="text-[11px] font-bold uppercase tracking-[.24em] text-[#dfc779]">Monthly announcement</p>
      <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{spin?'Live Winner Spin':scheduledAt?'Upcoming Live Winner Spin':winner?"This Month's Published Winner":'Group Winner Wheel'}</h2>
      <div className="wheel-wrap mx-auto mt-7">
        <div className="wheel-pointer" aria-hidden="true"/>
        <div className="winner-wheel" style={{transform:`rotate(${rotation}deg)`,willChange:spinInProgress?'transform':undefined,background:`conic-gradient(${entries.map((_,i)=>`${wheelPalette[i%wheelPalette.length]} ${i*angle}deg ${(i+1)*angle}deg`).join(',')})`}} aria-label={`${spin?'Spinning':'Locked'} wheel with ${entries.length} group members`}>
          {entries.map((member,index)=><div key={member.id} className={`wheel-label${entries.length>18?' wheel-label-dense':''}`} style={{transform:`translate(-50%,-50%) rotate(${index*angle+angle/2}deg) translateY(calc(var(--wheel-size) * -.355)) rotate(${-(index*angle+angle/2)}deg)`}}><span>{member.name}</span></div>)}
          <button type="button" disabled className="wheel-center" aria-label="Winner wheel is locked"><LockKeyhole size={20} style={{transform:`rotate(${-landing}deg)`}} aria-hidden="true"/></button>
        </div>
      </div>
      {scheduledRemaining!==null?<div className="mt-5 rounded-xl border border-[#f0d77d]/30 bg-white/[.07] px-4 py-3" aria-live="polite"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-indigo-100/70">{scheduledRemaining>0?'Live winner spin starts in':'Live winner spin is starting now'}</p>{scheduledRemaining>0&&<><p className="mt-1 whitespace-nowrap text-[clamp(0.875rem,4.4vw,1.5rem)] font-extrabold text-[#f0d77d]">{formatWinnerCountdown(scheduledRemaining).replace(/ Left$/,'')}</p><p className="mt-1 text-[10px] font-bold uppercase tracking-[.2em] text-indigo-100/70">Left</p></>}</div>:<p className="mt-4 text-xs text-indigo-100/70">{spinInProgress?'The wheel is spinning live. Watch for the winner.':spin?'The spin is complete. Revealing the winner…':winner?'This month’s winner has been announced.':'Stay tuned for this month’s winner announcement.'}</p>}
      {winner&&!scheduledAt&&<div className="winner-reveal mt-6" aria-live="polite"><div className="winner-confetti" aria-hidden="true">{Array.from({length:28},(_,index)=><i key={index} style={{left:`${(index*37)%100}%`,animationDelay:`${(index%8)*.08}s`,background:['#f0d77d','#fff1b8','#a99cff','#f7f8ff'][index%4]}}/>)}</div><div className="relative z-10 mx-auto max-w-lg rounded-2xl border border-[#f0d77d]/40 bg-white/[.06] px-5 py-5 shadow-[0_0_35px_rgba(240,215,125,.12)] backdrop-blur-sm"><p className="text-sm font-black tracking-[.3em] text-[#f0d77d]">CONGRATULATIONS!</p><p className="mt-2 text-[11px] font-bold tracking-[.24em] text-indigo-100/70">THIS MONTH&apos;S WINNER</p><p className="mt-2 break-words text-3xl font-black text-white sm:text-4xl">{winner.name}</p></div></div>}
    </div>
  </section>
}

function MemberPasswordLogin() {
  const adminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
  const [group,setGroup]=useState<BCGroup|null>(null)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(!adminRoute)

  useEffect(()=>{
    let active=true
    if(adminRoute)return()=>{active=false}
    api.memberSession()
      .then(({group:memberGroup})=>{
        if(!active)return
        if(memberGroup)setGroup({...memberGroup,groupPassword:''})
        setLoading(false)
      })
      .catch(reason=>{
        if(!active)return
        setError(reason instanceof Error?reason.message:'Could not check member session')
        setLoading(false)
      })
    return()=>{active=false}
  },[adminRoute])

  const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setError('')
    unlockWheelSound()
    const data=new FormData(event.currentTarget)
    const password=String(data.get('password')||'')
    try {
      const {role}=await api.memberLogin(password)
      if(role==='admin'){window.location.assign('/admin');return}
      if(adminRoute){window.location.assign('/');return}
      const memberGroup=await api.memberGroup()
      setGroup({...memberGroup,groupPassword:''})
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not sign in')}
  }

  const signOut=async()=>{try{await api.memberLogout()}catch(reason){setError(reason instanceof Error?reason.message:'Could not sign out')}finally{setGroup(null)}}
  if(loading)return <div className="flex min-h-screen items-center justify-center text-sm text-[#7d8798]">Loading private group…</div>
  if(group)return <MemberView group={group} onExit={signOut} exitLabel="Sign out" live/>

  return <main className="flex min-h-screen items-center justify-center bg-[#f5f7fb] p-5">
    <div className="w-full max-w-[440px] rounded-2xl border border-[#e5e9f0] bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex items-center"><div className="mr-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#6264df] font-bold text-white">BC</div><div><h1 className="font-bold">Altraverse BC Service</h1><p className="text-xs text-[#8a94a5]">Sign in</p></div></div>
      <h2 className="text-xl font-bold">Sign in</h2><p className="mt-1 text-sm text-[#7d8798]">Enter your group password.</p>
      <form onSubmit={submit} className="mt-5">
        <label className="mb-2 block text-sm font-semibold">Group password</label><PasswordInput name="password" autoComplete="off" maxLength={128} minLength={6} required/>
        {error&&<p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button className="mt-5 h-11 w-full rounded-lg bg-[#6264df] text-sm font-semibold text-white">Sign in</button>
      </form>
    </div>
  </main>
}
