export type Point = {x: number; y: number};
export type Avatar = {skin: number; hair: number; hair_color: number; shirt: number; style: number; accessory: number};
export type Player = Point & {
    user_id: string; name: string; username: string; desk_id: number;
    avatar: Avatar; status: string; floor: string; direction: number;
    posture: string; viewing: boolean;
};
export type OfficeObject = {
    id: string; kind: string; label: string; floor: string; x: number; y: number;
    w: number; h: number; solid: boolean; block_h?: number; room?: string; seat?: Point;
};
export type Desk = {id: number; floor: string; x: number; y: number; seat: Point};
export type Room = {id: string; name: string; floor: string; x: number; y: number; w: number; h: number; style: string; door: string};
export type BuildingConfig = {floor_capacity:number;hallway_bays:number;office_type:string};
export type BuildingTile = {id:string;type:string;floor:string;bay:number;side:string;name:string;manual:boolean;protected:boolean;x:number;y:number;desk_ids:number[];rotation:number;mirrored:boolean;grid?:boolean;width?:number;height?:number;room_id?:string};
export type BuildingState = {
    schema:number;revision:number;config:BuildingConfig;
    floors:{id:string;name:string;bays:number;manual:boolean;hall_end?:number}[];
    tiles:BuildingTile[];assignments:Record<string,number>;occupants:Record<string,{id:string;kind:'human'|'agent'}>;
    foundation:{id:string;type:string;floor:string;x:number;y:number;width:number;height:number;connections:Record<string,string>}[];
};
export type RoomDefinition = {
    id:string;name:string;width:number;height:number;style:string;capacity:number;
    rotations:number[];mirror:boolean;desks:Point[];objects:{kind:string}[];
    connections:{side:string;offset:number;width:number}[];assets:string[];behavior:string;
};
export type Layout = {
    version: number; name: string; width: number; height: number; tile_size: number;
    floors: {id: string; name: string; spawn: Point}[]; rooms: Room[];
    objects: OfficeObject[]; desks: Desk[]; expansion?: unknown;building?:BuildingState;
    furniture?:FurnitureGroup[];surfaces?:Record<string,{floor:string;wall:string}>;
};
export type FurnitureGroup={id:string;kind:string;label:string;room_id:string;floor:string;x:number;y:number;w:number;h:number;desk_id?:number;added?:boolean;parts:OfficeObject[]};
export type FurnishingTool={tool:'move'|'floor'|'wall'|'add';material?:string;item?:string;busy?:boolean};
export type FurnishingSelection={id?:string;room_id?:string;label?:string;valid:boolean;pending:boolean;message:string};
export type InteriorCommand={kind:'move'|'surface'|'add'|'remove';id?:string;room_id:string;x?:number;y?:number;item?:string;floor_material?:string;wall_material?:string};
export type Features = {speech: boolean; reactions: boolean; calls: boolean};
export type Settings = {
    version: number; enabled: boolean; eligible_team_ids: string[];
    inactivity_seconds: number; features: Features; accessories: number[];
    wardrobe?: Record<string, number[]>;
    room_channels: Record<string, Record<string, string>>;
    building?:BuildingConfig;
};
export type Snapshot = {
    team_id: string; self_id: string; admin: boolean; layout: Layout; players: Player[];
    sequence: number; server_time: number; features: Features; accessories: number[];
    wardrobe?: Record<string, number[]>;
    inactivity_seconds: number; channels: Record<string, {id: string; name: string; slug?: string}>;
};
export type StateEvent = Pick<Snapshot, 'team_id' | 'players' | 'sequence' | 'server_time'>;
export type SocialEvent = {team_id: string; user_id: string; text: string; kind: string; expires_at: number};
export type Selection = {kind: 'player'; id: string} | {kind: 'object'; id: string} | {kind: 'room'; id: string};
export type Action = {kind: string; target?: string; text?: string; x?: number; y?: number};
export type GameAPI = {
    update(state: StateEvent): void; bubble(event: SocialEvent): void;
    control(dx: number, dy: number): void; zoom(change: number): void;
    map(): void; focus(): void; pause(paused: boolean): void; destroy(): void;
    elevator(): void; options(reducedMotion: boolean, labels: boolean): void;
    cancelInteraction(): void;
    furnish(tool:FurnishingTool|null):void;
    furnishingAction(action:'place'|'cancel'|'select'|'nudge'|'remove',id?:string,point?:Point):void;
};
export type GameHandlers = {input(dx: number, dy: number): void; action(a: Action): void; select(s: Selection, at?: Point): void; ready(): void; error(message: string): void; furnishingChanged?(s:FurnishingSelection):void; saveInterior?(command:InteriorCommand):Promise<boolean>};
export type Store = {getState(): any; subscribe(fn: () => void): () => void};
export type Registry = {
    registerRootComponent(component: React.ComponentType): string;
    registerMainMenuAction(label: string, action: () => void, icon?: React.ReactNode): string;
    registerChannelHeaderButtonAction(icon: React.ReactNode, action: () => void, label: string, tooltip: string): string;
    registerWebSocketEventHandler(event: string, fn: (message: {data: any}) => void): void;
    unregisterWebSocketEventHandler(event: string): void;
    registerReconnectHandler(fn: () => void): void;
    unregisterReconnectHandler(): void;
    unregisterComponent(id: string): void;
};
declare global {
    interface Window {
        basename?: string;
        registerPlugin(id: string, plugin: unknown): void;
        ElevatorRobotHQ?: {version?: string; createOfficeGame(host: HTMLElement, snapshot: Snapshot, handlers: GameHandlers, assets: {asset(file:string):string}): GameAPI};
        WebappUtils?: {browserHistory?: {push(path: string): void}};
    }
}
