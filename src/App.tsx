import { useEffect, useState } from 'react'
import {
  Bell, CalendarDays, Check, ChevronDown, ChevronRight, Edit3,
  ExternalLink, LayoutDashboard, Menu, Plus, Search,
  Trash2, UserRoundPlus, Users, X
} from 'lucide-react'
import { api, apiEnabled, type AdminUser } from './lib/api'

type Member = { id: string; name: string; ranks: number[]; phone?: string }
type BCGroup = {
  id: string; name: string; amount: number; winningAmount: number; type: string; startDate: string;
  duration: number; description: string; groupPassword: string; status: 'Active' | 'Upcoming' | 'Completed';
  members: Member[]
}

const uid = () => crypto.randomUUID()
const seedGroups: BCGroup[] = [
  { id:'family-2027', name:'Family BC 2027', amount:5000, winningAmount:50000, type:'Family', startDate:'2027-01-01', duration:12, description:'A private committee for family goals.', groupPassword:'family-demo-2027', status:'Upcoming',
    members:[{id:uid(),name:'Rahul Sharma',ranks:[1,2]},{id:uid(),name:'Amit Patel',ranks:[2]},{id:uid(),name:'Priya Singh',ranks:[2]},{id:uid(),name:'Sneha Joshi',ranks:[3]},{id:uid(),name:'Rohit Mehta',ranks:[4]},{id:uid(),name:'Kavya Shah',ranks:[]}] },
  { id:'office-circle', name:'Office Friends Circle', amount:3000, winningAmount:30000, type:'Friends', startDate:'2026-09-01', duration:10, description:'Monthly savings circle.', groupPassword:'office-demo-2027', status:'Active',
    members:[{id:uid(),name:'Anita Rao',ranks:[1]},{id:uid(),name:'Vikas Kumar',ranks:[1]},{id:uid(),name:'Neha Gupta',ranks:[2]},{id:uid(),name:'Arjun Das',ranks:[3]}] },
  { id:'neighbors-2026', name:'Neighbourhood BC', amount:2000, winningAmount:24000, type:'Community', startDate:'2026-01-01', duration:12, description:'Neighbourhood monthly committee.', groupPassword:'community-demo-2027', status:'Completed',
    members:[{id:uid(),name:'Manoj Verma',ranks:[1]},{id:uid(),name:'Sunita Roy',ranks:[2]},{id:uid(),name:'Deepak Jain',ranks:[3]}] },
]

function readGroups(): BCGroup[] {
  const saved = localStorage.getItem('bc-groups')
  if (!saved) return seedGroups
  const parsed = JSON.parse(saved) as BCGroup[]
  return parsed.map(group => ({
    ...group,
    winningAmount: group.winningAmount ?? group.amount * (group.duration || 12),
    groupPassword: group.groupPassword ?? '',
    members: group.members.map(member => {
      const legacy = member as Member & { rank?: number | null }
      return { ...member, ranks: legacy.ranks ?? (legacy.rank ? [legacy.rank] : []) }
    }),
  }))
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'}).format(new Date(`${value}T12:00:00`))
}
function formatAmount(value:number) {
  return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value)
}

