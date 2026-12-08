import React,{useEffect,useId,useRef,useState} from 'react';
import type {Room,Snapshot} from './types';
import {request} from './api';

type ChannelChoice={id:string;name:string;display_name:string;type:'O'|'P'};
type RoomLinkDetails={version:number;room_id:string;linked:boolean;channel:ChannelChoice|null;choices:ChannelChoice[]};

export function RoomChannelLinker({data,room,saved,report,initiallyOpen=false}:{
    data:Snapshot;room:Room;saved(s:Snapshot):void;report(s:string):void;initiallyOpen?:boolean;
}) {
    const [open,setOpen]=useState(initiallyOpen),[details,setDetails]=useState<RoomLinkDetails>();
    const [selected,setSelected]=useState(''),[search,setSearch]=useState(''),[error,setError]=useState('');
    const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
    const controller=useRef<AbortController>(),group=useId();
    useEffect(()=>{
        if(!open||!data.admin)return;
        const abort=new AbortController();controller.current=abort;
        setLoading(true);setError('');setDetails(undefined);setSearch('');
        request<RoomLinkDetails>(`/api/office/${data.team_id}/room-channels?room=${encodeURIComponent(room.id)}`,undefined,'GET',abort.signal)
            .then(next=>{if(!abort.signal.aborted){setDetails(next);setSelected(next.channel?.id||'');}})
            .catch(e=>{if(!abort.signal.aborted)setError(e.message);})
            .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
        return ()=>abort.abort();
    },[open,reload,data.team_id,data.admin,room.id]);
    if(!data.admin)return null;
    const visible=data.channels[room.id];
    const choices=(details?.choices||[]).filter(c=>`${c.display_name} ${c.name}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
    const chosen=details?.choices.find(c=>c.id===selected);
    async function save(channelID:string) {
        if(!details||busy||!controller.current)return;
        const abort=controller.current;setBusy(true);setError('');
        try{
            const next=await request<Snapshot>(`/api/office/${data.team_id}/room-channels`,{
                version:details.version,room_id:room.id,channel_id:channelID,
            },'POST',abort.signal);
            if(!abort.signal.aborted){
                saved(next);setOpen(false);
                report(channelID?`${room.name} linked to #${chosen?.name||'selected channel'}.`:`${room.name} disconnected from chat. Channel messages are unchanged.`);
            }
        }catch(e){if(!abort.signal.aborted)setError((e as Error).message);}
        finally{if(!abort.signal.aborted)setBusy(false);}
    }
    return <section className="erhq-room-channel-linker" aria-label={`Chat channel for ${room.name}`}>
        {!open?<button type="button" onClick={()=>setOpen(true)}>{visible?'Change chat channel':'Link chat channel'}</button>:<>
            <h4>Chat for {room.name}</h4>
            <p className="erhq-note">Choose an existing channel you belong to in this team. Nothing is linked until you save. This never creates a channel or joins anyone.</p>
            {loading&&<p role="status">Loading your channels…</p>}
            {error&&<p role="alert">{error}</p>}
            {details&&<>
                <p className="erhq-link-current">{details.channel?`Connected to #${details.channel.name}`:details.linked?'This room has a link you cannot access. You can replace or disconnect it.':'No channel linked'}</p>
                <label>Find a chat channel<input type="search" placeholder="Search channels by name…" value={search} disabled={busy} onChange={e=>setSearch(e.target.value)}/></label>
                <fieldset className="erhq-channel-choices" disabled={busy}>
                    <legend>Choose a chat channel</legend>
                    {choices.slice(0,100).map(c=><label key={c.id} className="erhq-channel-choice">
                        <input type="radio" name={group} value={c.id} checked={selected===c.id} onChange={()=>setSelected(c.id)}/>
                        <span><strong>{c.display_name}</strong><small>#{c.name} · {c.type==='P'?'Private':'Public'}</small></span>
                    </label>)}
                    {!choices.length&&<p>{details.choices.length?'No channels match your search.':'No available channels. Join a chat channel in Mattermost first.'}</p>}
                    {choices.length>100&&<p>Showing 100 results. Refine your search to find another channel.</p>}
                </fieldset>
                {chosen&&<p className="erhq-note">Selected: #{chosen.name}. Messages sent from this room will be stored there. Channel membership still controls who can read and post.</p>}
                <div className="erhq-room-link-actions">
                    <button type="button" className="erhq-primary" disabled={busy||!selected||selected===details.channel?.id} onClick={()=>void save(selected)}>{busy?'Saving…':'Save channel link'}</button>
                    {details.linked&&<button type="button" disabled={busy} onClick={()=>void save('')}>Unlink chat channel</button>}
                </div>
            </>}
            <div className="erhq-room-link-actions">
                <button type="button" disabled={busy||loading} onClick={()=>setReload(n=>n+1)}>Reload channel choices</button>
                <button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel linking</button>
            </div>
        </>}
    </section>;
}

export function RoomChannelManager({data,saved,report}:{data:Snapshot;saved(s:Snapshot):void;report(s:string):void}) {
    const picker=useId();
    const self=data.players.find(p=>p.user_id===data.self_id);
    const here=self&&data.layout.rooms.find(r=>r.floor===self.floor&&self.x>=r.x&&self.x<r.x+r.w&&self.y>=r.y&&self.y<r.y+r.h);
    const [selected,setSelected]=useState(here?.id||data.layout.rooms[0]?.id||'');
    const rooms=data.layout.rooms.slice().sort((a,b)=>a.floor.localeCompare(b.floor)||a.name.localeCompare(b.name));
    const room=rooms.find(r=>r.id===selected);
    useEffect(()=>{if(!data.layout.rooms.some(r=>r.id===selected))setSelected(here?.id||data.layout.rooms[0]?.id||'');},[data.layout.version,selected]);
    return <div className="erhq-room-links">
        <h3>Room chat links</h3>
        <p>Rooms start with no channel connected. Link only the rooms you choose; unlinking leaves all existing channel messages intact.</p>
        <label htmlFor={picker}>Room to link</label><select id={picker} value={selected} onChange={e=>setSelected(e.target.value)}>
            {rooms.map(r=><option key={r.id} value={r.id}>{data.layout.floors.find(f=>f.id===r.floor)?.name||r.floor} · {r.name}</option>)}
        </select>
        {room&&<RoomChannelLinker key={room.id} data={data} room={room} saved={saved} report={report} initiallyOpen/>}
    </div>;
}
