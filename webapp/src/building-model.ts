import type {BuildingState, RoomDefinition} from './types';

// Client hints only. The server independently validates every placement and CAS.
export function placement(state:BuildingState,catalog:Record<string,Pick<RoomDefinition,'capacity'>>,floor:string,bay:number,side:string,type:string):string|undefined {
    const f=state.floors.find(f=>f.id===floor),d=catalog[type];
    if(!f || !d || type==='hallway' || type==='reception') return 'Choose a floor and room from the catalog.';
    if(bay<0 || bay>=f.bays || (side!=='left' && side!=='right')) return 'Extend the hallway to reach this connection.';
    if(state.tiles.some(t=>t.floor===floor && t.bay===bay && t.side===side)) return 'This connection already has a room.';
    const capacity=state.tiles.filter(t=>t.floor===floor).reduce((n,t)=>n+t.desk_ids.length,0);
    if(capacity+d.capacity>state.config.floor_capacity) return 'This room would exceed the floor workstation limit.';
}
