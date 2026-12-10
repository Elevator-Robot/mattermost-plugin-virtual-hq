import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {Action, Avatar, FurnishingTool, GameAPI, InteriorCommand, Player, Point, Registry, Selection, Settings, Snapshot, Store} from './types';
import {ID, asset, base, bus, loadEngine, OfficeClient, request, socialMessage, stateMessage, csrfHeaders} from './api';
import {ACCESSORY_NAMES, HAIR_NAMES, HAIRS, SHIRTS, SKINS, STATUS, keyboardTargets} from './world';
import {paintAvatar} from './avatar';
import styles from './style.css';
import {ActionWheel, type WheelItem} from './wheel';
import {BuildingMode} from './building';
import {OfficeMenu,type OfficeMenuItem} from './office-menu';
import {RoomChat} from './room-chat';
import {RoomChannelLinker,RoomChannelManager} from './room-channels';
import {FurnishingStudio,EMPTY_FURNISHING} from './furnishing';

type Panel = 'welcome' | 'people' | 'customize' | 'map' | 'settings' | 'help' | 'profile' | 'room' | 'admin' | 'building' | 'channels';
const OPEN = 'erhq-open';
const WARDROBE: Record<string, {label: string; choices: string[]}> = {
    skin:{label:'Skin tones',choices:SKINS.map((_,i)=>`Tone ${i+1}`)},
    hair:{label:'Hair styles',choices:HAIR_NAMES},
    hair_color:{label:'Hair colors',choices:HAIRS.map((_,i)=>`Color ${i+1}`)},
    shirt:{label:'Clothing colors',choices:SHIRTS.map((_,i)=>`Color ${i+1}`)},
    style:{label:'Clothing styles',choices:['Everyday tee','Open jacket','Cozy hoodie']},
};
function RobotIcon({label}: {label?: string}) {
    return <svg width="24" height="24" viewBox="0 0 32 32" fill="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label}><rect x="4" y="7" width="24" height="21" rx="5" stroke="currentColor" strokeWidth="2.5"/><path d="M16 2v5M9 15h3m8 0h3m-12 8h10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/><path d="m13 11 3-3 3 3m-6 8 3 3 3-3" stroke="currentColor" strokeWidth="1.5"/></svg>;
}
function AvatarPreview({avatar}: {avatar: Avatar}) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        let cancelled = false;
        const image = new Image();
        image.onload = () => {if (!cancelled && ref.current) paintAvatar(ref.current, image, avatar);};
        image.src = asset('characters.png');
        return () => {cancelled = true;};
    }, [avatar]);
    return <canvas width="32" height="48" ref={ref} className="erhq-avatar" aria-label="Your pixel character preview" role="img"/>;
}
function ProfileDetails({userID}: {userID: string}) {
    const [profile,setProfile]=useState<{first_name?:string;last_name?:string;nickname?:string;position?:string}>();
    const [error,setError]=useState('');
    useEffect(() => {
        const controller=new AbortController();
        fetch(`${window.basename || ''}/api/v4/users/${userID}`,{credentials:'same-origin',signal:controller.signal})
            .then((r) => {if(!r.ok) throw new Error('Profile is not available under your Mattermost permissions.');return r.json();})
            .then((u) => setProfile({first_name:u.first_name,last_name:u.last_name,nickname:u.nickname,position:u.position}))
            .catch((e) => {if(!controller.signal.aborted) setError(e.message);});
        return () => controller.abort();
    },[userID]);
    return <div className="erhq-section"><span className="erhq-eyebrow">MATTERMOST PROFILE</span>
        {error ? <p>{error}</p> : profile ? <><h3>{[profile.first_name,profile.last_name].filter(Boolean).join(' ') || profile.nickname || 'Teammate'}</h3>{profile.nickname && <p>{profile.nickname}</p>}{profile.position && <p>{profile.position}</p>}<p className="erhq-note">Details supplied by Mattermost. Edit your profile in Mattermost’s account menu.</p></> : <p>Loading profile…</p>}
    </div>;
}
function Customizer({data, saved, report}: {data: Snapshot; saved(a: Avatar): void; report(s: string): void}) {
    const [avatar, setAvatar] = useState(data.players.find((p) => p.user_id === data.self_id)!.avatar);
    const [busy, setBusy] = useState(false);
    const select = (key: keyof Avatar, value: number) => setAvatar({...avatar, [key]: value});
    const available = (key: string, index: number) => !data.wardrobe?.[key] || data.wardrobe[key].includes(index);
    const colors = (key: keyof Avatar, colors: string[], label: string) => <fieldset><legend>{label}</legend><div className="erhq-swatches">{colors.map((color, i) => available(key,i) &&
        <button type="button" key={color} className={avatar[key] === i ? 'selected' : ''} aria-pressed={avatar[key] === i} aria-label={`${label} ${i+1}`} style={{background: color}} onClick={() => select(key, i)}/>)}</div></fieldset>;
    return <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try {const result = await request<Avatar>(`/api/office/${data.team_id}/avatar`, avatar); saved(result); report('Character saved. Make yourself at home.');}
        catch (e) {report((e as Error).message);} finally {setBusy(false);}
    }}>
        <div className="erhq-portrait"><AvatarPreview avatar={avatar}/><div><span className="erhq-eyebrow">A LITTLE BIT OF YOU</span><h3>Your pixel self</h3><p>Saved securely in Mattermost.</p></div></div>
        {colors('skin', SKINS, 'Skin tone')}
        <label>Hair<select value={avatar.hair} onChange={(e) => select('hair', +e.target.value)}>{HAIR_NAMES.map((n,i) => available('hair',i) && <option key={n} value={i}>{n}</option>)}</select></label>
        {colors('hair_color', HAIRS, 'Hair color')}
        <label>Clothing<select value={avatar.style} onChange={(e) => select('style', +e.target.value)}>{WARDROBE.style.choices.map((n,i) => available('style',i) && <option key={n} value={i}>{n}</option>)}</select></label>
        {colors('shirt', SHIRTS, 'Clothing color')}
        <label>Accessory<select value={avatar.accessory} onChange={(e) => select('accessory', +e.target.value)}>{data.accessories.map((i) => <option key={i} value={i}>{ACCESSORY_NAMES[i]}</option>)}</select></label>
        <button className="erhq-primary" disabled={busy}>{busy ? 'Saving…' : 'Save character'}</button>
    </form>;
}
function Admin({data, teamID, report, refresh,manageChannels}: {data?: Snapshot; teamID: string; report(s: string): void; refresh(): void;manageChannels():void}) {
    const [settings, setSettings] = useState<Settings>();
    const [teams, setTeams] = useState<{id: string; name: string}[]>([]);
    const [master, setMaster] = useState(true);
    const [layout, setLayout] = useState(data ? JSON.stringify(data.layout, null, 2) : '');
    const [deskUser, setDeskUser] = useState(data?.self_id || ''), [deskID, setDeskID] = useState(1);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const abort = new AbortController();
        request<{settings: Settings; teams: {id: string; name: string}[]; master_enabled: boolean}>('/api/admin', undefined, 'GET', abort.signal)
            .then((r) => {setSettings(r.settings); setTeams(r.teams); setMaster(r.master_enabled);}).catch((e) => {if (!abort.signal.aborted) report(e.message);});
        return () => abort.abort();
    }, []);
    async function run(fn: () => Promise<unknown>, message: string) {
        setBusy(true); try {await fn(); report(message); refresh();} catch (e) {report((e as Error).message);} finally {setBusy(false);}
    }
    if (!settings) return <p role="status">Loading administration…</p>;
    return <div className="erhq-admin">
        <p className="erhq-note">System administrators only. Changes apply to everyone. No activity history is collected.</p>
        {!master && <p role="alert">The System Console master switch is disabled.</p>}
        <form onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {const r = await request<{settings: Settings}>('/api/admin', settings); setSettings(r.settings);}, 'Office configuration saved.');
        }}>
            <label className="erhq-check"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({...settings, enabled: e.target.checked})}/>Enable office</label>
            <fieldset><legend>Eligible teams</legend>{teams.map((t) => <label className="erhq-check" key={t.id}><input type="checkbox" checked={settings.eligible_team_ids.includes(t.id)} onChange={(e) => setSettings({...settings, eligible_team_ids: e.target.checked ? [...settings.eligible_team_ids, t.id] : settings.eligible_team_ids.filter((id) => id !== t.id)})}/>{t.name}</label>)}</fieldset>
            <label>Return after inactivity (minutes)<input type="number" min="1" max="60" value={settings.inactivity_seconds/60} onChange={(e) => setSettings({...settings, inactivity_seconds: +e.target.value*60})}/></label>
            <fieldset><legend>Optional interactions</legend>{(['speech','reactions','calls'] as const).map((key) => <label className="erhq-check" key={key}><input type="checkbox" checked={settings.features[key]} onChange={(e) => setSettings({...settings, features: {...settings.features, [key]: e.target.checked}})}/>{key === 'speech' ? 'Temporary office speech' : key === 'calls' ? 'Calls entry points (explicit opt-in)' : 'Waves and emoji'}</label>)}</fieldset>
            <fieldset><legend>Available accessories</legend>{ACCESSORY_NAMES.map((name, i) => <label className="erhq-check" key={name}><input type="checkbox" disabled={i===0} checked={settings.accessories.includes(i)} onChange={(e) => setSettings({...settings, accessories: e.target.checked ? [...settings.accessories, i] : settings.accessories.filter((v) => v!==i)})}/>{name}</label>)}</fieldset>
            <details><summary>Available appearance options</summary>{Object.entries(WARDROBE).map(([key,category]) => {
                const selected=settings.wardrobe?.[key] || category.choices.map((_,i)=>i);
                return <fieldset key={key}><legend>{category.label}</legend>{category.choices.map((name,i) => <label className="erhq-check" key={name}><input type="checkbox" checked={selected.includes(i)} disabled={selected.length===1 && selected.includes(i)} onChange={(e) => setSettings({...settings,wardrobe:{...settings.wardrobe,[key]:e.target.checked?[...selected,i]:selected.filter((v)=>v!==i)}})}/>{name}</label>)}</fieldset>;
            })}</details>
            <button className="erhq-primary" disabled={busy}>Save office settings</button>
        </form>
        {data&&<button type="button" onClick={manageChannels}>Manage room chat links</button>}
        {data?.layout.building && <p className="erhq-note">Use Building mode in the toolbar for versioned placement, naming, expansion rules, and workstation assignments. Advanced static-layout replacement is disabled for modular offices.</p>}
        {data && !data.layout.building && <><details><summary>Assign or swap a desk</summary>
            <label>Employee<select value={deskUser} onChange={(e) => setDeskUser(e.target.value)}>{data.players.map((p) => <option key={p.user_id} value={p.user_id}>{p.name} · desk {p.desk_id}</option>)}</select></label>
            <label>Desk<select value={deskID} onChange={(e) => setDeskID(+e.target.value)}>{data.layout.desks.map((d) => <option key={d.id} value={d.id}>Desk {d.id} · {d.floor}</option>)}</select></label>
            <p className="erhq-note">If occupied, both owners swap desks. Characters walk home.</p>
            <button disabled={busy} onClick={() => void run(() => request(`/api/office/${data.team_id}/desks`, {user_id: deskUser, desk_id: deskID}), 'Desk assignment saved.')}>Assign desk</button>
        </details>
        <details><summary>Advanced layout editor · JSON</summary>
            <p className="erhq-note">Back up this JSON first. Saving returns everyone to their desks and disables automatic starter-layout expansion. Desk IDs in use cannot be removed. All desks must be reachable.</p>
            <button onClick={() => {
                const link = document.createElement('a');
                const url = URL.createObjectURL(new Blob([JSON.stringify(data.layout,null,2)], {type: 'application/json'}));
                link.href = url; link.download = 'elevator-robot-office.json'; link.click(); URL.revokeObjectURL(url);
            }}>Export current layout</button>
            <label>Layout JSON<textarea rows={18} value={layout} onChange={(e) => setLayout(e.target.value)}/></label>
            <button disabled={busy} onClick={() => {if (window.confirm('Replace the shared layout and return everyone to their desks?')) void run(() => request(`/api/office/${data.team_id}/layout`, JSON.parse(layout), 'PUT'), 'Layout saved. Reopen to load the new map.');}}>Validate &amp; replace layout</button>
        </details></>}
    </div>;
}