export default function App() {
  const adminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'
  const [groups,setGroups] = useState<BCGroup[]>(readGroups)
  const [authStatus,setAuthStatus] = useState<'loading'|'signed-out'|'ready'>(apiEnabled?'loading':'ready')
  const [admin,setAdmin] = useState<AdminUser|null>(null)
  const [view,setView] = useState<'dashboard'|'group'|'member'>('dashboard')
  const [selectedId,setSelectedId] = useState('')
  const [activeTab,setActiveTab] = useState('Overview')
  const [modal,setModal] = useState<'create'|'edit'|'member'|'delete'|'password'|null>(null)
  const [memberToEdit,setMemberToEdit] = useState<Member|null>(null)
  const [search,setSearch] = useState('')
  const [toast,setToast] = useState('')
  const [mobileNav,setMobileNav] = useState(false)

  useEffect(()=>{
    if(!apiEnabled||!adminRoute||authStatus!=='loading')return
    api.session()
      .then(async({user})=>{
        if(!user){setAuthStatus('signed-out');return}
        const data=await api.groups()
        setAdmin(user);setGroups(data);setAuthStatus('ready')
      })
      .catch(()=>setAuthStatus('signed-out'))
  },[adminRoute,authStatus])
  useEffect(()=>{if(!apiEnabled)localStorage.setItem('bc-groups',JSON.stringify(groups))},[groups])

  const selected=groups.find(g=>g.id===selectedId)
  const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(''),2600)}
  const openGroup=(id:string)=>{setSelectedId(id);setActiveTab('Overview');setView('group')}
  const openMemberView=(id:string)=>{setSelectedId(id);setView('member')}

  const saveGroup=async(event:React.FormEvent<HTMLFormElement>,existing?:BCGroup)=>{
    event.preventDefault();const data=new FormData(event.currentTarget)
    const payload={name:String(data.get('name')),amount:Number(data.get('amount')),winningAmount:Number(data.get('winningAmount')||0),type:String(data.get('type')),startDate:String(data.get('startDate')),duration:Number(data.get('duration')),description:String(data.get('description')||''),groupPassword:String(data.get('groupPassword')||'')}
    try {
      if(existing){
        if(apiEnabled){const updated=await api.updateGroup(existing.id,payload);setGroups(gs=>gs.map(g=>g.id===existing.id?updated:g))}
        else setGroups(gs=>gs.map(g=>g.id===existing.id?{...g,...payload}:g))
        notify('Group information updated')
      } else {
        if(apiEnabled){const created=await api.createGroup(payload);setGroups(gs=>[created,...gs])}
        else{const id=uid();setGroups(gs=>[{id,...payload,status:'Upcoming',members:[]},...gs])}
        notify('BC group created')
      }
      setModal(null)
    } catch(error) { notify(error instanceof Error?error.message:'Could not save group') }
  }
  const deleteGroup=async()=>{if(!selected)return;try{if(apiEnabled)await api.deleteGroup(selected.id);setGroups(gs=>gs.filter(g=>g.id!==selected.id));setModal(null);setView('dashboard');notify('Group deleted')}catch(error){notify(error instanceof Error?error.message:'Could not delete group')}}
  const saveMember=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!selected)return
    const data=new FormData(event.currentTarget), name=String(data.get('name')).trim(), phone=String(data.get('phone')||'')
    if(!name)return
    try {
      if(apiEnabled){
        const updated=memberToEdit?await api.updateMember(selected.id,memberToEdit.id,{name,phone}):await api.createMember(selected.id,{name,phone})
        setGroups(gs=>gs.map(g=>g.id===selected.id?updated:g))
      } else setGroups(gs=>gs.map(g=>g.id===selected.id?{...g,members:memberToEdit?g.members.map(m=>m.id===memberToEdit.id?{...m,name,phone}:m):[...g.members,{id:uid(),name,phone,ranks:[]}]}:g))
      setModal(null);setMemberToEdit(null);notify(memberToEdit?'Member updated':'Member added')
    }catch(error){notify(error instanceof Error?error.message:'Could not save member')}
  }
  const removeMember=async(memberId:string)=>{try{if(apiEnabled){const updated=await api.deleteMember(selectedId,memberId);setGroups(gs=>gs.map(g=>g.id===selectedId?updated:g))}else setGroups(gs=>gs.map(g=>g.id===selectedId?{...g,members:g.members.filter(m=>m.id!==memberId)}:g));notify('Member removed')}catch(error){notify(error instanceof Error?error.message:'Could not remove member')}}
  const updateRank=async(memberId:string,rank:number)=>{
    const group=groups.find(g=>g.id===selectedId), member=group?.members.find(m=>m.id===memberId)
    if(!member)return
    const ranks=member.ranks.includes(rank)?member.ranks.filter(r=>r!==rank):[...member.ranks,rank].sort((a,b)=>a-b)
    try{
      if(apiEnabled){const updated=await api.updateRanks(selectedId,memberId,ranks);setGroups(gs=>gs.map(g=>g.id===selectedId?updated:g))}
      else setGroups(gs=>gs.map(g=>g.id===selectedId?{...g,members:g.members.map(m=>m.id===memberId?{...m,ranks}:m)}:g))
    }catch(error){notify(error instanceof Error?error.message:'Could not update ranks')}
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

  if(apiEnabled&&!adminRoute)return <MemberPasswordLogin/>
  if(apiEnabled&&authStatus==='loading')return <div className="flex min-h-screen items-center justify-center text-sm text-[#7d8798]">Connecting to Aarovee BC Service…</div>
  if(apiEnabled&&authStatus==='signed-out')return <MemberPasswordLogin/>

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-[#172033]">
      {view==='member' ? null : (
        <>
          <aside className={`${mobileNav?'translate-x-0':'-translate-x-full'} fixed inset-y-0 left-0 z-40 w-[248px] bg-[#10182b] text-white transition-transform lg:translate-x-0`}>
            <div className="flex h-20 items-center px-6"><div className="mr-3 flex h-9 w-9 items-center justify-center rounded-xl bg-[#5d5fef] font-bold">BC</div><div><div className="font-semibold">Aarovee BC Service</div><div className="text-[11px] text-slate-400">Committee workspace</div></div><button className="ml-auto lg:hidden" onClick={()=>setMobileNav(false)}><X size={20}/></button></div>
            <nav className="mt-5 px-3">
              <button onClick={()=>setView('dashboard')} className="mb-1 flex h-11 w-full items-center rounded-lg bg-[#242d42] px-3 text-sm"><LayoutDashboard size={18} className="mr-3"/>Dashboard</button>
              <button onClick={()=>setView('dashboard')} className="mb-1 flex h-11 w-full items-center rounded-lg px-3 text-sm text-slate-400 hover:bg-[#1a2336] hover:text-white"><Users size={18} className="mr-3"/>My BC Groups</button>
            </nav>
            <div className="absolute bottom-5 left-3 right-3"><div className="mb-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"><div className="mb-2 text-xs text-slate-400">Admin workspace</div><button onClick={()=>groups[0]&&openMemberView(groups[0].id)} className="flex w-full items-center text-sm text-slate-200">Preview member view<ExternalLink size={14} className="ml-auto"/></button></div>
              <div className="flex items-center px-2"><div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1b76b] text-xs font-bold text-[#5c3a11]">{(admin?.name||'Ronit Nagose').split(' ').map(x=>x[0]).slice(0,2).join('')}</div><div className="ml-3 min-w-0 flex-1"><div className="truncate text-sm">{admin?.name||'Ronit Nagose'}</div><div className="text-xs text-slate-400">Administrator</div></div>{apiEnabled?<div className="ml-auto flex flex-col items-end gap-1"><button onClick={()=>setModal('password')} className="text-xs text-slate-400 hover:text-white">Password</button><button onClick={signOut} className="text-xs text-slate-400 hover:text-white">Sign out</button></div>:<ChevronDown size={16} className="ml-auto text-slate-400"/>}</div>
            </div>
          </aside>
          <main className="lg:ml-[248px]">
            <header className="flex h-20 items-center border-b border-[#e8ecf3] bg-white px-5 lg:px-8"><button className="mr-3 lg:hidden" onClick={()=>setMobileNav(true)}><Menu size={22}/></button>
              <div className="relative hidden max-w-[360px] flex-1 sm:block"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9ba5b7]"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search groups or members..." className="h-10 w-full rounded-lg border border-[#e3e7ef] bg-[#fafbfc] pl-10 pr-4 text-sm outline-none focus:border-[#7779ef]"/></div>
              <div className="ml-auto flex items-center gap-3"><button className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-[#e7eaf0]"><Bell size={18}/><span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#ef6a6a]"/></button><button onClick={()=>setModal('create')} className="hidden h-10 items-center rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white shadow-sm sm:flex"><Plus size={17} className="mr-2"/>Create New Group</button></div>
            </header>

      {view==='dashboard' && (
        <div className="p-5 lg:p-8">
          <div className="mb-7"><h1 className="text-[26px] font-bold tracking-tight">Good morning, Ronit</h1><p className="mt-1 text-sm text-[#7d8798]">Here’s what’s happening with your BC groups.</p></div>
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
                <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm md:grid-cols-7"><Info label="Monthly amount" value={formatAmount(selected.amount)}/><Info label="Winning price" value={formatAmount(selected.winningAmount)}/><Info label="Group password" value={selected.groupPassword||'Set by editing group'}/><Info label="Group type" value={selected.type}/><Info label="Start date" value={formatDate(selected.startDate)}/><Info label="Duration" value={`${selected.duration} months`}/><Info label="Members" value={`${selected.members.length} people`}/></div>
              </div><button onClick={()=>setModal('edit')} className="h-10 self-start rounded-lg border border-[#dde2ea] px-3 text-sm font-semibold"><Edit3 size={15} className="mr-2 inline"/>Edit Group</button>
            </div>
            <div className="mt-6 flex gap-1 overflow-x-auto border-t border-[#edf0f4] pt-3 scrollbar-none">{['Overview','Members','Rank Management','Settings'].map(tab=><button key={tab} onClick={()=>setActiveTab(tab)} className={`whitespace-nowrap rounded-md px-3 py-2 text-sm ${activeTab===tab?'bg-[#eef0ff] font-semibold text-[#6264df]':'text-[#7e8797] hover:text-[#172033]'}`}>{tab}</button>)}</div>
          </div>
          {activeTab==='Overview'&&<OverviewTab group={selected}/>}
          {activeTab==='Members'&&<div className="mt-5 rounded-xl border border-[#e5e9f0] bg-white"><div className="flex items-center justify-between border-b border-[#edf0f4] p-5"><div><h3 className="font-bold">Group Members</h3><p className="mt-1 text-sm text-[#8a94a5]">{selected.members.length} members</p></div><button onClick={()=>{setMemberToEdit(null);setModal('member')}} className="flex h-10 items-center rounded-lg bg-[#6264df] px-3 text-sm font-semibold text-white"><UserRoundPlus size={16} className="mr-2"/>Add Member</button></div><MembersTable members={selected.members} onEdit={m=>{setMemberToEdit(m);setModal('member')}} onRemove={removeMember}/></div>}
          {activeTab==='Rank Management'&&<RankTab members={selected.members} updateRank={updateRank}/>}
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
          :modal==='member'?<form onSubmit={saveMember} className="w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-xl"><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold">{memberToEdit?'Edit member':'Add member'}</h2><button type="button" onClick={()=>setModal(null)}><X size={20}/></button></div><label className="mb-2 block text-sm font-semibold">Member name</label><input required name="name" defaultValue={memberToEdit?.name} placeholder="Enter member name" className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/><label className="mb-2 mt-4 block text-sm font-semibold">Phone number <span className="font-normal text-[#9aa3b2]">(optional)</span></label><input name="phone" defaultValue={memberToEdit?.phone} placeholder="+91 98765 43210" className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={()=>setModal(null)} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">{memberToEdit?'Save Changes':'Add Member'}</button></div></form>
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
    <div className="flex items-start justify-between"><button onClick={onOpen} className="text-left"><h3 className="font-bold">{group.name}</h3><p className="mt-1 text-sm text-[#6264df]">{formatAmount(group.amount)} <span className="text-xs text-[#9aa3b2]">/ month</span></p></button><Status status={group.status}/></div>
    <div className="mt-5 grid grid-cols-2 gap-3 rounded-lg bg-[#fafbfc] p-3 text-xs"><div><span className="text-[#9aa3b2]">Members</span><b className="block mt-1">{group.members.length}</b></div><div><span className="text-[#9aa3b2]">Duration</span><b className="block mt-1">{group.duration} months</b></div><div><span className="text-[#9aa3b2]">Start date</span><b className="block mt-1">{formatDate(group.startDate)}</b></div><div><span className="text-[#9aa3b2]">Ranks assigned</span><b className="block mt-1">{new Set(group.members.flatMap(m=>m.ranks)).size}</b></div></div>
    <div className="mt-4 flex gap-2 border-t border-[#edf0f4] pt-4"><button onClick={onOpen} className="h-9 flex-1 rounded-lg bg-[#6264df] text-xs font-semibold text-white">View Group</button><button onClick={onEdit} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e1e5ec]" title="Edit"><Edit3 size={15}/></button><button onClick={onDelete} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e1e5ec] text-red-500" title="Delete"><Trash2 size={15}/></button></div>
  </div>
}
function MembersTable({members,onEdit,onRemove}:{members:Member[],onEdit(m:Member):void,onRemove(id:string):void}) {
  if(!members.length)return <Empty icon={<Users size={22}/>} title="No members yet" text="Add the first member to this BC group."/>
  return <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-[#edf0f4] text-xs text-[#929bab]"><th className="px-5 py-3 font-medium">Member</th><th className="px-5 py-3 font-medium">Phone</th><th className="px-5 py-3 font-medium">Ranks</th><th className="px-5 py-3 font-medium text-right">Actions</th></tr></thead><tbody>{members.map(m=><tr key={m.id} className="border-b border-[#f0f2f6] last:border-0"><td className="px-5 py-4"><div className="flex items-center"><div className="mr-3 flex h-8 w-8 items-center justify-center rounded-full bg-[#eef0ff] text-xs font-bold text-[#6264df]">{m.name.split(' ').map(x=>x[0]).slice(0,2).join('')}</div><b>{m.name}</b></div></td><td className="px-5 py-4 text-[#7d8798]">{m.phone||'—'}</td><td className="px-5 py-4"><div className="flex flex-wrap gap-1">{m.ranks.length?m.ranks.map(rank=><span key={rank} className="rounded-full bg-[#eef0ff] px-2 py-1 text-xs font-semibold text-[#6264df]">Rank {rank}</span>):<span className="text-[#98a1b1]">Unassigned</span>}</div></td><td className="px-5 py-4 text-right"><button onClick={()=>onEdit(m)} className="mr-2 text-[#6264df]">Edit</button><button onClick={()=>onRemove(m.id)} className="text-red-500">Remove</button></td></tr>)}</tbody></table></div>
}
function RankTab({members,updateRank}:{members:Member[],updateRank(id:string,rank:number):void}) {
  if(!members.length)return <div className="mt-5"><Empty icon={<Users size={22}/>} title="No members to rank" text="Add members before assigning ranks."/></div>
  const ranked=[...members].sort((a,b)=>((a.ranks[0]??999)-(b.ranks[0]??999))||a.name.localeCompare(b.name))
  return <div className="mt-5 overflow-hidden rounded-xl border border-[#e5e9f0] bg-white"><div className="border-b border-[#edf0f4] p-5"><h3 className="font-bold">Rank Management</h3><p className="mt-1 text-sm text-[#8a94a5]">Select every rank that applies to a member. Multiple members and multiple ranks are supported.</p></div><div className="divide-y divide-[#f0f2f6]">{ranked.map(m=><div key={m.id} className="px-5 py-4"><div className="mb-3 font-semibold">{m.name}</div><div className="flex flex-wrap gap-2">{[1,2,3,4,5,6,7,8,9,10,11,12].map(rank=><button key={rank} type="button" onClick={()=>updateRank(m.id,rank)} className={`h-9 rounded-lg border px-3 text-xs font-semibold ${m.ranks.includes(rank)?'border-[#6264df] bg-[#6264df] text-white':'border-[#dde2ea] bg-white text-[#667085]'}`}>Rank {rank}</button>)}</div></div>)}</div></div>
}

function OverviewTab({group}:{group:BCGroup}) {
  return <div className="mt-5 grid gap-5 lg:grid-cols-3"><div className="rounded-xl border border-[#e5e9f0] bg-white p-5 lg:col-span-2"><h3 className="font-bold">Timeline</h3><p className="mt-1 text-sm text-[#8a94a5]">{group.duration} month committee schedule</p><Timeline group={group}/></div><div className="rounded-xl border border-[#e5e9f0] bg-white p-5"><h3 className="font-bold">Group summary</h3><div className="mt-5 space-y-4"><Summary icon="₹" label="Monthly contribution" value={formatAmount(group.amount)}/><Summary icon="₹" label="Winning price" value={formatAmount(group.winningAmount)}/><Summary icon="M" label="Total members" value={String(group.members.length)}/><Summary icon="#" label="Ranks assigned" value={String(new Set(group.members.flatMap(m=>m.ranks)).size)}/></div></div></div>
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
function SettingsTab({edit,remove,memberView}:{edit():void,remove():void,memberView():void}) {
  return <div className="mt-5 grid gap-4 md:grid-cols-2"><button onClick={edit} className="rounded-xl border border-[#e5e9f0] bg-white p-5 text-left"><Edit3 size={18} className="mb-3 text-[#6264df]"/><h3 className="font-bold">Edit group information</h3><p className="mt-1 text-sm text-[#8a94a5]">Change name, amount, date or duration.</p></button><button onClick={memberView} className="rounded-xl border border-[#e5e9f0] bg-white p-5 text-left"><ExternalLink size={18} className="mb-3 text-[#6264df]"/><h3 className="font-bold">Preview member view</h3><p className="mt-1 text-sm text-[#8a94a5]">See the private group experience.</p></button><button onClick={remove} className="rounded-xl border border-red-100 bg-white p-5 text-left md:col-span-2"><Trash2 size={18} className="mb-3 text-red-500"/><h3 className="font-bold text-red-600">Delete or archive group</h3><p className="mt-1 text-sm text-[#8a94a5]">Permanently remove this group.</p></button></div>
}
function Empty({icon,title,text}:{icon:React.ReactNode,title:string,text:string}) {
  return <div className="flex flex-col items-center px-5 py-14 text-center"><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#f1f2ff] text-[#6264df]">{icon}</div><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm text-[#8a94a5]">{text}</p></div>
}

function PasswordForm({onSubmit,onClose}:{onSubmit(e:React.FormEvent<HTMLFormElement>):void,onClose():void}) {
  return <form onSubmit={onSubmit} className="w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-xl">
    <div className="mb-5 flex items-center justify-between"><div><h2 className="text-lg font-bold">Change administrator password</h2><p className="mt-1 text-sm text-[#8a94a5]">Choose a strong password of at least 12 characters.</p></div><button type="button" onClick={onClose}><X size={20}/></button></div>
    <label className="mb-2 block text-sm font-semibold">Current password</label><input name="currentPassword" type="password" autoComplete="current-password" required className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/>
    <label className="mb-2 mt-4 block text-sm font-semibold">New password</label><input name="newPassword" type="password" minLength={12} maxLength={128} autoComplete="new-password" required className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/>
    <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">Update password</button></div>
  </form>
}

function GroupForm({existing,onSubmit,onClose}:{existing?:BCGroup,onSubmit(e:React.FormEvent<HTMLFormElement>,existing?:BCGroup):void,onClose():void}) {
  return <form onSubmit={e=>onSubmit(e,existing)} className="max-h-[90vh] w-full max-w-[620px] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
    <div className="mb-5 flex items-center justify-between"><div><h2 className="text-lg font-bold">{existing?'Edit BC Group':'Create new BC group'}</h2><p className="mt-1 text-sm text-[#8a94a5]">{existing?'Update the shared group information.':'Set up a private committee workspace.'}</p></div><button type="button" onClick={onClose}><X size={20}/></button></div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Group name" name="name" defaultValue={existing?.name} placeholder="e.g. Family BC 2027" required/><Field label="Monthly amount (₹)" name="amount" type="number" defaultValue={existing?.amount} placeholder="5000" required/><Field label="Winning price (₹)" name="winningAmount" type="number" defaultValue={existing?.winningAmount} placeholder="50000" required/><div><label className="mb-2 block text-sm font-semibold">Group type</label><select name="type" defaultValue={existing?.type||'Family'} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm"><option>Family</option><option>Friends</option><option>Community</option><option>Business</option></select></div><Field label="Start date" name="startDate" type="date" defaultValue={existing?.startDate||'2027-01-01'} required/><Field label="Duration (months)" name="duration" type="number" defaultValue={existing?.duration||12} min="1" required/><Field label="Group password (12–128 characters)" name="groupPassword" defaultValue={existing?.groupPassword} placeholder="Choose a unique group password" required minLength={12} maxLength={128}/><div className="sm:col-span-2"><label className="mb-2 block text-sm font-semibold">Description <span className="font-normal text-[#9aa3b2]">(optional)</span></label><textarea name="description" defaultValue={existing?.description} placeholder="Add any useful details..." className="h-20 w-full resize-none rounded-lg border border-[#dde2ea] px-3 py-2 text-sm outline-none focus:border-[#6264df]"/></div></div>
    <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#dde2ea] px-4 text-sm">Cancel</button><button className="h-10 rounded-lg bg-[#6264df] px-4 text-sm font-semibold text-white">{existing?'Save Changes':'Create Group'}</button></div>
  </form>
}
function Field({label,name,type='text',defaultValue,placeholder,required,min,minLength,maxLength}:{label:string,name:string,type?:string,defaultValue?:string|number,placeholder?:string,required?:boolean,min?:string,minLength?:number,maxLength?:number}) {
  return <div><label className="mb-2 block text-sm font-semibold">{label}</label><input name={name} type={type} defaultValue={defaultValue} placeholder={placeholder} required={required} min={min} minLength={minLength} maxLength={maxLength} className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/></div>
}

function MemberView({group,onExit,exitLabel='Admin preview'}:{group:BCGroup,onExit():void,exitLabel?:string}) {
  const ranked=[...group.members].sort((a,b)=>((a.ranks[0]??999)-(b.ranks[0]??999))||a.name.localeCompare(b.name))
  return <div className="min-h-screen bg-[#f5f7fb]">
    <header className="border-b border-[#e7ebf1] bg-white"><div className="mx-auto flex h-16 max-w-[1120px] items-center px-5"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#6264df] font-bold text-white">BC</div><span className="ml-3 font-bold">Aarovee BC Service</span><button onClick={onExit} className="ml-auto text-sm text-[#7d8798]">{exitLabel}</button></div></header>
    <main className="mx-auto max-w-[1120px] px-5 py-7 lg:py-10">
      <div className="overflow-hidden rounded-2xl border border-[#e3e7ef] bg-white"><div className="bg-[linear-gradient(135deg,#171f35,#252d50)] p-4 text-white sm:p-6 md:p-8"><Status status={group.status}/><h1 className="mt-2 text-xl font-bold sm:text-2xl md:text-3xl">{group.name}</h1><p className="mt-2 text-xl font-semibold text-[#cfd1ff] sm:text-2xl">{formatAmount(group.winningAmount)} <span className="text-xs font-normal text-slate-300 sm:text-sm">Winning Price</span></p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-xs sm:mt-6 sm:gap-4 sm:pt-5 sm:text-sm md:grid-cols-5"><div><p className="text-slate-400">Monthly amount</p><b className="mt-1 block">{formatAmount(group.amount)} / Month</b></div><div><p className="text-slate-400">Group type</p><b className="mt-1 block">{group.type}</b></div><div><p className="text-slate-400">Starting date</p><b className="mt-1 block">{formatDate(group.startDate)}</b></div><div><p className="text-slate-400">Duration</p><b className="mt-1 block">{group.duration} Months</b></div><div><p className="text-slate-400">Members</p><b className="mt-1 block">{group.members.length} People</b></div></div></div></div>
      <div className="mt-5"><section className="overflow-hidden rounded-2xl border border-[#e3e7ef] bg-white"><div className="border-b border-[#edf0f4] p-4 sm:p-5"><h2 className="font-bold">Members list and their turn</h2></div><div className="divide-y divide-[#f0f2f6]">{ranked.map(m=><div key={m.id} className="flex items-center px-4 py-3 sm:px-5 sm:py-4"><div className="mr-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f2ff] text-xs font-bold text-[#6264df]">{m.name.split(' ').map(x=>x[0]).slice(0,2).join('')}</div><p className="min-w-0 flex-1 truncate font-semibold">{m.name}</p>{m.ranks.length?<div className="ml-2 flex flex-wrap justify-end gap-1">{m.ranks.map(rank=><span key={rank} className="rounded-full bg-[#6264df] px-2.5 py-1 text-xs font-bold text-white">Rank {rank}</span>)}</div>:<span className="ml-2 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-500">Unassigned</span>}</div>)}</div></section></div>
    </main>
  </div>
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
  if(group)return <MemberView group={group} onExit={signOut} exitLabel="Sign out"/>

  return <main className="flex min-h-screen items-center justify-center bg-[#f5f7fb] p-5">
    <div className="w-full max-w-[440px] rounded-2xl border border-[#e5e9f0] bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 flex items-center"><div className="mr-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#6264df] font-bold text-white">BC</div><div><h1 className="font-bold">Aarovee BC Service</h1><p className="text-xs text-[#8a94a5]">Sign in</p></div></div>
      <h2 className="text-xl font-bold">Sign in</h2><p className="mt-1 text-sm text-[#7d8798]">Enter your group password.</p>
      <form onSubmit={submit} className="mt-5">
        <label className="mb-2 block text-sm font-semibold">Group password</label><input name="password" type="text" autoComplete="off" maxLength={128} required className="h-11 w-full rounded-lg border border-[#dde2ea] px-3 text-sm outline-none focus:border-[#6264df]"/>
        {error&&<p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button className="mt-5 h-11 w-full rounded-lg bg-[#6264df] text-sm font-semibold text-white">Sign in</button>
      </form>
    </div>
  </main>
}
