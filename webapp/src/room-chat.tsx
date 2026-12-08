import React,{useEffect,useRef,useState} from 'react';
import type {Snapshot} from './types';
import {csrfHeaders} from './api';
import {RoomChannelLinker} from './room-channels';

export function currentRoom(data:Snapshot) {
    const self=data.players.find(p=>p.user_id===data.self_id);
    return self && data.layout.rooms.find(r=>r.floor===self.floor && self.x>=r.x && self.x<r.x+r.w && self.y>=r.y && self.y<r.y+r.h);
}
type Post={id:string;channel_id:string;user_id:string;message:string;create_at:number;delete_at?:number};
async function chatRequest<T>(path:string,signal:AbortSignal,body?:unknown):Promise<T> {
    const response=await fetch(`${window.basename || ''}/api/v4${path}`,{
        credentials:'same-origin',headers:csrfHeaders(),signal,
        method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),
    });
    if(!response.ok)throw new Error(response.status===403?'You do not have permission to use this channel.':'Room chat could not be loaded. Try again.');
    return response.json();
}
function ChannelChat({channel,data}: {channel:{id:string;name:string};data:Snapshot}) {
    const [posts,setPosts]=useState<Post[]>([]),[draft,setDraft]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[sending,setSending]=useState(false);
    const abort=useRef<AbortController>(),end=useRef<HTMLDivElement>(null);
    useEffect(()=>{
        const controller=new AbortController();abort.current=controller;
        let active=false;
        const load=async()=>{
            if(active || document.hidden)return;
            active=true;
            try {
                const result=await chatRequest<{order:string[];posts:Record<string,Post>}>(`/channels/${encodeURIComponent(channel.id)}/posts?page=0&per_page=50`,controller.signal);
                if(!controller.signal.aborted){setPosts(result.order.map(id=>result.posts[id]).filter(p=>p && !p.delete_at && p.channel_id===channel.id).reverse());setError('');}
            }catch(e){if(!controller.signal.aborted)setError((e as Error).message);}
            finally{active=false;if(!controller.signal.aborted)setLoading(false);}
        };
        void load();
        const timer=window.setInterval(()=>void load(),5000);
        return()=>{controller.abort();window.clearInterval(timer);};
    },[channel.id]);
    useEffect(()=>{end.current?.scrollIntoView({block:'nearest'});},[posts.at(-1)?.id]);
    return <>
        <p className="erhq-note">#{channel.name} · Mattermost messages are stored in this channel.</p>
        {error && <p role="alert">{error}</p>}
        <div className="erhq-chat-posts" role="log" aria-label={`${channel.name} messages`} aria-live="polite">
            {loading?<p>Loading messages…</p>:!posts.length && !error?<p>No messages yet.</p>:null}
            {posts.map(post=><article key={post.id}>
                <strong>{data.players.find(p=>p.user_id===post.user_id)?.name || 'Channel member'}</strong>
                <time dateTime={new Date(post.create_at).toISOString()}>{new Date(post.create_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>
                <p>{post.message}</p>
            </article>)}
            <div ref={end}/>
        </div>
        <form className="erhq-room-composer" onSubmit={async event=>{
            event.preventDefault();
            const message=draft.trim(),controller=abort.current;
            if(!message || sending || !controller || controller.signal.aborted)return;
            setSending(true);setError('');
            try{
                const post=await chatRequest<Post>('/posts',controller.signal,{channel_id:channel.id,message});
                if(!controller.signal.aborted){setPosts(previous=>[...previous.filter(p=>p.id!==post.id),post]);setDraft('');}
            }catch(e){if(!controller.signal.aborted)setError((e as Error).message);}
            finally{if(!controller.signal.aborted)setSending(false);}
        }}>
            <label htmlFor="erhq-room-message">Message this room</label>
            <textarea id="erhq-room-message" rows={3} maxLength={4000} value={draft} disabled={sending} onChange={event=>setDraft(event.target.value)} placeholder={`Message #${channel.name}`}/>
            <button disabled={sending || !draft.trim()}>{sending?'Sending…':'Send message'}</button>
        </form>
    </>;
}
export function RoomChat({data,saved=()=>{},report=()=>{}}: {data?:Snapshot;saved?(s:Snapshot):void;report?(s:string):void}) {
    const room=data && currentRoom(data),channel=room && data?.channels[room.id];
    const location=room?.name || (data?'Hallway':'Joining office…');
    return <aside className="erhq-sidebar erhq-room-chat" aria-label="Current room chat">
        <div className="erhq-panel-header"><div><span className="erhq-eyebrow">ROOM CHAT</span><h3>{location}</h3></div></div>
        {room&&data?.admin&&<RoomChannelLinker key={room.id} data={data} room={room} saved={saved} report={report}/>}
        {channel && data?<ChannelChat key={`${room!.id}/${channel.id}`} channel={channel} data={data}/>:<p className="erhq-note erhq-chat-empty">
            {!data?'Finding your room…':room?'No chat channel is available for this room. Rooms start disconnected; an administrator can explicitly link an existing channel. Normal channel membership still applies.':'You’re in the hallway. Enter a room to see its chat.'}
        </p>}
    </aside>;
}