function Office({teamID, teamName, teamSlug, exit}: {teamID: string; teamName: string; teamSlug: string; exit(): void}) {
    const [data, setData] = useState<Snapshot>();
    const [panel, setPanel] = useState<Panel>('welcome');
    const [selection, setSelection] = useState<Selection>();
    const [wheel,setWheel]=useState<{selection:Selection;at?:Point;emoji:boolean;page:number}>();
    const closeWheel=useCallback(()=>{setWheel(undefined);host.current?.focus();},[]);
    const [notice, setNotice] = useState(''), [error, setError] = useState(''), [fatal, setFatal] = useState(false);
    const [ready, setReady] = useState(false), [speech, setSpeech] = useState('');
    const [chatOpen,setChatOpen]=useState(false);
    const [furnishing,setFurnishing]=useState<FurnishingTool|null>(null),[furnishingSelection,setFurnishingSelection]=useState(EMPTY_FURNISHING);
    const [interiorBusy,setInteriorBusy]=useState(false),[interiorError,setInteriorError]=useState('');
    const interiorSaving=useRef(false);
    const [adminAccess, setAdminAccess] = useState(false);
    const [reduced, setReduced] = useState(window.matchMedia('(prefers-reduced-motion: reduce)').matches), [names, setNames] = useState(true);
    const host = useRef<HTMLDivElement>(null), dialog = useRef<HTMLElement>(null);
    const focusPanel = useRef(false);
    const game = useRef<GameAPI>(), client = useRef<OfficeClient>(), current = useRef<Snapshot>();
    const initial = useRef<Snapshot>();
    const lastActivity = useRef(0);
    const report = (message: string) => {setNotice(message);};
    const activity = () => {
        if (Date.now()-lastActivity.current > 10000) {
            lastActivity.current=Date.now();
            void client.current?.action({kind:'activity'});
        }
    };
    const action = (a: Action) => {
        if(dialog.current?.querySelector('.erhq-wheel')) closeWheel();
        else setWheel(undefined);
        game.current?.cancelInteraction(); game.current?.control(0,0); void client.current?.action(a);
    };
    const refresh = () => {if (fatal) client.current?.resume(); else if (client.current) request<Snapshot>(client.current.path()).then(accept).catch((e) => setError(e.message));};
    function accept(s: Snapshot) {
        if(current.current && s.layout.version<current.current.layout.version) return;
        current.current=s; setData(s); game.current?.update(s);
    }
    function select(s: Selection, at?: Point) {game.current?.cancelInteraction(); game.current?.control(0,0); setSelection(s); setWheel({selection:s,at,emoji:false,page:0});}
    async function saveInterior(command:InteriorCommand):Promise<boolean>{
        const data=current.current;
        if(!data?.admin||interiorSaving.current)return false;
        interiorSaving.current=true;setInteriorBusy(true);setInteriorError('');
        try{
            const next=await request<Snapshot>(`/api/office/${data.team_id}/interiors`,{...command,revision:data.layout.version});
            if(!current.current)return false;
            accept(next);report('Office design saved for everyone.');return true;
        }catch(e){
            if(current.current){
                setInteriorError((e as Error).message);
                // Never automatically replay a drag against someone else's edit.
                game.current?.furnishingAction('cancel');refresh();
            }
            return false;
        }finally{interiorSaving.current=false;setInteriorBusy(false);}
    }
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const previouslyInert = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && !e.contains(dialog.current));
        // Keep Mattermost keyboard navigation outside this modal inactive without modifying host state.
        const inertBefore = previouslyInert.map((e) => e.inert);
        previouslyInert.forEach((e) => {e.inert = true;});
        dialog.current?.focus();
        let cancelled = false;
        const c = new OfficeClient(teamID, (s) => {if (!cancelled) {initial.current=s; accept(s);}}, (message, isFatal) => {
            if (!cancelled) {
                setError(message); setFatal(Boolean(isFatal));
                if (isFatal) void request('/api/admin').then(() => {if (!cancelled) setAdminAccess(true);}).catch(() => {});
            }
        });
        client.current = c;
        void c.start();
        const state = (e: Event) => {
            const next = (e as CustomEvent).detail;
            if (next.team_id !== teamID || !current.current || next.sequence < current.current.sequence) return;
            const players = next.players || current.current.players.map((p) => ({...p, ...next.positions?.find((m: Player) => m.user_id===p.user_id)}));
            accept({...current.current, ...next, players});
        };
        const social = (e: Event) => {
            const next = (e as CustomEvent).detail;
            if (next.team_id === teamID) {
                game.current?.bubble(next);
                const name = current.current?.players.find((p) => p.user_id===next.user_id)?.name || 'Teammate';
                report(`${name}: ${next.text}${next.kind==='speech' ? ' · temporary office message' : ''}`);
            }
        };
        const reload = (e: Event) => {if ((e as CustomEvent).detail.team_id === teamID) refresh();};
        const visible = () => {
            game.current?.pause(document.hidden);
            if (document.hidden) c.suspend(); else c.resume();
        };
        const leave = () => c.suspend();
        document.addEventListener('visibilitychange', visible);
        window.addEventListener('pagehide', leave);
        bus.addEventListener('state', state); bus.addEventListener('social', social); bus.addEventListener('reload', reload);
        return () => {
            cancelled=true; c.destroy(); game.current?.destroy(); game.current=undefined; current.current=undefined;
            document.removeEventListener('visibilitychange', visible); window.removeEventListener('pagehide', leave);
            bus.removeEventListener('state', state); bus.removeEventListener('social', social); bus.removeEventListener('reload', reload);
            previouslyInert.forEach((e,i) => {e.inert=inertBefore[i];});
            opener?.focus();
        };
    }, [teamID]);
    useEffect(() => {
        if (!data || game.current || !host.current) return;
        let cancelled=false;
        void loadEngine().then(() => {
            if (cancelled || !host.current || game.current || !initial.current) return;
            game.current=window.ElevatorRobotHQ!.createOfficeGame(host.current, current.current || initial.current, {
                input: (x,y) => client.current?.control(x,y), action, select, ready: () => setReady(true), error: setError,
                furnishingChanged:setFurnishingSelection,saveInterior,
            }, {asset});
        }).catch((e) => {if (!cancelled) setError(e.message);});
        return () => {cancelled=true;};
    }, [Boolean(data)]);
    useEffect(() => {game.current?.options(reduced,names);}, [reduced,names,ready]);
    useEffect(() => {game.current?.pause(fatal || document.hidden);}, [fatal,ready]);
    useEffect(()=>{game.current?.furnish(furnishing&&{...furnishing,busy:interiorBusy});},[furnishing,interiorBusy,ready]);
    useEffect(() => {
        const keydown = (e: KeyboardEvent) => {
            // The block editor owns its keyboard gestures. This native listener
            // runs before React's delegated SVG handlers, so let those handle
            // Escape without also dismissing the entire tools window.
            if(e.key!=='Tab' && (e.target as Element).closest('.erhq-block-grid'))return;
            if(furnishing&&!(e.target as Element).closest('input,textarea,select,[contenteditable="true"]')){
                if((e.target as Element).closest('.erhq-canvas')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Escape'].includes(e.key))return;
                if(e.key==='Escape'){
                    e.preventDefault();e.stopPropagation();
                    if(!interiorBusy){if(furnishingSelection.pending||furnishingSelection.id)game.current?.furnishingAction('cancel');else setFurnishing(null);}
                    return;
                }
                if(['e','c','m','o','f1'].includes(e.key.toLowerCase()))return;
            }
            const officeMenu=(e.target as HTMLElement).closest('.erhq-office-menu');
            if(officeMenu?.querySelector('[role="menu"]'))return;
            const typing=(e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]');
            if(!typing && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
                const key=e.key.toLowerCase();
                if(key==='e' && current.current) {
                    const targets=keyboardTargets(current.current);
                    e.preventDefault();e.stopPropagation();
                    const previous=wheel ? targets.findIndex(s=>s.kind===wheel.selection.kind && s.id===wheel.selection.id) : -1;
                    const target=targets[(previous+1)%targets.length];
                    if(target) select(target);
                    else report('Move closer to a person, room, desk, or object to interact.');
                    return;
                }
                if((key==='c' || key==='f1') && current.current) {
                    e.preventDefault();e.stopPropagation();
                    const id=current.current.self_id;
                    if(wheel?.selection.kind==='player' && wheel.selection.id===id) closeWheel();
                    else select({kind:'player',id});
                    return;
                }
                if(key==='m' || key==='o') {
                    e.preventDefault();e.stopPropagation();
                    const target=key==='m'?'map':'people';
                    show(panel===target?'welcome':target);
                    if(key==='m' && panel!==target) game.current?.map();
                    host.current?.focus();
                    return;
                }
                if(key==='enter' && (e.target===host.current || e.target===dialog.current) &&
                    (current.current?.features.speech || dialog.current?.querySelector('#erhq-room-message'))) {
                    e.preventDefault();e.stopPropagation();game.current?.control(0,0);
                    const roomMessage=dialog.current?.querySelector<HTMLTextAreaElement>('#erhq-room-message');
                    if(roomMessage){roomMessage.focus();return;}
                    setChatOpen(true);
                    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('#erhq-speech')?.focus());
                    return;
                }
            }
            if(e.key==='Escape' && typing) {
                e.preventDefault();e.stopPropagation();
                if((e.target as HTMLElement).id==='erhq-speech')setChatOpen(false);
                host.current?.focus();return;
            }
            if (e.key==='Escape') {
                e.preventDefault();e.stopPropagation();
                if(wheel)closeWheel();
                else if(chatOpen){setChatOpen(false);host.current?.focus();}
                else if(panel==='welcome')exit();
                else {setPanel('welcome');host.current?.focus();}
            }
            if (e.key==='Tab' && dialog.current) {
                const targets = [...dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, [tabindex="0"]')].filter((e) => e.offsetParent!==null);
                const first=targets[0], last=targets.at(-1);
                if (e.shiftKey && (document.activeElement===first || document.activeElement===dialog.current)) {e.preventDefault(); last?.focus();}
                else if (!e.shiftKey && (document.activeElement===last || document.activeElement===dialog.current)) {e.preventDefault(); first?.focus();}
            }
        };
        const node=dialog.current; node?.addEventListener('keydown',keydown);
        return () => node?.removeEventListener('keydown',keydown);
    }, [panel,exit,wheel,closeWheel,chatOpen,furnishing,furnishingSelection,interiorBusy]);

    function navigate(path: string) {
        exit();
        if (window.WebappUtils?.browserHistory) window.WebappUtils.browserHistory.push(`${window.basename || ''}${path}`);
        else window.location.assign(`${window.basename || ''}${path}`);
    }
    async function dm(p: Player, call = false) {
        try {
            const response=await fetch(`${window.basename || ''}/api/v4/channels/direct`, {method:'POST', credentials:'same-origin', headers:csrfHeaders(), body:JSON.stringify([data!.self_id,p.user_id])});
            if (!response.ok) throw new Error('Mattermost did not allow this direct conversation.');
            // Calls stays under Mattermost's own permission and device-consent UI.
            navigate(`/${teamSlug}/messages/@${encodeURIComponent(p.username)}${call ? '?join_call=true' : ''}`);
        } catch (e) {setError((e as Error).message);}
    }
    const self=data?.players.find((p) => p.user_id===data.self_id);
    const people=data?.players || [];
    const online=people.filter((p) => p.status!=='offline').length;
    const show = (p: Panel) => {
        setFurnishing(null);
        const restoreFocus=!!dialog.current?.querySelector('.erhq-wheel') || !!document.activeElement?.closest('.erhq-office-menu');
        focusPanel.current=restoreFocus;
        setChatOpen(false);setWheel(undefined);game.current?.cancelInteraction();game.current?.control(0,0); setPanel(p);
    };
    const startFurnishing=()=>{
        setPanel('welcome');setWheel(undefined);setChatOpen(false);setInteriorError('');
        game.current?.cancelInteraction();game.current?.control(0,0);
        setFurnishing({tool:'move'});host.current?.focus();
    };
    useLayoutEffect(()=>{
        if(focusPanel.current){
            focusPanel.current=false;
            const target=dialog.current?.querySelector<HTMLElement>('.erhq-panel-body button:not(:disabled),.erhq-panel-body input,.erhq-panel-body select')
                 || dialog.current?.querySelector<HTMLElement>('.erhq-panel-header button') || host.current;
            target?.focus();
        }
    });
    const openChannel = (room: string, call=false) => {
        const channel=data?.channels[room];
        if (channel) navigate(`/${teamSlug}/channels/${encodeURIComponent(channel.slug || channel.id)}${call ? '?join_call=true' : ''}`);
    };
    function roomPanel(id: string) {
        const room=data!.layout.rooms.find((r) => r.id===id);
        const occupants=people.filter((p) => p.floor===room?.floor && p.x>=room.x && p.x<room.x+room.w && p.y>=room.y && p.y<room.y+room.h);
        return <><span className="erhq-eyebrow">A PLACE FOR GOOD IDEAS</span><h3>{room?.name || 'Office area'}</h3>
            <p>{occupants.length ? `${occupants.length} character${occupants.length===1?'':'s'} here` : 'Room available'} · virtual occupancy only</p>
            {occupants.map((p) => <button className="erhq-person" key={p.user_id} onClick={() => select({kind:'player',id:p.user_id})}><span style={{background:STATUS[p.status]}} className="erhq-status-dot"/>{p.name}</button>)}
            {!data?.channels[id] && <p className="erhq-note">No chat channel is available here. Rooms start unlinked; administrators can choose a channel explicitly. Normal membership still applies.</p>}
            {room&&<RoomChannelLinker key={room.id} data={data!} room={room} saved={accept} report={report} initiallyOpen/>}
            {id==='conference' && <p className="erhq-note">Calls open only on your request and follow the installed Calls plugin’s availability and consent flow. No microphone or camera is activated by entering a room.</p>}
        </>;
    }
    function wheelContent(): {title:string;items:WheelItem[]} | undefined {
        if(!wheel || !data) return;
        const s=wheel.selection,items:WheelItem[]=[];
        const captions:Record<string,string>={'View Mattermost profile':'Profile','Send direct message':'Message',
            'Open direct call in Mattermost':'Call','Customize character':'Customize','Sit at my desk':'Sit',
            'Walk home & sit':'Go home','View desk owner':'Owner','Brew a pixel coffee ☕':'Coffee',
            'Celebrate shipping 🎉':'Celebrate','Open Mattermost call':'Join call','Wave 👋':'Wave'};
        const add=(label:string,icon:string,run:()=>void,disabled=false)=>items.push({label,icon,run,disabled,
            caption:captions[label] || (label.includes(' · you are here')?'This floor':label.startsWith('Open ')?'Open channel':undefined)});
        let title='',roomID:string|undefined;
        if(wheel.emoji) return {title:'Emojis',items:['👋','☕','💡','✨','🎉','❤️'].map(text=>({
            label:`React ${text}`,icon:text,caption:'',run:()=>action({kind:'reaction',text}),
        }))};
        if(s.kind==='player') {
            const p=people.find(p=>p.user_id===s.id);
            if(!p) return;
            title=p.name;
            add('View Mattermost profile','♙',()=>show('profile'));
            if(p.user_id!==data.self_id) {
                add('Send direct message','✉',()=>{setWheel(undefined);void dm(p);});
                if(data.features.calls) add('Open direct call in Mattermost','☎',()=>{setWheel(undefined);void dm(p,true);});
            } else {
                add('Customize character','✦',()=>show('customize'));
                add(self?.posture==='sitting'?'Stand up':'Sit at my desk','⌂',()=>action({kind:self?.posture==='sitting'?'stand':'sit',target:'desk'}));
            }
            if(data.features.reactions) add('Wave 👋','👋',()=>action({kind:'wave'}));
        } else if(s.kind==='room') {
            const room=data.layout.rooms.find(r=>r.id===s.id);
            if(!room) return;
            title=room.name;roomID=room.id;
        } else {
            const object=data.layout.objects.find(o=>o.id===s.id);
            const desk=data.layout.desks.find(d=>s.id===`desk-${d.id}` || s.id===`chair-${d.id}`);
            if(desk) {
                const owner=people.find(p=>p.desk_id===desk.id);
                title=owner?`Desk · ${owner.name}`:'Desk';
                if(owner) add('View desk owner','♙',()=>select({kind:'player',id:owner.user_id},wheel.at));
                if(owner?.user_id===data.self_id) add('Walk home & sit','⌂',()=>action({kind:'return'}));
            } else if(object) {
                title=object.label || object.kind;roomID=object.room;
                const near=!!self && self.floor===object.floor && Math.hypot(self.x-(object.x+object.w/2),self.y-(object.y+object.h))<=4;
                if(object.seat) add('Take a seat','♙',()=>action({kind:'sit',target:object.id}),!near);
                if(object.kind==='coffee') add('Brew a pixel coffee ☕','☕',()=>action({kind:'coffee'}),!near || !data.features.reactions);
                if(object.kind==='arcade') add('Celebrate shipping 🎉','🎉',()=>action({kind:'celebrate'}),!near || !data.features.reactions);
                if(object.kind==='elevator') for(const floor of data.layout.floors) add(
                    `${floor.name}${floor.id===self?.floor?' · you are here':''}`,'↕',()=>{game.current?.elevator();action({kind:'floor',target:floor.id});},!near);
            } else return;
        }
        if(roomID) {
            const channel=data.channels[roomID],room=roomID;
            if(channel) {
                add(`Open ${channel.name}`,'#',()=>openChannel(room));
                if((room==='conference' || data.layout.building?.tiles.some(t=>t.id===room && t.type==='meeting')) && data.features.calls) add('Open Mattermost call','☎',()=>openChannel(room,true));
            }
            add('Room info','ⓘ',()=>{setSelection({kind:'room',id:room});show('room');});
        }
        if(data.features.reactions) add('Emojis','☺',()=>setWheel({...wheel,emoji:true,page:0}));
        if(items.length>6) {
            const pages=Math.ceil(items.length/5);
            return {title,items:[...items.slice(wheel.page*5,wheel.page*5+5),{label:'More actions',icon:'…',run:()=>setWheel({...wheel,page:(wheel.page+1)%pages})}]};
        }
        return {title,items};
    }
    const wheelView=wheelContent();
    const menuItems:OfficeMenuItem[]=[
        {label:'Customize character',shortcut:'C',disabled:!data,run:()=>show('customize')},
        {label:'People',shortcut:'O',disabled:!data,run:()=>show('people')},
        {label:'Office map',shortcut:'M',disabled:!data,run:()=>{show('map');game.current?.map();}},
    ];
    if(data?.admin && data.layout.building)menuItems.push({label:'Building mode',run:()=>show('building')});
    if(data?.admin && data.layout.building)menuItems.push({label:'Furnish & decorate',run:startFurnishing});
    if(data?.admin)menuItems.push({label:'Room chat links',run:()=>show('channels')});
    if(data?.features.speech)menuItems.push({label:'Temporary speech',run:()=>{
        game.current?.control(0,0);setChatOpen(true);
        requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('#erhq-speech')?.focus());
    }});
    menuItems.push({label:'Settings',run:()=>show('settings')},{label:'Help and controls',run:()=>show('help')});
    return <div className="erhq-overlay"><section className="erhq" role="dialog" aria-modal="true" aria-label="Virtual office" tabIndex={-1} ref={dialog} onPointerDown={activity} onKeyDown={activity}>
        <nav className="erhq-toolbar" aria-label="Office controls">
            <button className="erhq-primary" disabled={!ready || fatal || !!furnishing} onClick={() => {action({kind:'return'}); report('Taking the scenic route back to your desk.');}}>⌂ Return to Desk</button>
            {data?.admin&&data.layout.building&&<button aria-pressed={!!furnishing} disabled={interiorBusy} onClick={()=>furnishing?setFurnishing(null):startFurnishing()}>✥ Furnish office</button>}
            <span className="erhq-spacer"/>
            <OfficeMenu items={menuItems} opening={()=>{setWheel(undefined);game.current?.cancelInteraction();game.current?.control(0,0);}}/>
            <button className="erhq-exit" disabled={interiorBusy} onClick={exit}>Exit office <span aria-hidden="true">↗</span></button>
        </nav>
        {error && <div className="erhq-error" role="alert">{error}{fatal && <button onClick={() => {setFatal(false); client.current?.resume();}}>Re-enter office</button>}</div>}
        <main className="erhq-main"><div className="erhq-world">
            <div className="erhq-canvas" ref={host} aria-label="Virtual office. Use WASD or arrow keys to move, E to interact. Click a destination to walk. Tab to office controls." role="application"/>
            {!ready && <div className="erhq-loading" role="status"><RobotIcon/><h3>Opening the workshop…</h3><p>{data?'Unpacking a few thousand pixels.':'Finding your desk.'}</p></div>}
            <div className="erhq-camera" aria-label="Camera controls"><button aria-label="Zoom out" onClick={() => game.current?.zoom(-0.2)}>−</button><button aria-label="Fit office map" onClick={() => game.current?.map()}>▦</button><button aria-label="Center on my character" onClick={() => game.current?.focus()}>◎</button><button aria-label="Zoom in" onClick={() => game.current?.zoom(0.2)}>+</button></div>
            {!furnishing&&<div className="erhq-touch" aria-label="Touch movement controls">{[['↑',0,-1],['←',-1,0],['↓',0,1],['→',1,0]].map(([label,x,y]) => <button key={label} aria-label={`Move ${{'↑':'up','←':'left','↓':'down','→':'right'}[label]}`} onPointerDown={(e) => {e.currentTarget.setPointerCapture(e.pointerId); game.current?.control(+x,+y);}} onPointerUp={() => game.current?.control(0,0)} onPointerCancel={() => game.current?.control(0,0)}>{label}</button>)}</div>}
            {furnishing&&data&&<FurnishingStudio data={data} tool={furnishing} selection={furnishingSelection} busy={interiorBusy} error={interiorError} change={tool=>{setInteriorError('');setFurnishing(tool);}} game={game.current} focus={()=>host.current?.focus()} done={()=>{setFurnishing(null);host.current?.focus();}}/>}
            {wheelView && wheel && <ActionWheel title={wheelView.title} items={wheelView.items} anchor={wheel.at} close={closeWheel}
                back={wheel.emoji?()=>setWheel({...wheel,emoji:false,page:0}):undefined}/>}
            {chatOpen && data?.features.speech && <form className="erhq-speech erhq-floating-speech" onSubmit={(e) => {e.preventDefault(); if (speech.trim()) {action({kind:'speech',text:speech.trim()}); setSpeech('');}}}>
                <label htmlFor="erhq-speech">Disappears in 6s</label><div><input id="erhq-speech" value={speech} maxLength={120} placeholder="Message…" onChange={(e) => setSpeech(e.target.value)}/><button aria-label="Send temporary message" disabled={!speech.trim()}>↑</button><button type="button" aria-label="Close message composer" onClick={()=>{setChatOpen(false);host.current?.focus();}}>✕</button></div><small>Not a Mattermost message. Not stored.</small>
            </form>}
        </div>{panel!=='welcome' && <section className="erhq-tools" role="dialog" aria-label="Office tools">
            <div className="erhq-panel-header"><span className="erhq-eyebrow">{panel.toUpperCase()}</span><button aria-label="Close panel" onClick={() => {show('welcome');host.current?.focus();}}>✕</button></div>
            <div className="erhq-panel-body">
                {panel==='people' && <><h3>People</h3><p>{online} online · {people.filter((p) => p.viewing).length} viewing the office</p>{people.map((p) => <button className="erhq-person" key={p.user_id} onClick={() => select({kind:'player',id:p.user_id})}><span className="erhq-status-dot" style={{background:STATUS[p.status]}}/><strong>{p.name}</strong><small>{p.status==='dnd'?'DND':p.status}</small></button>)}<p className="erhq-note">Presence is Mattermost’s status, not an inference from office movement.</p></>}
                {panel==='customize' && data && <Customizer data={data} report={report} saved={(a) => {accept({...data,players:data.players.map((p) => p.user_id===data.self_id?{...p,avatar:a}:p)});}}/>}
                {panel==='map' && data && <><h3>Around the workshop</h3><p>Click a room for its people and channel.</p>{data.layout.rooms.map((room) => <button key={room.id} className="erhq-room" onClick={() => select({kind:'room',id:room.id})}><strong>{room.name}</strong><small>{room.id==='reception'?'Say hello. Read the latest.':room.id==='engineering'?'A home for every builder.':room.id==='break'?'Recharge your human batteries.':room.id==='conference'?'Make space for a conversation.':'Turn a what-if into a shipped-it.'}</small></button>)}<button onClick={() => game.current?.map()}>Fit whole office</button></>}
                {panel==='settings' && <><h3>A comfortable workspace</h3><label className="erhq-check"><input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)}/>Reduce motion</label><label className="erhq-check"><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)}/>Show character names</label><p className="erhq-note">Rendering pauses when this tab is hidden. Your character walks home; your Mattermost status is unchanged.</p>{(data?.admin || adminAccess) && <button className="erhq-primary" onClick={() => show('admin')}>Administration</button>}<button onClick={() => show('help')}>Help and accessibility</button></>}
                {panel==='admin' && (data?.admin || adminAccess) && <Admin data={data} teamID={teamID} report={report} refresh={refresh} manageChannels={()=>show('channels')}/>}
                {panel==='channels' && data?.admin && <RoomChannelManager data={data} saved={accept} report={report}/>}
                {panel==='building' && data?.admin && data.layout.building && <BuildingMode data={data} saved={accept} report={report} exit={()=>show('welcome')}/>}
                {panel==='help' && <><h3>Make yourself at home</h3><dl>
                    <dt>Move</dt><dd>WASD / arrows while the office canvas is focused, or click a walkable tile.</dd>
                    <dt>Touch</dt><dd>Tap a destination or use the directional pad.</dd>
                    <dt>Interact</dt><dd>Click a person, room, desk, chair, or object—or press E nearby. Press E again to cycle nearby targets, then use arrows and Enter in the action wheel. Typing in chat never activates interactions.</dd>
                    <dt>Your character</dt><dd>C opens your character wheel; F1 also selects yourself. Choose Customize, sit/stand, or an emoji. Press C again or Escape to close.</dd>
                    <dt>Office menu</dt><dd>Character, people, map, building mode, settings and help are in the Office menu. Tools open separately from the current room chat.</dd>
                    <dt>Room chat</dt><dd>The right panel follows your current room and shows its linked Mattermost channel. Messages sent there are stored in Mattermost; entering a room never joins a channel automatically.</dd>
                    <dt>Map and people</dt><dd>M toggles the office map. O toggles the people list. Close a panel with ✕ or Escape.</dd>
                    <dt>Message</dt><dd>Enter focuses room chat when available, otherwise temporary speech. Escape returns to movement. Shortcuts do not run while typing.</dd>
                     <dt>Camera</dt><dd>Follows you by default. Scroll to zoom. Middle/right drag or Space + drag to pan and pause follow. ◎ resumes following you. Office Map shows the widest interior view.</dd>
                    <dt>Furnish &amp; decorate</dt><dd>Administrators select Furnish office to drag complete furniture groups directly in the office. Desks include every desktop item and their chair. Choose visual floor/wall swatches and click a room to preview; Apply finish saves. Arrows nudge selected furniture, Enter places, Escape cancels. The server rejects overlaps and unreachable desks.</dd>
                    <dt>Keyboard</dt><dd>Tab cycles controls. Arrow keys navigate the action wheel; Enter chooses an action. Escape goes back, then exits. All people and rooms are also listed here.</dd>
                    <dt>Going home</dt><dd>Return to Desk walks you home. So do {Math.round((data?.inactivity_seconds || 300)/60)} minutes without office activity, closing, navigating away, or disconnecting.</dd>
                </dl><p className="erhq-note">Temporary speech disappears after six seconds and is not stored. Room-chat messages are normal stored Mattermost posts. Calls require your explicit action and use Mattermost’s own controls. No movement history is stored.</p></>}
                {panel==='profile' && selection?.kind==='player' && <ProfileDetails userID={selection.id}/>}
                {panel==='room' && selection?.kind==='room' && data && roomPanel(selection.id)}
            </div>
        </section>}<RoomChat data={data} saved={accept} report={report}/></main>
        <footer className="erhq-footer"><span><span className="erhq-status-dot"/>{fatal?'Reconnection needed':ready?'Connected':'Joining the office…'}</span><span role="status" aria-live="polite">{notice}</span><button onClick={() => show('help')}>Controls &amp; privacy</button></footer>
    </section></div>;
}

function Root({store}: {store: Store}) {
    const [open,setOpen]=useState<{teamID:string;teamName:string;teamSlug:string}>();
    useEffect(() => {
        const show=(e: Event) => setOpen((e as CustomEvent).detail);
        const close=() => setOpen(undefined);
        bus.addEventListener(OPEN,show); bus.addEventListener('close',close);
        let channel=store.getState().entities.channels.currentChannelId;
        let team=store.getState().entities.teams.currentTeamId;
        const unsubscribe=store.subscribe(() => {
            const s=store.getState();
            if (s.entities.channels.currentChannelId!==channel || s.entities.teams.currentTeamId!==team) close();
            channel=s.entities.channels.currentChannelId; team=s.entities.teams.currentTeamId;
        });
        window.addEventListener('popstate',close);
        return () => {bus.removeEventListener(OPEN,show); bus.removeEventListener('close',close); unsubscribe(); window.removeEventListener('popstate',close);};
    },[store]);
    return open ? <Office {...open} exit={() => setOpen(undefined)}/> : null;
}
class VirtualHQPlugin {
    private style?: HTMLStyleElement;
    private registry?: Registry;
    private components: string[]=[];
    initialize(registry: Registry, store: Store) {
        this.registry=registry;
        this.style=document.createElement('style'); this.style.textContent=styles; document.head.appendChild(this.style);
        const open=() => {
            const s=store.getState(), tid=s.entities.teams.currentTeamId, team=s.entities.teams.teams[tid];
            if (team) bus.dispatchEvent(new CustomEvent(OPEN,{detail:{teamID:tid,teamName:team.display_name,teamSlug:team.name}}));
        };
        this.components.push(registry.registerRootComponent(() => <Root store={store}/>));
        this.components.push(registry.registerMainMenuAction('Elevator Robot · Virtual HQ',open,<RobotIcon/>));
        this.components.push(registry.registerChannelHeaderButtonAction(<RobotIcon label="Virtual HQ"/>,open,'Virtual HQ','Enter Elevator Robot headquarters'));
        registry.registerWebSocketEventHandler(`custom_${ID}_state`,(m) => stateMessage(m.data));
        registry.registerWebSocketEventHandler(`custom_${ID}_social`,(m) => socialMessage(m.data));
        registry.registerWebSocketEventHandler(`custom_${ID}_reload`,(m) => bus.dispatchEvent(new CustomEvent('reload',{detail:m.data})));
        registry.registerReconnectHandler(() => bus.dispatchEvent(new Event('reconnect')));
    }
    uninitialize() {
        bus.dispatchEvent(new Event('close'));
        this.style?.remove();
        for (const id of this.components) this.registry?.unregisterComponent(id);
        for (const event of ['state','social','reload']) this.registry?.unregisterWebSocketEventHandler(`custom_${ID}_${event}`);
        this.registry?.unregisterReconnectHandler();
        this.components=[];
    }
}
window.registerPlugin(ID,new VirtualHQPlugin());
